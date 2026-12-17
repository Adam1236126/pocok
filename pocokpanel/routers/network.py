import asyncio
import logging
import re
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from core.auth import require_auth
from core.ssh_manager import SSHManagerError, ssh_manager

logger = logging.getLogger("pocokpanel.network")

router = APIRouter(
    prefix="/api/network",
    tags=["network"],
    dependencies=[Depends(require_auth)],
)

IFACE_NAME_REGEX = re.compile(r"^[a-zA-Z0-9_.-]+$")
PROTECTED_PORTS = frozenset({22, 41641})
PROTECTED_PROFILE_KEYWORDS = ("openssh", "tailscale")
DEFAULT_UNLIMITED_QDISCS = frozenset(
    {"noqueue", "fq_codel", "pfifo_fast", "mq", "fq"}
)

_UFW_RULE_REGEX = re.compile(
    r"^\[\s*(\d+)\]\s+(.+?)\s{2,}"
    r"(ALLOW IN|ALLOW OUT|ALLOW FWD|ALLOW|DENY IN|DENY OUT|DENY|REJECT IN|REJECT OUT|REJECT|LIMIT IN|LIMIT OUT|LIMIT)"
    r"\s{2,}(.+)$"
)
_UFW_FALLBACK_REGEX = re.compile(r"^\[\s*(\d+)\]\s+(.+)$")
_IPV4_TOKEN_REGEX = re.compile(r"^\d{1,3}(?:\.\d{1,3}){3}(?:/\d{1,2})?$")


# --- Pydantic modellek ---


class NetworkInterfaceItem(BaseModel):
    name: str
    display_name: str
    state: str
    addresses: list[str]
    tc_qdisc: str = ""
    tc_rate: str | None = None
    tc_limited: bool = False


class TcRuleItem(BaseModel):
    interface: str
    qdisc: str
    rate: str | None = None
    is_limited: bool = False
    raw: str


class UfwRuleItem(BaseModel):
    number: int
    to: str
    action: str
    from_src: str
    is_ipv6: bool = False
    protected: bool = False
    raw: str


class UfwStatusBlock(BaseModel):
    installed: bool
    active: bool
    sudo_required: bool = False
    notice: str | None = None
    rules: list[UfwRuleItem]


class NetworkOverviewResponse(BaseModel):
    server_id: str
    interfaces: list[NetworkInterfaceItem]
    tc_rules: list[TcRuleItem]
    ufw: UfwStatusBlock


class UfwAllowRequest(BaseModel):
    server_id: str = Field(..., min_length=1)
    port: int = Field(..., ge=1, le=65535)
    protocol: Literal["tcp", "udp"]


class TcLimitRequest(BaseModel):
    server_id: str = Field(..., min_length=1)
    interface: str = Field(..., min_length=1, max_length=32)
    rate_mbit: int = Field(..., ge=1, le=40000)


class TcClearRequest(BaseModel):
    server_id: str = Field(..., min_length=1)
    interface: str | None = Field(
        default=None,
        description="Opcionális interfésznév. Ha üres, az összes korlátozott interfészről törli a tc szabályt.",
    )


class NetworkActionResponse(BaseModel):
    status: str = "ok"
    server_id: str
    message: str


# --- Validációs és segédfüggvények ---


def _validate_interface_name(raw_iface: str, forbid_loopback: bool = True) -> str:
    cleaned = raw_iface.strip()
    if (
        not cleaned
        or len(cleaned) > 32
        or not IFACE_NAME_REGEX.fullmatch(cleaned)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen hálózati interfésznév.",
        )
    if cleaned[0] in ("-", "."):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Az interfésznév nem kezdődhet kötőjellel vagy ponttal.",
        )
    if forbid_loopback and cleaned == "lo":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A loopback ('lo') interfész sávszélessége nem korlátozható.",
        )
    return cleaned


def _validate_port(port: int) -> int:
    val = int(port)
    if not (1 <= val <= 65535):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A portszámnak 1 és 65535 közé kell esnie.",
        )
    return val


