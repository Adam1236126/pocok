import asyncio
import logging
import threading
import time
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from core.auth import require_auth
from core.ssh_manager import SSHManagerError, ssh_manager

logger = logging.getLogger("pocokpanel.stats")

router = APIRouter(
    prefix="/api/stats",
    tags=["stats"],
    dependencies=[Depends(require_auth)],
)

# Ha két lekérdezés között több mint 30 mp telt el, új alapot veszünk a pillanatnyi sebességhez
MAX_DELTA_WINDOW_SECONDS = 30.0

# Virtuális / konténer bridge interfész előtagok, amelyeket kihagyunk az összesített WAN/LAN sebességből
_VIRTUAL_IFACE_PREFIXES = (
    "veth",
    "docker",
    "br-",
    "virbr",
    "cali",
    "flannel",
    "cni",
)

_SINGLE_STATS_COMMAND = (
    "LC_ALL=C sh -c '"
    'echo "===UNAME==="; uname -n -s -r 2>/dev/null || true; '
    'echo "===STAT==="; grep "^cpu" /proc/stat 2>/dev/null || true; '
    'echo "===FREE==="; free -b 2>/dev/null || cat /proc/meminfo 2>/dev/null || true; '
    'echo "===UPTIME==="; cat /proc/uptime 2>/dev/null || true; '
    'echo "===LOADAVG==="; cat /proc/loadavg 2>/dev/null || true; '
    'echo "===NETDEV==="; cat /proc/net/dev 2>/dev/null || true; '
    'echo "===DF==="; df -P -B1 -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null || df -P -k 2>/dev/null || true'
    "'"
)


# --- Pydantic válaszmodellek ---


class SystemLoadStats(BaseModel):
    hostname: str
    kernel: str
    uptime_seconds: int
    uptime_human: str
    load_1: float
    load_5: float
    load_15: float
    running_processes: int
    total_processes: int


class CpuStats(BaseModel):
    percent: float
    cores: int
    per_core_percent: list[float]


class MemoryStats(BaseModel):
    total_bytes: int
    used_bytes: int
    available_bytes: int
    cached_bytes: int
    total_gb: float
    used_gb: float
    available_gb: float
    percent: float


class SwapStats(BaseModel):
    total_bytes: int
    used_bytes: int
    free_bytes: int
    total_gb: float
    used_gb: float
    percent: float


class NetInterfaceStat(BaseModel):
    name: str
    is_virtual: bool
    rx_bytes: int
    tx_bytes: int
    rx_bytes_per_sec: float
    tx_bytes_per_sec: float
    rx_formatted: str
    tx_formatted: str


class NetworkStats(BaseModel):
    rx_bytes_total: int
    tx_bytes_total: int
    rx_bytes_per_sec: float
    tx_bytes_per_sec: float
    rx_kbps: float
    tx_kbps: float
    rx_formatted: str
    tx_formatted: str
    interfaces: list[NetInterfaceStat]


class PartitionStat(BaseModel):
    filesystem: str
    mount: str
    total_bytes: int
    used_bytes: int
    available_bytes: int
    total_gb: float
    used_gb: float
    available_gb: float
    percent: float


class SystemStatsResponse(BaseModel):
    server_id: str
    timestamp: int
    sample_ready: bool
    system: SystemLoadStats
    cpu: CpuStats
    ram: MemoryStats
    swap: SwapStats
    network: NetworkStats
    partitions: list[PartitionStat]


# --- Memóriabeli előző minta tároló (server_id alapján) ---


@dataclass
class _PrevSnapshot:
    monotonic_ts: float
    remote_uptime: float
    # cpu_key ("cpu", "cpu0", ...) -> (total_jiffies, idle_jiffies)
    cpu_counters: dict[str, tuple[int, int]]
    # iface_name -> (rx_bytes, tx_bytes)
    net_counters: dict[str, tuple[int, int]]


