import asyncio
import json
import logging
import re
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from core.auth import require_auth
from core.ssh_manager import SSHManagerError, ssh_manager

logger = logging.getLogger("pocokpanel.docker")

router = APIRouter(
    prefix="/api/docker",
    tags=["docker"],
    dependencies=[Depends(require_auth)],
)

CONTAINER_NAME_REGEX = re.compile(r"^[a-zA-Z0-9_.-]+$")
MAX_LOG_CHARS = 512 * 1024  # 512 KB védelem extrém hosszú egysoros logok ellen


# --- Pydantic modellek ---


class DockerContainerItem(BaseModel):
    id: str
    name: str
    image: str
    state: str
    status: str
    ports: str
    created_at: str = ""


class DockerListResponse(BaseModel):
    server_id: str
    docker_installed: bool
    docker_running: bool
    permission_denied: bool = False
    notice: str | None = None
    containers: list[DockerContainerItem]


class DockerActionRequest(BaseModel):
    server_id: str = Field(..., min_length=1)
    container: str = Field(..., min_length=1, max_length=128)


class DockerActionResponse(BaseModel):
    status: str = "ok"
    server_id: str
    container: str
    action: str
    message: str


class DockerLogsResponse(BaseModel):
    server_id: str
    container: str
    tail: int
    logs: str


# --- Segédfüggvények ---


def _validate_container_identifier(raw_container: str) -> str:
    """
    Szigorúan validálja a konténer nevét vagy ID-ját SSH parancsfuttatás előtt.
    Kizár minden shell metakaraktert és CLI flag-injekciót.
    """
    cleaned = raw_container.strip()
    if (
        not cleaned
        or len(cleaned) > 128
        or not CONTAINER_NAME_REGEX.fullmatch(cleaned)
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen konténernév vagy azonosító formátum.",
        )
    if cleaned[0] in ("-", "."):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A konténer azonosítója nem kezdődhet kötőjellel vagy ponttal.",
        )
    return cleaned


def _wrap_docker_shell(docker_args: str, merge_stderr: bool = False) -> str:
    """
    Olyan távoli parancsot állít össze, amely:
    1. Ellenőrzi, hogy létezik-e a `docker` bináris.
    2. Ha a user írhatja a /var/run/docker.sock-ot, közvetlenül futtatja,
       különben ha van jelszómentes sudo (`sudo -n`), azzal próbálja meg.
    """
    redir = " 2>&1" if merge_stderr else ""
    return (
        "LC_ALL=C sh -c '"
        "if ! command -v docker >/dev/null 2>&1; then "
        'echo "__POCOK_NO_DOCKER__"; exit 0; '
        "fi; "
        "if [ -r /var/run/docker.sock ] && [ -w /var/run/docker.sock ]; then "
        f"docker {docker_args}{redir}; "
        "elif sudo -n true >/dev/null 2>&1; then "
        f"sudo -n docker {docker_args}{redir}; "
        "else "
        f"docker {docker_args}{redir}; "
        "fi"
        "'"
    )


def _translate_ssh_error(exc: Exception) -> HTTPException:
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
        detail="Váratlan szerverhiba történt a Docker művelet végrehajtásakor.",
    )


# --- Szinkron SSH munkafüggvények ---


def _sync_list_containers(server_id: str) -> DockerListResponse:
    cmd = _wrap_docker_shell('ps -a --format "{{json .}}"')
    exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=15)

    out_stripped = stdout.strip()
    if "__POCOK_NO_DOCKER__" in out_stripped:
        return DockerListResponse(
            server_id=server_id,
            docker_installed=False,
            docker_running=False,
            permission_denied=False,
            notice="A Docker nincs telepítve ezen a szerveren.",
            containers=[],
        )

    if exit_code != 0:
        err_lower = stderr.lower()
        if "permission denied" in err_lower:
            return DockerListResponse(
                server_id=server_id,
                docker_installed=True,
                docker_running=False,
                permission_denied=True,
                notice=(
                    "Nincs jogosultság a Docker socket eléréséhez. "
                    "Add hozzá az SSH felhasználót a 'docker' csoporthoz!"
                ),
                containers=[],
            )
        if (
            "cannot connect to the docker daemon" in err_lower
            or "is the docker daemon running" in err_lower
        ):
            return DockerListResponse(
                server_id=server_id,
                docker_installed=True,
                docker_running=False,
                permission_denied=False,
                notice="A Docker telepítve van, de a Docker démon (dockerd) jelenleg nem fut.",
                containers=[],
            )
        logger.warning("Docker ps hiba ('%s', code=%d): %s", server_id, exit_code, stderr)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Nem sikerült lekérdezni a Docker konténerek listáját.",
        )

    containers: list[DockerContainerItem] = []
    if out_stripped:
        for line in out_stripped.splitlines():
            line_clean = line.strip()
            if not line_clean:
                continue
            try:
                raw = json.loads(line_clean)
            except json.JSONDecodeError:
                logger.debug("Érvénytelen JSON sor a docker ps kimenetben: %s", line_clean)
                continue

            if not isinstance(raw, dict):
                continue

            raw_names = raw.get("Names", "")
            if isinstance(raw_names, list):
                name_str = ", ".join(str(x).lstrip("/") for x in raw_names)
            else:
                name_str = str(raw_names).lstrip("/")

            status_str = str(raw.get("Status", "")).strip()
            state_str = str(raw.get("State", "")).strip().lower()
            if not state_str:
                state_str = (
                    "running" if status_str.lower().startswith("up") else "exited"
                )

            containers.append(
                DockerContainerItem(
                    id=str(raw.get("ID", "")).strip(),
                    name=name_str or str(raw.get("ID", ""))[:12],
                    image=str(raw.get("Image", "")).strip(),
                    state=state_str,
                    status=status_str,
                    ports=str(raw.get("Ports", "")).strip(),
                    created_at=str(raw.get("CreatedAt", "")).strip(),
                )
            )

    # Futó konténerek előre, majd név szerint ábécérendben
    containers.sort(
        key=lambda c: (0 if c.state == "running" else 1, c.name.lower())
    )

    return DockerListResponse(
        server_id=server_id,
        docker_installed=True,
        docker_running=True,
        permission_denied=False,
        notice=None,
        containers=containers,
    )