def _validate_protocol(proto: str) -> str:
    cleaned = proto.strip().lower()
    if cleaned not in ("tcp", "udp"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A protokoll kizárólag 'tcp' vagy 'udp' lehet.",
        )
    return cleaned


def _validate_rule_number(rule_num: int) -> int:
    val = int(rule_num)
    if val < 1 or val > 10000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen UFW szabálysorszám.",
        )
    return val


def _is_protected_ufw_target(to_field: str) -> bool:
    """
    Ellenőrzi, hogy az UFW szabály 'To' mezője érinti-e a védett
    22-es (SSH) vagy 41641-es (Tailscale) portokat.
    """
    lowered = to_field.lower().replace("(v6)", " ").strip()

    # UFW alkalmazásprofil nevek ellenőrzése (OpenSSH, SSH, Tailscale)
    words = re.split(r"[^a-z0-9_]+", lowered)
    if "ssh" in words or any(kw in lowered for kw in PROTECTED_PROFILE_KEYWORDS):
        return True

    # Interfész kiegészítés levágása (pl. "22/tcp on eth0")
    if " on " in lowered:
        lowered = lowered.split(" on ", 1)[0].strip()

    for token in lowered.split():
        if _IPV4_TOKEN_REGEX.fullmatch(token) or token == "anywhere":
            continue

        # Protokoll leválasztása (pl. "22/tcp", "20:25/tcp", "22,80,443/tcp")
        port_part = token.split("/", 1)[0]
        for sub in port_part.split(","):
            sub = sub.strip()
            if not sub:
                continue
            if ":" in sub:
                bounds = sub.split(":", 1)
                if bounds[0].isdigit() and bounds[1].isdigit():
                    start_p, end_p = int(bounds[0]), int(bounds[1])
                    for p in PROTECTED_PORTS:
                        if start_p <= p <= end_p:
                            return True
            elif sub.isdigit():
                if int(sub) in PROTECTED_PORTS:
                    return True

    return False


def _translate_network_error(exc: Exception) -> HTTPException:
    if isinstance(exc, HTTPException):
        return exc
    if isinstance(exc, SSHManagerError):
        code = (
            status.HTTP_404_NOT_FOUND
            if "Ismeretlen szerverprofil" in exc.safe_message
            else status.HTTP_502_BAD_GATEWAY
        )
        return HTTPException(status_code=code, detail=exc.safe_message)
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Váratlan szerverhiba történt a hálózati művelet során.",
    )


def _check_sudo_error(output_text: str) -> None:
    low = output_text.lower()
    if (
        "password is required" in low
        or "a terminal is required" in low
        or "not in the sudoers" in low
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "A művelethez root hozzáférés vagy jelszómentes sudo (NOPASSWD) "
                "szükséges a távoli szerveren (ufw / tc)."
            ),
        )


def _split_sections(raw_output: str) -> dict[str, str]:
    sections: dict[str, list[str]] = {}
    current_key: str | None = None
    for line in raw_output.splitlines():
        stripped = line.strip()
        if stripped.startswith("===") and stripped.endswith("===") and len(stripped) > 6:
            current_key = stripped.strip("=")
            sections[current_key] = []
        elif current_key is not None:
            sections[current_key].append(line)
    return {k: "\n".join(v).strip() for k, v in sections.items()}


# --- Kimenet-feldolgozó függvények ---


def _parse_tc_qdiscs(tc_text: str) -> list[TcRuleItem]:
    rules: list[TcRuleItem] = []
    for line in tc_text.splitlines():
        clean = line.strip()
        if not clean.startswith("qdisc "):
            continue
        tokens = clean.split()
        if len(tokens) < 5 or "dev" not in tokens:
            continue

        qdisc_type = tokens[1]
        dev_idx = tokens.index("dev")
        if dev_idx + 1 >= len(tokens):
            continue
        iface = tokens[dev_idx + 1].split("@", 1)[0]

        rate_val: str | None = None
        if "rate" in tokens:
            r_idx = tokens.index("rate")
            if r_idx + 1 < len(tokens):
                rate_val = tokens[r_idx + 1]

        is_root = "root" in tokens
        is_limited = bool(
            rate_val is not None
            or (is_root and qdisc_type not in DEFAULT_UNLIMITED_QDISCS)
        )

        rules.append(
            TcRuleItem(
                interface=iface,
                qdisc=qdisc_type,
                rate=rate_val,
                is_limited=is_limited,
                raw=clean,
            )
        )
    return rules