_snapshots_lock = threading.Lock()
_prev_snapshots: dict[str, _PrevSnapshot] = {}


# --- Formázó és feldolgozó segédfüggvények ---


def _to_gb(byte_val: int) -> float:
    return round(byte_val / (1024**3), 2)


def _format_speed(bytes_per_sec: float) -> str:
    kbps = max(0.0, bytes_per_sec) / 1024.0
    if kbps >= 1024.0:
        return f"{kbps / 1024.0:.2f} MB/s"
    return f"{kbps:.1f} KB/s"


def _format_uptime_hu(total_seconds: int) -> str:
    days, rem = divmod(max(0, total_seconds), 86400)
    hours, rem = divmod(rem, 3600)
    minutes, seconds = divmod(rem, 60)

    parts: list[str] = []
    if days > 0:
        parts.append(f"{days} nap")
    if hours > 0 or days > 0:
        parts.append(f"{hours} óra")
    if minutes > 0 or hours > 0 or days > 0:
        parts.append(f"{minutes} perc")
    if days == 0 and hours == 0:
        parts.append(f"{seconds} mp")
    return ", ".join(parts)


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


def _parse_cpu_counters(stat_text: str) -> dict[str, tuple[int, int]]:
    """Kinyeri a (total, idle) jiffies párokat a /proc/stat cpu soraiból."""
    counters: dict[str, tuple[int, int]] = {}
    for line in stat_text.splitlines():
        parts = line.split()
        if len(parts) < 5 or not parts[0].startswith("cpu"):
            continue
        label = parts[0]
        try:
            # Az első 8 mező: user, nice, system, idle, iowait, irq, softirq, steal
            values = [int(x) for x in parts[1:9]]
        except ValueError:
            continue
        while len(values) < 8:
            values.append(0)

        idle_all = values[3] + values[4]
        non_idle = values[0] + values[1] + values[2] + values[5] + values[6] + values[7]
        total = idle_all + non_idle
        counters[label] = (total, idle_all)

    return counters


def _calc_cpu_percent(curr: tuple[int, int], prev: tuple[int, int] | None) -> float:
    if prev is None:
        return 0.0
    total_d = curr[0] - prev[0]
    idle_d = curr[1] - prev[1]
    if total_d <= 0 or idle_d < 0:
        return 0.0
    busy_ratio = (total_d - idle_d) / total_d
    return round(max(0.0, min(100.0, busy_ratio * 100.0)), 1)


