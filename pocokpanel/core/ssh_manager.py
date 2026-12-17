import json
import logging
import os
import re
import socket
import threading
from pathlib import Path
from typing import Any

import paramiko
from dotenv import load_dotenv
from pydantic import BaseModel, Field

load_dotenv()

logger = logging.getLogger("pocokpanel.ssh_manager")


class SSHManagerError(Exception):
    """Kliensnek is biztonságosan megjeleníthető hibaüzenetet hordozó kivétel."""

    def __init__(self, safe_message: str) -> None:
        super().__init__(safe_message)
        self.safe_message = safe_message


class ServerProfile(BaseModel):
    """Belső szerverprofil modell (soha nem küldjük ki közvetlenül API-n)."""

    id: str
    name: str
    host: str
    port: int = Field(default=22, ge=1, le=65535)
    user: str
    private_key_path: str


class ServerPublicProfile(BaseModel):
    """Kliensoldalra biztonságosan kiküldhető publikus szerverprofil."""

    id: str
    name: str
    host: str
    port: int
    user: str
    connected: bool = False


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip().lower()).strip("-")
    return slug or "server"


class SSHManager:
    """Központi SSH és SFTP kapcsolatkezelő több szerverprofilhoz."""

    def __init__(self, config_path: str | None = None) -> None:
        self.config_path = Path(
            config_path or os.getenv("SERVERS_CONFIG_PATH", "servers.json")
        )
        self._master_lock = threading.Lock()
        self._server_locks: dict[str, threading.Lock] = {}
        self._profiles: dict[str, ServerProfile] = {}
        self._clients: dict[str, paramiko.SSHClient] = {}

    def _get_server_lock(self, server_id: str) -> threading.Lock:
        with self._master_lock:
            if server_id not in self._server_locks:
                self._server_locks[server_id] = threading.Lock()
            return self._server_locks[server_id]

    def reload_profiles(self) -> list[ServerPublicProfile]:
        """Beolvassa a szerverprofilokat a servers.json fájlból."""
        if not self.config_path.exists():
            logger.warning("A %s fájl nem található, üres profillista.", self.config_path)
            with self._master_lock:
                self._profiles.clear()
            return []

        try:
            raw_content = self.config_path.read_text(encoding="utf-8")
            parsed: Any = json.loads(raw_content)
        except Exception as exc:
            logger.error("Hiba a %s beolvasásakor: %s", self.config_path, exc)
            raise SSHManagerError("A servers.json fájl hibás formátumú vagy nem olvasható.") from exc

        items: list[dict[str, Any]]
        if isinstance(parsed, dict) and "servers" in parsed and isinstance(parsed["servers"], list):
            items = parsed["servers"]
        elif isinstance(parsed, list):
            items = parsed
        else:
            raise SSHManagerError("A servers.json gyökéreleme lista kell legyen.")

        new_profiles: dict[str, ServerProfile] = {}
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            raw_name = str(item.get("name") or item.get("név") or f"szerver-{idx + 1}").strip()
            raw_id = str(item.get("id") or _slugify(raw_name)).strip()

            base_id = raw_id
            counter = 2
            while raw_id in new_profiles:
                raw_id = f"{base_id}-{counter}"
                counter += 1

            try:
                profile = ServerProfile(
                    id=raw_id,
                    name=raw_name,
                    host=str(item["host"]).strip(),
                    port=int(item.get("port", 22)),
                    user=str(item["user"]).strip(),
                    private_key_path=str(item["private_key_path"]).strip(),
                )
                new_profiles[profile.id] = profile
            except KeyError as missing_key:
                logger.error("Hiányzó mező a servers.json %d. elemében: %s", idx, missing_key)
            except Exception as exc:
                logger.error("Érvénytelen szerverprofil (%d. elem): %s", idx, exc)

        with self._master_lock:
            removed_ids = set(self._profiles.keys()) - set(new_profiles.keys())
            self._profiles = new_profiles

        for removed_id in removed_ids:
            self.disconnect_server(removed_id)

        logger.info("%d szerverprofil betöltve innen: %s", len(new_profiles), self.config_path)
        return self.list_public_profiles()

    def get_profile(self, server_id: str) -> ServerProfile:
        with self._master_lock:
            profile = self._profiles.get(server_id)
        if profile is None:
            raise SSHManagerError(f"Ismeretlen szerverprofil: '{server_id}'.")
        return profile

    def _is_client_active(self, client: paramiko.SSHClient | None) -> bool:
        if client is None:
            return False
        transport = client.get_transport()
        return transport is not None and transport.is_active()

    def list_public_profiles(self) -> list[ServerPublicProfile]:
        """Visszaadja a biztonságos, privát kulcs nélküli szerverlistát."""
        with self._master_lock:
            profiles_snapshot = list(self._profiles.values())
            clients_snapshot = dict(self._clients)

        result: list[ServerPublicProfile] = []
        for prof in profiles_snapshot:
            connected = self._is_client_active(clients_snapshot.get(prof.id))
            result.append(
                ServerPublicProfile(
                    id=prof.id,
                    name=prof.name,
                    host=prof.host,
                    port=prof.port,
                    user=prof.user,
                    connected=connected,
                )
            )
        return result

    def get_client(self, server_id: str) -> paramiko.SSHClient:
        """Élő SSHClient példányt ad vissza a kapcsolat-gyorsítótárból, vagy újat épít fel."""
        profile = self.get_profile(server_id)
        server_lock = self._get_server_lock(server_id)

        with server_lock:
            with self._master_lock:
                existing = self._clients.get(server_id)

            if self._is_client_active(existing):
                return existing  # type: ignore[return-value]

            if existing is not None:
                try:
                    existing.close()
                except Exception:
                    pass

            expanded_key = Path(os.path.expanduser(profile.private_key_path)).resolve()
            if not expanded_key.is_file():
                logger.error(
                    "SSH kulcs nem található a(z) '%s' profilhoz: %s",
                    server_id,
                    expanded_key,
                )
                raise SSHManagerError(
                    "A szerverprofilhoz beállított SSH privát kulcs nem található a backend szerveren."
                )

            client = paramiko.SSHClient()
            client.load_system_host_keys()
            client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

            try:
                client.connect(
                    hostname=profile.host,
                    port=profile.port,
                    username=profile.user,
                    key_filename=str(expanded_key),
                    look_for_keys=False,
                    allow_agent=False,
                    timeout=10,
                    banner_timeout=15,
                    auth_timeout=15,
                )
                transport = client.get_transport()
                if transport is not None:
                    transport.set_keepalive(25)
            except paramiko.PasswordRequiredException as exc:
                logger.error("Jelszóval védett SSH kulcs ('%s'): %s", server_id, exc)
                raise SSHManagerError(
                    "Az SSH privát kulcs jelszóval (passphrase) védett, ami nem támogatott."
                ) from exc
            except paramiko.AuthenticationException as exc:
                logger.warning("SSH hitelesítési hiba ('%s'): %s", server_id, exc)
                raise SSHManagerError(
                    f"SSH hitelesítés sikertelen ({profile.user}@{profile.host})."
                ) from exc
            except (socket.timeout, TimeoutError) as exc:
                logger.warning("SSH időtúllépés ('%s'): %s", server_id, exc)
                raise SSHManagerError(
                    f"Időtúllépés a(z) {profile.host}:{profile.port} elérésekor."
                ) from exc
            except paramiko.SSHException as exc:
                logger.error("SSH protokollhiba ('%s'): %s", server_id, exc)
                raise SSHManagerError(
                    "SSH protokollhiba történt a kapcsolat felépítése közben."
                ) from exc
            except OSError as exc:
                logger.warning("Hálózati hiba ('%s'): %s", server_id, exc)
                raise SSHManagerError(
                    f"Hálózati hiba: {profile.host}:{profile.port} nem érhető el."
                ) from exc

            with self._master_lock:
                self._clients[server_id] = client

            logger.info(
                "SSH kapcsolat felépítve: %s (%s@%s:%d)",
                profile.name,
                profile.user,
                profile.host,
                profile.port,
            )
            return client

    def open_pty_channel(
        self,
        server_id: str,
        cols: int = 100,
        rows: int = 30,
        term: str = "xterm-256color",
    ) -> paramiko.Channel:
        """Interaktív PTY shell csatornát nyit a megadott méretekkel."""
        safe_cols = max(10, min(500, int(cols)))
        safe_rows = max(5, min(200, int(rows)))

        client = self.get_client(server_id)
        transport = client.get_transport()

        try:
            if transport is None or not transport.is_active():
                raise paramiko.SSHException("Inaktív transport.")
            channel = transport.open_session()
        except paramiko.SSHException:
            self.disconnect_server(server_id)
            client = self.get_client(server_id)
            transport = client.get_transport()
            if transport is None or not transport.is_active():
                raise SSHManagerError("Nem sikerült aktív SSH munkamenetet nyitni.")
            channel = transport.open_session()

        try:
            channel.set_combine_stderr(True)
            channel.get_pty(term=term, width=safe_cols, height=safe_rows)
            channel.invoke_shell()
            return channel
        except paramiko.SSHException as exc:
            try:
                channel.close()
            except Exception:
                pass
            logger.error("PTY shell indítási hiba ('%s'): %s", server_id, exc)
            raise SSHManagerError("Nem sikerült interaktív terminál héjat indítani.") from exc

    def open_sftp(self, server_id: str) -> paramiko.SFTPClient:
        """SFTP kliens nyitása a későbbi Szerkesztő & SFTP modulhoz."""
        client = self.get_client(server_id)
        try:
            return client.open_sftp()
        except paramiko.SSHException:
            self.disconnect_server(server_id)
            client = self.get_client(server_id)
            try:
                return client.open_sftp()
            except Exception as exc:
                logger.error("SFTP nyitási hiba ('%s'): %s", server_id, exc)
                raise SSHManagerError("Nem sikerült SFTP alrendszert nyitni a szerveren.") from exc

    def exec_command(
        self, server_id: str, command: str, timeout: int = 30
    ) -> tuple[int, str, str]:
        """Nem-interaktív parancsfuttatás a későbbi Rendszer / Docker / Hálózat modulokhoz."""
        client = self.get_client(server_id)
        try:
            _, stdout, stderr = client.exec_command(command, timeout=timeout)
            out_str = stdout.read().decode("utf-8", errors="replace")
            err_str = stderr.read().decode("utf-8", errors="replace")
            exit_code = stdout.channel.recv_exit_status()
            return exit_code, out_str, err_str
        except Exception as exc:
            logger.error("Parancsfuttatási hiba ('%s'): %s", server_id, exc)
            raise SSHManagerError("Hiba történt a távoli parancs végrehajtása közben.") from exc

    def disconnect_server(self, server_id: str) -> None:
        server_lock = self._get_server_lock(server_id)
        with server_lock:
            with self._master_lock:
                client = self._clients.pop(server_id, None)
            if client is not None:
                try:
                    client.close()
                except Exception:
                    pass
                logger.info("SSH kapcsolat bontva: %s", server_id)

    def close_all(self) -> None:
        with self._master_lock:
            server_ids = list(self._clients.keys())
        for sid in server_ids:
            self.disconnect_server(sid)


ssh_manager = SSHManager()