def _parse_ip_brief(
    ipa_text: str, tc_rules: list[TcRuleItem]
) -> list[NetworkInterfaceItem]:
    tc_by_iface: dict[str, TcRuleItem] = {}
    for rule in tc_rules:
        # Ha több qdisc sor lenne egy interfészhez, a korlátozottat részesítjük előnyben
        if rule.interface not in tc_by_iface or rule.is_limited:
            tc_by_iface[rule.interface] = rule

    interfaces: list[NetworkInterfaceItem] = []
    for line in ipa_text.splitlines():
        parts = line.split()
        if len(parts) < 2:
            continue
        display_name = parts[0]
        clean_name = display_name.split("@", 1)[0]
        state_str = parts[1]
        addrs = parts[2:]

        tc_info = tc_by_iface.get(clean_name)
        interfaces.append(
            NetworkInterfaceItem(
                name=clean_name,
                display_name=display_name,
                state=state_str,
                addresses=addrs,
                tc_qdisc=tc_info.qdisc if tc_info else "",
                tc_rate=tc_info.rate if tc_info else None,
                tc_limited=tc_info.is_limited if tc_info else False,
            )
        )
    return interfaces


def _parse_ufw_status(ufw_text: str) -> UfwStatusBlock:
    if "__POCOK_NO_UFW__" in ufw_text:
        return UfwStatusBlock(
            installed=False,
            active=False,
            sudo_required=False,
            notice="Az UFW tűzfal nincs telepítve ezen a szerveren.",
            rules=[],
        )

    low = ufw_text.lower()
    if (
        "password is required" in low
        or "a terminal is required" in low
        or "not in the sudoers" in low
        or "you need to be root" in low
    ):
        return UfwStatusBlock(
            installed=True,
            active=False,
            sudo_required=True,
            notice=(
                "Az UFW állapot lekérdezéséhez root vagy jelszómentes sudo (NOPASSWD) "
                "jogosultság szükséges."
            ),
            rules=[],
        )

    if "status: inactive" in low:
        return UfwStatusBlock(
            installed=True,
            active=False,
            sudo_required=False,
            notice="Az UFW tűzfal jelenleg inaktív (Status: inactive).",
            rules=[],
        )

    is_active = "status: active" in low
    rules: list[UfwRuleItem] = []

    for line in ufw_text.splitlines():
        stripped = line.strip()
        if not stripped.startswith("["):
            continue

        match = _UFW_RULE_REGEX.match(stripped)
        if match:
            num = int(match.group(1))
            to_col = match.group(2).strip()
            action_col = match.group(3).strip()
            from_col = match.group(4).strip()
        else:
            fb = _UFW_FALLBACK_REGEX.match(stripped)
            if not fb:
                continue
            num = int(fb.group(1))
            to_col = fb.group(2).strip()
            action_col = "RULE"
            from_col = "—"

        is_v6 = "(v6)" in stripped.lower()
        is_prot = _is_protected_ufw_target(to_col)

        rules.append(
            UfwRuleItem(
                number=num,
                to=to_col,
                action=action_col,
                from_src=from_col,
                is_ipv6=is_v6,
                protected=is_prot,
                raw=stripped,
            )
        )

    notice = None if is_active else "Az UFW állapota nem állapítható meg egyértelműen."
    return UfwStatusBlock(
        installed=True,
        active=is_active,
        sudo_required=False,
        notice=notice,
        rules=rules,
    )