def _parse_memory_and_swap(free_text: str) -> tuple[MemoryStats, SwapStats]:
    mem_total = mem_used = mem_avail = mem_cached = 0
    swap_total = swap_used = swap_free = 0

    if "MemTotal:" in free_text:
        # Tartalék ág: /proc/meminfo (pl. BusyBox / Alpine rendszereken)
        kv: dict[str, int] = {}
        for line in free_text.splitlines():
            if ":" not in line:
                continue
            k, rest = line.split(":", 1)
            num_parts = rest.strip().split()
            if num_parts:
                try:
                    kv[k.strip()] = int(num_parts[0]) * 1024
                except ValueError:
                    pass
        mem_total = kv.get("MemTotal", 0)
        mem_free = kv.get("MemFree", 0)
        mem_cached = (
            kv.get("Buffers", 0) + kv.get("Cached", 0) + kv.get("SReclaimable", 0)
        )
        mem_avail = kv.get("MemAvailable", mem_free + mem_cached)
        mem_used = max(0, mem_total - mem_free - mem_cached)

        swap_total = kv.get("SwapTotal", 0)
        swap_free = kv.get("SwapFree", 0)
        swap_used = max(0, swap_total - swap_free)
    else:
        # Elsődleges ág: free -b
        for line in free_text.splitlines():
            parts = line.split()
            if not parts:
                continue
            head = parts[0].lower()
            if head.startswith("mem") and len(parts) >= 4:
                try:
                    mem_total = int(parts[1])
                    mem_used = int(parts[2])
                    mem_free = int(parts[3])
                    mem_cached = int(parts[5]) if len(parts) >= 6 else 0
                    mem_avail = (
                        int(parts[6])
                        if len(parts) >= 7
                        else max(0, mem_free + mem_cached)
                    )
                except ValueError:
                    pass
            elif head.startswith("swap") and len(parts) >= 4:
                try:
                    swap_total = int(parts[1])
                    swap_used = int(parts[2])
                    swap_free = int(parts[3])
                except ValueError:
                    pass

    ram_pct = round((mem_used / mem_total) * 100.0, 1) if mem_total > 0 else 0.0
    swap_pct = round((swap_used / swap_total) * 100.0, 1) if swap_total > 0 else 0.0

    ram = MemoryStats(
        total_bytes=mem_total,
        used_bytes=mem_used,
        available_bytes=mem_avail,
        cached_bytes=mem_cached,
        total_gb=_to_gb(mem_total),
        used_gb=_to_gb(mem_used),
        available_gb=_to_gb(mem_avail),
        percent=min(100.0, max(0.0, ram_pct)),
    )
    swap = SwapStats(
        total_bytes=swap_total,
        used_bytes=swap_used,
        free_bytes=swap_free,
        total_gb=_to_gb(swap_total),
        used_gb=_to_gb(swap_used),
        percent=min(100.0, max(0.0, swap_pct)),
    )
    return ram, swap


def _parse_uptime_and_load(
    uname_text: str, uptime_text: str, load_text: str
) -> tuple[float, SystemLoadStats]:
    uname_parts = uname_text.split()
    hostname = uname_parts[0] if len(uname_parts) >= 1 else "ismeretlen"
    kernel = " ".join(uname_parts[1:]) if len(uname_parts) >= 2 else ""

    raw_uptime_float = 0.0
    up_parts = uptime_text.split()
    if up_parts:
        try:
            raw_uptime_float = float(up_parts[0])
        except ValueError:
            raw_uptime_float = 0.0

    uptime_sec = int(raw_uptime_float)

    load_1 = load_5 = load_15 = 0.0
    running_procs = total_procs = 0
    l_parts = load_text.split()
    if len(l_parts) >= 3:
        try:
            load_1 = round(float(l_parts[0]), 2)
            load_5 = round(float(l_parts[1]), 2)
            load_15 = round(float(l_parts[2]), 2)
        except ValueError:
            pass
    if len(l_parts) >= 4 and "/" in l_parts[3]:
        r_str, t_str = l_parts[3].split("/", 1)
        try:
            running_procs = int(r_str)
            total_procs = int(t_str)
        except ValueError:
            pass

    return raw_uptime_float, SystemLoadStats(
        hostname=hostname,
        kernel=kernel,
        uptime_seconds=uptime_sec,
        uptime_human=_format_uptime_hu(uptime_sec),
        load_1=load_1,
        load_5=load_5,
        load_15=load_15,
        running_processes=running_procs,
        total_processes=total_procs,
    )


def _parse_net_dev(net_text: str) -> dict[str, tuple[int, int]]:
    counters: dict[str, tuple[int, int]] = {}
    for line in net_text.splitlines():
        if ":" not in line:
            continue
        iface_part, data_part = line.split(":", 1)
        iface = iface_part.strip()
        if not iface or iface == "lo":
            continue
        cols = data_part.split()
        if len(cols) < 9:
            continue
        try:
            rx_bytes = int(cols[0])
            tx_bytes = int(cols[8])
            counters[iface] = (rx_bytes, tx_bytes)
        except ValueError:
            continue
    return counters