def _sync_control_container(
    server_id: str,
    action: Literal["start", "stop", "restart"],
    safe_container: str,
) -> DockerActionResponse:
    cmd = _wrap_docker_shell(f"{action} -- {safe_container}")
    # A docker stop / restart alapértelmezett 10 mp-es SIGTERM türelmi idővel dolgozik
    exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=35)

    if "__POCOK_NO_DOCKER__" in stdout:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A Docker nincs telepítve ezen a szerveren.",
        )

    if exit_code != 0:
        err_lower = stderr.lower()
        if "no such container" in err_lower:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"A(z) '{safe_container}' konténer nem található.",
            )
        if "permission denied" in err_lower:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Nincs jogosultság a Docker konténer vezérléséhez.",
            )
        logger.warning(
            "Docker %s hiba ('%s', '%s'): %s",
            action,
            server_id,
            safe_container,
            stderr,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"A Docker '{action}' művelet sikertelen volt a(z) '{safe_container}' konténeren.",
        )

    action_labels = {
        "start": "elindítva",
        "stop": "leállítva",
        "restart": "újraindítva",
    }
    return DockerActionResponse(
        server_id=server_id,
        container=safe_container,
        action=action,
        message=f"A(z) '{safe_container}' konténer sikeresen {action_labels[action]}.",
    )


def _sync_get_container_logs(
    server_id: str, safe_container: str, tail: int
) -> DockerLogsResponse:
    safe_tail = max(1, min(2000, int(tail)))
    # stdout és stderr egyesítése (2>&1), hogy az időrendi sorrend megmaradjon
    cmd = _wrap_docker_shell(
        f"logs --tail {safe_tail} -- {safe_container}", merge_stderr=True
    )
    exit_code, stdout, stderr = ssh_manager.exec_command(server_id, cmd, timeout=20)

    if "__POCOK_NO_DOCKER__" in stdout:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A Docker nincs telepítve ezen a szerveren.",
        )

    combined = stdout if stdout else stderr
    if exit_code != 0:
        low = combined.lower()
        if "no such container" in low:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"A(z) '{safe_container}' konténer nem található.",
            )
        if "permission denied" in low:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Nincs jogosultság a konténer logjainak olvasásához.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nem sikerült lekérni a konténer logjait.",
        )

    if len(combined) > MAX_LOG_CHARS:
        combined = "... [Log eleje levágva a méretkorlát miatt] ...\n" + combined[-MAX_LOG_CHARS:]

    return DockerLogsResponse(
        server_id=server_id,
        container=safe_container,
        tail=safe_tail,
        logs=combined,
    )


# --- API Végpontok ---


@router.get("/containers", response_model=DockerListResponse)
async def list_docker_containers(
    server_id: str = Query(..., min_length=1, description="A kiválasztott szerver azonosítója."),
) -> DockerListResponse:
    """Listázza a szerveren található összes Docker konténert (futó és leállított)."""
    try:
        return await asyncio.to_thread(_sync_list_containers, server_id)
    except Exception as exc:
        raise _translate_ssh_error(exc) from exc


@router.get("/logs", response_model=DockerLogsResponse)
async def get_docker_container_logs(
    server_id: str = Query(..., min_length=1),
    container: str = Query(..., min_length=1, max_length=128),
    tail: int = Query(default=100, ge=1, le=2000),
) -> DockerLogsResponse:
    """Lekéri a megadott konténer utolsó N sornyi naplóját."""
    safe_container = _validate_container_identifier(container)
    try:
        return await asyncio.to_thread(
            _sync_get_container_logs, server_id, safe_container, tail
        )
    except Exception as exc:
        raise _translate_ssh_error(exc) from exc


@router.post("/{action}", response_model=DockerActionResponse)
async def control_docker_container(
    action: Literal["start", "stop", "restart"],
    body: DockerActionRequest,
) -> DockerActionResponse:
    """Konténer indítása (start), leállítása (stop) vagy újraindítása (restart)."""
    safe_container = _validate_container_identifier(body.container)
    try:
        return await asyncio.to_thread(
            _sync_control_container, body.server_id, action, safe_container
        )
    except Exception as exc:
        raise _translate_ssh_error(exc) from exc