# --- Szinkron SSH műveletek ---


def _sync_get_overview(server_id: str) -> NetworkOverviewResponse:
    cmd = (
        "LC_ALL=C sh -c '"
        'export PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; '
        'echo "===IPA==="; ip -br a 2>/dev/null || true; '
        'echo "===TC==="; tc qdisc show 2>/dev/null || true; '
        'echo "===UFW==="; '
        'UFW_BIN="$(command -v ufw 2>/dev/null)"; '
        'if [ -z "$UFW_BIN" ]; then '
        '  echo "__POCOK_NO_UFW__"; '
        'elif [ "$(id -u)" -eq 0 ]; then '
        '  "$UFW_BIN" status numbered 2>&1 || true; '
        "else "
        '  sudo -n "$UFW_BIN" status numbered 2>&1 || true; '
        "fi"
        "'"
    )
    _, stdout, _ = ssh_manager.exec_command(server_id, cmd, timeout=15)
    sections = _split_sections(stdout)

    tc_rules = _parse_tc_qdiscs(sections.get("TC", ""))
    interfaces = _parse_ip_brief(sections.get("IPA", ""), tc_rules)
    ufw_block = _parse_ufw_status(sections.get("UFW", ""))

    return NetworkOverviewResponse(
        server_id=server_id,
        interfaces=interfaces,
        tc_rules=tc_rules,
        ufw=ufw_block,
    )


def _sync_ufw_allow(server_id: str, port: int, proto: str) -> NetworkActionResponse:
    safe_port = _validate_port(port)
    safe_proto = _validate_protocol(proto)

    cmd = (
        "LC_ALL=C sh -c '"
        'export PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; '
        'UFW_BIN="$(command -v ufw 2>/dev/null)"; '
        'if [ -z "$UFW_BIN" ]; then echo "__POCOK_NO_UFW__"; exit 1; fi; '
        'if [ "$(id -u)" -eq 0 ]; then '
        f'  "$UFW_BIN" allow {safe_port}/{safe_proto} 2>&1; '
        "else "
        f'  sudo -n "$UFW_BIN" allow {safe_port}/{safe_proto} 2>&1; '
        "fi"
        "'"
    )
    exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=15)
    combined = f"{stdout}\n{stderr}".strip()

    if "__POCOK_NO_UFW__" in combined:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Az UFW nincs telepítve ezen a szerveren.",
        )

    _check_sudo_error(combined)

    if exit_code != 0 or "error:" in combined.lower():
        logger.warning("UFW allow hiba ('%s'): %s", server_id, combined)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Nem sikerült hozzáadni az UFW szabályt ({safe_port}/{safe_proto}).",
        )

    return NetworkActionResponse(
        server_id=server_id,
        message=f"UFW szabály engedélyezve: {safe_port}/{safe_proto.upper()}.",
    )


def _sync_ufw_delete(server_id: str, rule_number: int) -> NetworkActionResponse:
    safe_num = _validate_rule_number(rule_number)

    # 1. Élő ellenőrzés: melyik portra vonatkozik jelenleg a megadott sorszám?
    overview = _sync_get_overview(server_id)
    if not overview.ufw.installed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Az UFW nincs telepítve ezen a szerveren.",
        )
    if overview.ufw.sudo_required:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Jelszómentes sudo (NOPASSWD) szükséges az UFW szabályok módosításához.",
        )

    target_rule = next(
        (r for r in overview.ufw.rules if r.number == safe_num), None
    )
    if target_rule is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"A(z) #{safe_num} sorszámú UFW szabály nem található.",
        )

    if target_rule.protected or _is_protected_ufw_target(target_rule.to):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Biztonsági védelem: a(z) #{safe_num} szabály ({target_rule.to}) "
                "a 22-es (SSH) vagy a 41641-es (Tailscale) portot védi, ezért nem törölhető!"
            ),
        )

    # 2. Törlés végrehajtása: echo "y" | sudo -n ufw delete <szam>
    cmd = (
        "LC_ALL=C sh -c '"
        'export PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; '
        'UFW_BIN="$(command -v ufw 2>/dev/null)"; '
        'if [ "$(id -u)" -eq 0 ]; then '
        f'  echo "y" | "$UFW_BIN" delete {safe_num} 2>&1; '
        "else "
        f'  echo "y" | sudo -n "$UFW_BIN" delete {safe_num} 2>&1; '
        "fi"
        "'"
    )
    exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=15)
    combined = f"{stdout}\n{stderr}".strip()
    _check_sudo_error(combined)

    if exit_code != 0 or "error:" in combined.lower():
        logger.warning("UFW delete hiba ('%s', #%d): %s", server_id, safe_num, combined)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Nem sikerült törölni a(z) #{safe_num} UFW szabályt.",
        )

    return NetworkActionResponse(
        server_id=server_id,
        message=f"UFW #{safe_num} szabály ({target_rule.to}) törölve.",
    )