def _parse_partitions(df_text: str) -> list[PartitionStat]:
    lines = [ln for ln in df_text.splitlines() if ln.strip()]
    if len(lines) < 2:
        return []

    header = lines[0].lower()
    multiplier = 1024 if ("1024-blocks" in header or "1k-blocks" in header) else 1

    partitions: list[PartitionStat] = []
    seen_mounts: set[str] = set()

    for line in lines[1:]:
        parts = line.split()
        if len(parts) < 6:
            continue
        filesystem = parts[0]
        mount = " ".join(parts[5:])

        if mount in seen_mounts or mount.startswith("/snap/") or mount.startswith("/proc"):
            continue

        try:
            total_b = int(parts[1]) * multiplier
            used_b = int(parts[2]) * multiplier
            avail_b = int(parts[3]) * multiplier
        except ValueError:
            continue

        if total_b <= 0:
            continue

        pct_raw = parts[4].rstrip("%")
        try:
            pct = float(pct_raw)
        except ValueError:
            pct = round((used_b / total_b) * 100.0, 1)

        seen_mounts.add(mount)
        partitions.append(
            PartitionStat(
                filesystem=filesystem,
                mount=mount,
                total_bytes=total_b,
                used_bytes=used_b,
                available_bytes=avail_b,
                total_gb=_to_gb(total_b),
                used_gb=_to_gb(used_b),
                available_gb=_to_gb(avail_b),
                percent=min(100.0, max(0.0, round(pct, 1))),
            )
        )

    partitions.sort(key=lambda p: (0 if p.mount == "/" else 1, p.mount))
    return partitions