def _sync_tc_apply_limit(
    server_id: str, interface: str, rate_mbit: int
) -> NetworkActionResponse:
    safe_iface = _validate_interface_name(interface, forbid_loopback=True)
    safe_rate = int(rate_mbit)
    if not (1 <= safe_rate <= 40000):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A sávszélesség-korlátnak 1 és 40000 Mbit/s közé kell esnie.",
        )

    tc_subcmd = (
        f"qdisc replace dev {safe_iface} root tbf "
        f"rate {safe_rate}mbit burst 32kbit latency 400ms"
    )
    cmd = (
        "LC_ALL=C sh -c '"
        'export PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; '
        'TC_BIN="$(command -v tc 2>/dev/null)"; '
        'if [ -z "$TC_BIN" ]; then echo "__POCOK_NO_TC__"; exit 1; fi; '
        'if [ "$(id -u)" -eq 0 ]; then '
        f'  "$TC_BIN" {tc_subcmd} 2>&1; '
        "else "
        f'  sudo -n "$TC_BIN" {tc_subcmd} 2>&1; '
        "fi"
        "'"
    )
    exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=15)
    combined = f"{stdout}\n{stderr}".strip()

    if "__POCOK_NO_TC__" in combined:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A 'tc' (iproute2) segédprogram nem található a szerveren.",
        )

    _check_sudo_error(combined)

    if exit_code != 0:
        low = combined.lower()
        if "cannot find device" in low:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"A(z) '{safe_iface}' hálózati interfész nem található.",
            )
        if "operation not permitted" in low:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="A kernel elutasította a tc műveletet (hiányzó CAP_NET_ADMIN jogosultság).",
            )
        logger.warning("tc replace hiba ('%s', %s): %s", server_id, safe_iface, combined)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Nem sikerült beállítani a sávszélesség-korlátot ({safe_iface}).",
        )

    return NetworkActionResponse(
        server_id=server_id,
        message=f"Sávszélesség-korlát aktív: {safe_iface} → {safe_rate} Mbit/s.",
    )