def _collect_server_stats_sync(server_id: str) -> SystemStatsResponse:
    now_mono = time.monotonic()
    exit_code, stdout, stderr = ssh_manager.exec_command(
        server_id, _SINGLE_STATS_COMMAND, timeout=12
    )

    if not stdout.strip():
        logger.warning(
            "Üres rendszerstatisztika válasz ('%s', code=%d): %s",
            server_id,
            exit_code,
            stderr,
        )
        raise SSHManagerError(
            "Nem sikerült kiolvasni a rendszeradatokat a távoli szerverről."
        )

    sections = _split_sections(stdout)

    remote_uptime_f, sys_load = _parse_uptime_and_load(
        sections.get("UNAME", ""),
        sections.get("UPTIME", ""),
        sections.get("LOADAVG", ""),
    )
    curr_cpu = _parse_cpu_counters(sections.get("STAT", ""))
    ram_stats, swap_stats = _parse_memory_and_swap(sections.get("FREE", ""))
    curr_net = _parse_net_dev(sections.get("NETDEV", ""))
    partitions = _parse_partitions(sections.get("DF", ""))

    with _snapshots_lock:
        prev = _prev_snapshots.get(server_id)
        _prev_snapshots[server_id] = _PrevSnapshot(
            monotonic_ts=now_mono,
            remote_uptime=remote_uptime_f,
            cpu_counters=curr_cpu,
            net_counters=curr_net,
        )

    # Időkülönbség meghatározása (távoli kernel uptime alapján, ha nem volt újraindítás)
    dt = 0.0
    sample_ready = False
    if prev is not None:
        if remote_uptime_f > 0 and prev.remote_uptime > 0:
            if remote_uptime_f >= prev.remote_uptime:
                dt = remote_uptime_f - prev.remote_uptime
            else:
                # A távoli szerver időközben újraindult
                dt = 0.0
        else:
            dt = now_mono - prev.monotonic_ts

        if 0.05 <= dt <= MAX_DELTA_WINDOW_SECONDS:
            sample_ready = True

    # CPU % számítás
    total_cpu_pct = (
        _calc_cpu_percent(curr_cpu["cpu"], prev.cpu_counters.get("cpu"))
        if (sample_ready and prev is not None and "cpu" in curr_cpu)
        else 0.0
    )

    core_keys = sorted(
        [k for k in curr_cpu.keys() if k != "cpu" and k[3:].isdigit()],
        key=lambda k: int(k[3:]),
    )
    per_core_pct = [
        _calc_cpu_percent(
            curr_cpu[ck],
            prev.cpu_counters.get(ck) if (sample_ready and prev is not None) else None,
        )
        for ck in core_keys
    ]
    cores_count = len(core_keys) or 1

    cpu_stats = CpuStats(
        percent=total_cpu_pct,
        cores=cores_count,
        per_core_percent=per_core_pct,
    )

    # Hálózati sebesség számítás
    iface_stats: list[NetInterfaceStat] = []
    has_non_virtual = any(
        not name.startswith(_VIRTUAL_IFACE_PREFIXES) for name in curr_net.keys()
    )

    agg_rx_bytes = 0
    agg_tx_bytes = 0
    agg_rx_bps = 0.0
    agg_tx_bps = 0.0

    for iface_name in sorted(curr_net.keys()):
        rx_b, tx_b = curr_net[iface_name]
        is_virt = iface_name.startswith(_VIRTUAL_IFACE_PREFIXES)

        rx_bps = 0.0
        tx_bps = 0.0
        if sample_ready and prev is not None and iface_name in prev.net_counters:
            prev_rx, prev_tx = prev.net_counters[iface_name]
            if rx_b >= prev_rx and tx_b >= prev_tx and dt > 0:
                rx_bps = (rx_b - prev_rx) / dt
                tx_bps = (tx_b - prev_tx) / dt

        iface_stats.append(
            NetInterfaceStat(
                name=iface_name,
                is_virtual=is_virt,
                rx_bytes=rx_b,
                tx_bytes=tx_b,
                rx_bytes_per_sec=round(rx_bps, 1),
                tx_bytes_per_sec=round(tx_bps, 1),
                rx_formatted=_format_speed(rx_bps),
                tx_formatted=_format_speed(tx_bps),
            )
        )

        # Csak a valódi/elsődleges interfészeket összegezzük (ha vannak ilyenek)
        if not is_virt or not has_non_virtual:
            agg_rx_bytes += rx_b
            agg_tx_bytes += tx_b
            agg_rx_bps += rx_bps
            agg_tx_bps += tx_bps

    network_stats = NetworkStats(
        rx_bytes_total=agg_rx_bytes,
        tx_bytes_total=agg_tx_bytes,
        rx_bytes_per_sec=round(agg_rx_bps, 1),
        tx_bytes_per_sec=round(agg_tx_bps, 1),
        rx_kbps=round(agg_rx_bps / 1024.0, 2),
        tx_kbps=round(agg_tx_bps / 1024.0, 2),
        rx_formatted=_format_speed(agg_rx_bps),
        tx_formatted=_format_speed(agg_tx_bps),
        interfaces=iface_stats,
    )

    return SystemStatsResponse(
        server_id=server_id,
        timestamp=int(time.time()),
        sample_ready=sample_ready,
        system=sys_load,
        cpu=cpu_stats,
        ram=ram_stats,
        swap=swap_stats,
        network=network_stats,
        partitions=partitions,
    )


# --- API Végpont ---


@router.get("/{server_id}", response_model=SystemStatsResponse)
async def get_server_stats(server_id: str) -> SystemStatsResponse:
    """Aktív szerver pillanatnyi CPU, RAM, Swap, Uptime, Load, Hálózat és Partíció adatai."""
    try:
        return await asyncio.to_thread(_collect_server_stats_sync, server_id)
    except SSHManagerError as exc:
        code = (
            status.HTTP_404_NOT_FOUND
            if "Ismeretlen szerverprofil" in exc.safe_message
            else status.HTTP_502_BAD_GATEWAY
        )
        raise HTTPException(status_code=code, detail=exc.safe_message) from exc
    except Exception as exc:
        logger.exception("Váratlan hiba a rendszerstatisztika lekérésekor (%s): %s", server_id, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Váratlan hiba történt a rendszeradatok lekérdezése közben.",
        ) from exc