def _sync_tc_clear_limits(
    server_id: str, specific_interface: str | None
) -> NetworkActionResponse:
    targets: list[str] = []

    if specific_interface and specific_interface.strip():
        targets.append(
            _validate_interface_name(specific_interface, forbid_loopback=True)
        )
    else:
        overview = _sync_get_overview(server_id)
        for rule in overview.tc_rules:
            if rule.is_limited and rule.interface != "lo":
                if IFACE_NAME_REGEX.fullmatch(rule.interface) and rule.interface[0] not in ("-", "."):
                    if rule.interface not in targets:
                        targets.append(rule.interface)

    if not targets:
        return NetworkActionResponse(
            server_id=server_id,
            message="Jelenleg egyetlen interfészen sincs aktív tc sávszélesség-korlátozás.",
        )

    cleared: list[str] = []
    for iface in targets:
        cmd = (
            "LC_ALL=C sh -c '"
            'export PATH="$PATH:/usr/local/sbin:/usr/sbin:/sbin"; '
            'TC_BIN="$(command -v tc 2>/dev/null)"; '
            'if [ -z "$TC_BIN" ]; then echo "__POCOK_NO_TC__"; exit 1; fi; '
            'if [ "$(id -u)" -eq 0 ]; then '
            f'  "$TC_BIN" qdisc del dev {iface} root 2>&1; '
            "else "
            f'  sudo -n "$TC_BIN" qdisc del dev {iface} root 2>&1; '
            "fi"
            "'"
        )
        exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=15)
        combined = f"{stdout}\n{stderr}".strip()

        if "__POCOK_NO_TC__" in combined:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A 'tc' (iproute2) segédprogram nem található a szerveren.",
            )

        _check_sudo_error(combined)

        if exit_code != 0:
            low = combined.lower()
            # Ha már alapértelmezett (handle 0 / no such file) qdisc van rajta, azt sikeres alapállapotnak tekintjük
            if (
                "handle of zero" in low
                or "no such file" in low
                or "invalid argument" in low
            ):
                continue
            logger.warning("tc del hiba ('%s', %s): %s", server_id, iface, combined)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Hiba történt a tc korlátozás törlésekor ({iface}).",
            )
        cleared.append(iface)

    if not cleared:
        return NetworkActionResponse(
            server_id=server_id,
            message="Az interfészek már alapértelmezett (korlátozásmentes) állapotban vannak.",
        )

    return NetworkActionResponse(
        server_id=server_id,
        message=f"Sávszélesség-korlátozás törölve: {', '.join(cleared)}.",
    )


# --- API Végpontok ---


@router.get("/overview", response_model=NetworkOverviewResponse)
async def get_network_overview(
    server_id: str = Query(..., min_length=1, description="A kiválasztott szerver azonosítója."),
) -> NetworkOverviewResponse:
    """Interfészek (ip -br a), tc szabályok és UFW tűzfal állapot lekérdezése."""
    try:
        return await asyncio.to_thread(_sync_get_overview, server_id)
    except Exception as exc:
        raise _translate_network_error(exc) from exc


@router.post("/ufw/allow", response_model=NetworkActionResponse)
async def allow_ufw_port(body: UfwAllowRequest) -> NetworkActionResponse:
    """Új port/protokoll engedélyezése UFW-ben (sudo -n ufw allow <port>/<proto>)."""
    try:
        return await asyncio.to_thread(
            _sync_ufw_allow, body.server_id, body.port, body.protocol
        )
    except Exception as exc:
        raise _translate_network_error(exc) from exc


@router.delete("/ufw/rule", response_model=NetworkActionResponse)
async def delete_ufw_rule(
    server_id: str = Query(..., min_length=1),
    rule_number: int = Query(..., ge=1, le=10000),
) -> NetworkActionResponse:
    """UFW szabály törlése sorszám alapján (22-es SSH és 41641-es Tailscale védelemmel)."""
    try:
        return await asyncio.to_thread(_sync_ufw_delete, server_id, rule_number)
    except Exception as exc:
        raise _translate_network_error(exc) from exc


@router.post("/tc/limit", response_model=NetworkActionResponse)
async def apply_tc_bandwidth_limit(body: TcLimitRequest) -> NetworkActionResponse:
    """Kimenő sávszélesség-korlátozás beállítása tc tbf segítségével."""
    try:
        return await asyncio.to_thread(
            _sync_tc_apply_limit, body.server_id, body.interface, body.rate_mbit
        )
    except Exception as exc:
        raise _translate_network_error(exc) from exc


@router.post("/tc/clear", response_model=NetworkActionResponse)
async def clear_tc_bandwidth_limits(body: TcClearRequest) -> NetworkActionResponse:
    """Sávszélesség-korlátozás(ok) teljes törlése (tc qdisc del dev <iface> root)."""
    try:
        return await asyncio.to_thread(
            _sync_tc_clear_limits, body.server_id, body.interface
        )
    except Exception as exc:
        raise _translate_network_error(exc) from exc