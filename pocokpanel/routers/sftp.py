import asyncio
import contextlib
import errno
import logging
import posixpath
import stat
from collections.abc import AsyncGenerator
from datetime import datetime, timezone
from typing import Literal
from urllib.parse import quote

import paramiko
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core.auth import require_auth
from core.ssh_manager import SSHManagerError, ssh_manager

logger = logging.getLogger("pocokpanel.sftp")

router = APIRouter(
    prefix="/api/sftp",
    tags=["sftp"],
    dependencies=[Depends(require_auth)],
)

# 2 MB-os korlát a szöveges fájlok beolvasására
MAX_EDITABLE_FILE_BYTES = 2 * 1024 * 1024
# Mentéskor engedékenyebb (5 MB) korlát, hogy egy ~2 MB-os fájl bővítése is menthető maradjon
MAX_SAVEABLE_FILE_BYTES = 5 * 1024 * 1024
# Letöltési chunk méret (64 KB)
DOWNLOAD_CHUNK_SIZE = 64 * 1024
# Rekurzív törlés maximális mélysége
MAX_DELETE_DEPTH = 32

# Gyanús vezérlőkarakterek bináris fájlok felismeréséhez (\t, \n, \r, \f, \v, \b, ESC kivételével)
_SUSPICIOUS_CONTROL_BYTES = frozenset(
    set(range(0, 32)) - {8, 9, 10, 11, 12, 13, 27}
)


# --- Pydantic modellek ---


class SFTPEntry(BaseModel):
    name: str
    path: str
    type: Literal["dir", "file"]
    is_symlink: bool = False
    broken_symlink: bool = False
    size: int
    permissions: str
    permissions_octal: str
    modified_time: int
    modified_iso: str


class DirectoryListResponse(BaseModel):
    server_id: str
    path: str
    parent_path: str | None
    home_path: str
    items: list[SFTPEntry]


class FileContentResponse(BaseModel):
    server_id: str
    name: str
    path: str
    size: int
    permissions: str
    permissions_octal: str
    modified_time: int
    content: str


class FileSaveRequest(BaseModel):
    path: str = Field(..., min_length=1)
    content: str


class FileSaveResponse(BaseModel):
    status: str = "ok"
    path: str
    size: int
    message: str


class RenameRequest(BaseModel):
    old_path: str = Field(..., min_length=1)
    new_path: str = Field(..., min_length=1)


class MkdirRequest(BaseModel):
    path: str = Field(..., min_length=1)
    parents: bool = False


class SFTPActionResponse(BaseModel):
    status: str = "ok"
    path: str
    message: str


class UploadResponse(BaseModel):
    status: str = "ok"
    directory: str
    uploaded_files: list[str]
    message: str


# --- Segédfüggvények ---


def _translate_sftp_exception(exc: Exception, server_id: str) -> HTTPException:
    """SFTP, Paramiko és OS kivételek biztonságos magyar HTTP hibává alakítása."""
    if isinstance(exc, HTTPException):
        return exc

    if isinstance(exc, SSHManagerError):
        code = (
            status.HTTP_404_NOT_FOUND
            if "Ismeretlen szerverprofil" in exc.safe_message
            else status.HTTP_502_BAD_GATEWAY
        )
        return HTTPException(status_code=code, detail=exc.safe_message)

    if isinstance(exc, FileNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="A megadott távoli fájl vagy könyvtár nem található.",
        )

    if isinstance(exc, PermissionError):
        return HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hozzáférés megtagadva a távoli szerveren (hiányzó jogosultság).",
        )

    if isinstance(exc, OSError):
        err_no = getattr(exc, "errno", None)
        if err_no == errno.ENOENT:
            return HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="A megadott távoli fájl vagy könyvtár nem található.",
            )
        if err_no in (errno.EACCES, errno.EPERM):
            return HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Nincs jogosultság a művelet végrehajtásához a távoli szerveren.",
            )
        if err_no == errno.EEXIST:
            return HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A megadott néven már létezik fájl vagy könyvtár.",
            )
        if err_no == errno.ENOTEMPTY:
            return HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A könyvtár nem üres.",
            )
        if err_no == errno.ENOSPC:
            return HTTPException(
                status_code=status.HTTP_507_INSUFFICIENT_STORAGE,
                detail="Nincs elég szabad tárhely a távoli szerveren.",
            )
        logger.warning("SFTP OSError (%s): %s", server_id, exc)
        return HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Fájlrendszeri hiba történt a távoli szerveren (ellenőrizd az útvonalat és a jogosultságokat).",
        )

    if isinstance(exc, (paramiko.SFTPError, paramiko.SSHException)):
        logger.error("Paramiko SFTP hiba (%s): %s", server_id, exc)
        return HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Hiba történt az SFTP kapcsolat kommunikációja során.",
        )

    logger.exception("Váratlan SFTP hiba (%s): %s", server_id, exc)
    return HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Váratlan szerveroldali hiba történt az SFTP művelet közben.",
    )


def _resolve_input_path(sftp: paramiko.SFTPClient, raw_path: str) -> str:
    """
    Lexikálisan normalizálja a távoli POSIX útvonalat anélkül, hogy feloldaná
    a cél szimbolikus linkjét, illetve működik még nem létező célfájlokra is.
    """
    cleaned = raw_path.strip()
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Az útvonal nem lehet üres.",
        )

    if cleaned in (".", "~"):
        return sftp.normalize(".")

    if cleaned.startswith("~/"):
        home = sftp.normalize(".")
        cleaned = posixpath.join(home, cleaned[2:])
    elif not cleaned.startswith("/"):
        home = sftp.normalize(".")
        cleaned = posixpath.join(home, cleaned)

    normalized = posixpath.normpath(cleaned)
    return normalized


def _format_permissions(st_mode: int | None) -> tuple[str, str]:
    if st_mode is None:
        return "----------", "0000"
    symbolic = stat.filemode(st_mode)
    octal_str = f"{stat.S_IMODE(st_mode):04o}"
    return symbolic, octal_str


def _format_mtime(st_mtime: int | float | None) -> tuple[int, str]:
    ts = int(st_mtime) if st_mtime is not None else 0
    iso = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
    return ts, iso


def _looks_binary(raw_bytes: bytes) -> bool:
    """Megvizsgálja, hogy a nyers bájtsorozat bináris adatot tartalmaz-e."""
    if not raw_bytes:
        return False
    if b"\x00" in raw_bytes:
        return True
    sample = raw_bytes[:8192]
    suspicious_count = sum(1 for b in sample if b in _SUSPICIOUS_CONTROL_BYTES)
    return (suspicious_count / len(sample)) > 0.02


def _path_exists_lstat(sftp: paramiko.SFTPClient, remote_path: str) -> bool:
    try:
        sftp.lstat(remote_path)
        return True
    except FileNotFoundError:
        return False
    except OSError as exc:
        if getattr(exc, "errno", None) == errno.ENOENT:
            return False
        raise


def _build_content_disposition(filename: str) -> str:
    """RFC 5987 kompatibilis Content-Disposition fejléc ékezetes fájlnevekhez is."""
    ascii_fallback = (
        filename.encode("ascii", errors="ignore").decode("ascii").replace('"', "")
        or "download"
    )
    utf8_quoted = quote(filename, safe="")
    return f'attachment; filename="{ascii_fallback}"; filename*=UTF-8\'\'{utf8_quoted}'


# --- Szinkron SFTP munkafüggvények (asyncio.to_thread számára) ---


def _sync_list_directory(
    server_id: str, requested_path: str | None
) -> DirectoryListResponse:
    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        home_path = sftp.normalize(".")

        if requested_path is None or requested_path.strip() in ("", ".", "~"):
            target = home_path
        else:
            target = _resolve_input_path(sftp, requested_path)

        canonical_path = sftp.normalize(target)
        dir_stat = sftp.stat(canonical_path)
        if not stat.S_ISDIR(dir_stat.st_mode or 0):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A megadott útvonal nem könyvtár.",
            )

        raw_entries = sftp.listdir_attr(canonical_path)
        items: list[SFTPEntry] = []

        for attr in raw_entries:
            name = attr.filename
            if name in (".", ".."):
                continue

            full_path = posixpath.join(canonical_path, name)
            mode = attr.st_mode or 0
            is_symlink = stat.S_ISLNK(mode)
            broken_symlink = False

            if is_symlink:
                try:
                    target_stat = sftp.stat(full_path)
                    is_dir = stat.S_ISDIR(target_stat.st_mode or 0)
                    effective_size = int(target_stat.st_size or 0)
                except OSError:
                    is_dir = False
                    broken_symlink = True
                    effective_size = int(attr.st_size or 0)
            else:
                is_dir = stat.S_ISDIR(mode)
                effective_size = int(attr.st_size or 0)

            perm_sym, perm_oct = _format_permissions(attr.st_mode)
            mtime_ts, mtime_iso = _format_mtime(attr.st_mtime)

            items.append(
                SFTPEntry(
                    name=name,
                    path=full_path,
                    type="dir" if is_dir else "file",
                    is_symlink=is_symlink,
                    broken_symlink=broken_symlink,
                    size=effective_size,
                    permissions=perm_sym,
                    permissions_octal=perm_oct,
                    modified_time=mtime_ts,
                    modified_iso=mtime_iso,
                )
            )

        # Könyvtárak előre, azon belül ábécérendben
        items.sort(key=lambda entry: (0 if entry.type == "dir" else 1, entry.name.lower()))

        parent_path: str | None = (
            None if canonical_path == "/" else posixpath.dirname(canonical_path)
        )

        return DirectoryListResponse(
            server_id=server_id,
            path=canonical_path,
            parent_path=parent_path,
            home_path=home_path,
            items=items,
        )


def _sync_read_text_file(server_id: str, raw_path: str) -> FileContentResponse:
    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        target_path = _resolve_input_path(sftp, raw_path)
        st = sftp.stat(target_path)

        if stat.S_ISDIR(st.st_mode or 0):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A megadott útvonal egy könyvtár, nem szöveges fájl.",
            )

        file_size = int(st.st_size or 0)
        if file_size > MAX_EDITABLE_FILE_BYTES:
            size_mb = file_size / (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=(
                    f"A fájl mérete ({size_mb:.2f} MB) meghaladja a 2 MB-os szerkesztési "
                    "korlátot. Használd a letöltés funkciót!"
                ),
            )

        with sftp.open(target_path, "rb") as remote_file:
            if 0 < file_size <= MAX_EDITABLE_FILE_BYTES:
                remote_file.prefetch(file_size)
            raw_bytes = remote_file.read(MAX_EDITABLE_FILE_BYTES + 1)

        if len(raw_bytes) > MAX_EDITABLE_FILE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="A fájl mérete meghaladja a 2 MB-os szerkesztési korlátot.",
            )

        if _looks_binary(raw_bytes):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="A fájl bináris formátumú, ezért nem nyitható meg a szövegszerkesztőben.",
            )

        try:
            text_content = raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail="A fájl nem érvényes UTF-8 kódolású (vagy bináris), ezért nem szerkeszthető.",
            ) from exc

        perm_sym, perm_oct = _format_permissions(st.st_mode)
        mtime_ts, _ = _format_mtime(st.st_mtime)

        return FileContentResponse(
            server_id=server_id,
            name=posixpath.basename(target_path),
            path=target_path,
            size=len(raw_bytes),
            permissions=perm_sym,
            permissions_octal=perm_oct,
            modified_time=mtime_ts,
            content=text_content,
        )


def _sync_save_text_file(
    server_id: str, raw_path: str, content: str
) -> FileSaveResponse:
    encoded = content.encode("utf-8")
    if len(encoded) > MAX_SAVEABLE_FILE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="A mentendő szöveg mérete meghaladja az 5 MB-os biztonsági korlátot.",
        )

    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        target_path = _resolve_input_path(sftp, raw_path)

        try:
            existing_stat = sftp.stat(target_path)
            if stat.S_ISDIR(existing_stat.st_mode or 0):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Nem lehet felülírni egy könyvtárat szöveges fájlként.",
                )
        except FileNotFoundError:
            pass
        except OSError as exc:
            if getattr(exc, "errno", None) != errno.ENOENT:
                raise

        with sftp.open(target_path, "wb") as remote_file:
            remote_file.set_pipelined(True)
            remote_file.write(encoded)

        return FileSaveResponse(
            path=target_path,
            size=len(encoded),
            message=f"Fájl sikeresen mentve: {posixpath.basename(target_path)}",
        )


def _sync_mkdir(server_id: str, raw_path: str, parents: bool) -> SFTPActionResponse:
    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        target_path = _resolve_input_path(sftp, raw_path)
        if target_path == "/":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A gyökérkönyvtár már létezik.",
            )

        if not parents:
            if _path_exists_lstat(sftp, target_path):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A megadott néven már létezik fájl vagy mappa.",
                )
            sftp.mkdir(target_path, mode=0o755)
        else:
            segments = [seg for seg in target_path.split("/") if seg]
            current = ""
            for seg in segments:
                current = f"{current}/{seg}"
                if not _path_exists_lstat(sftp, current):
                    sftp.mkdir(current, mode=0o755)

        return SFTPActionResponse(
            path=target_path,
            message=f"Mappa létrehozva: {posixpath.basename(target_path)}",
        )


def _sync_rename(
    server_id: str, raw_old_path: str, raw_new_path: str
) -> SFTPActionResponse:
    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        old_path = _resolve_input_path(sftp, raw_old_path)
        if old_path == "/":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A gyökérkönyvtár nem nevezhető át.",
            )

        if not _path_exists_lstat(sftp, old_path):
            raise FileNotFoundError(old_path)

        cleaned_new = raw_new_path.strip()
        if not cleaned_new:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Az új név nem lehet üres.",
            )

        # Ha csak egyszerű fájlnevet adtak meg "/" nélkül, maradjon ugyanabban a mappában
        if "/" not in cleaned_new and cleaned_new not in (".", "..", "~"):
            new_path = posixpath.join(posixpath.dirname(old_path), cleaned_new)
        else:
            new_path = _resolve_input_path(sftp, cleaned_new)

        if old_path == new_path:
            return SFTPActionResponse(
                path=new_path,
                message="A név nem változott.",
            )

        if _path_exists_lstat(sftp, new_path):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A célútvonalon már létezik fájl vagy mappa ezen a néven.",
            )

        sftp.rename(old_path, new_path)
        return SFTPActionResponse(
            path=new_path,
            message=f"Átnevezve erre: {posixpath.basename(new_path)}",
        )


def _remove_tree_recursive(
    sftp: paramiko.SFTPClient, target_dir: str, depth: int = 0
) -> None:
    if depth > MAX_DELETE_DEPTH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"A könyvtárszerkezet túl mély (>{MAX_DELETE_DEPTH} szint), a törlés megszakítva.",
        )

    for entry in sftp.listdir_attr(target_dir):
        if entry.filename in (".", ".."):
            continue
        child_path = posixpath.join(target_dir, entry.filename)
        mode = entry.st_mode or 0
        # Szimbolikus linket SOHA nem követünk, csak magát a linket töröljük!
        if stat.S_ISDIR(mode) and not stat.S_ISLNK(mode):
            _remove_tree_recursive(sftp, child_path, depth + 1)
        else:
            sftp.remove(child_path)

    sftp.rmdir(target_dir)


def _sync_delete(
    server_id: str, raw_path: str, recursive: bool
) -> SFTPActionResponse:
    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        target_path = _resolve_input_path(sftp, raw_path)
        if target_path == "/":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="A gyökérkönyvtár ('/') törlése biztonsági okból tiltott.",
            )

        st = sftp.lstat(target_path)
        mode = st.st_mode or 0

        if stat.S_ISDIR(mode) and not stat.S_ISLNK(mode):
            canonical = sftp.normalize(target_path)
            if canonical == "/":
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="A gyökérkönyvtár ('/') törlése biztonsági okból tiltott.",
                )
            if recursive:
                _remove_tree_recursive(sftp, target_path)
            else:
                sftp.rmdir(target_path)
        else:
            sftp.remove(target_path)

        return SFTPActionResponse(
            path=target_path,
            message=f"Törölve: {posixpath.basename(target_path)}",
        )


def _sync_upload_files(
    server_id: str,
    raw_directory: str,
    upload_items: list[tuple[str, UploadFile]],
) -> UploadResponse:
    with contextlib.closing(ssh_manager.open_sftp(server_id)) as sftp:
        target_dir = _resolve_input_path(sftp, raw_directory)
        canonical_dir = sftp.normalize(target_dir)

        dir_stat = sftp.stat(canonical_dir)
        if not stat.S_ISDIR(dir_stat.st_mode or 0):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A megadott feltöltési célútvonal nem könyvtár.",
            )

        uploaded_names: list[str] = []
        for safe_name, upload_obj in upload_items:
            dest_path = posixpath.join(canonical_dir, safe_name)
            upload_obj.file.seek(0)
            sftp.putfo(upload_obj.file, dest_path)
            uploaded_names.append(safe_name)

        return UploadResponse(
            directory=canonical_dir,
            uploaded_files=uploaded_names,
            message=f"{len(uploaded_names)} fájl sikeresen feltöltve.",
        )


# --- API Végpontok ---


@router.get("/{server_id}/list", response_model=DirectoryListResponse)
async def list_remote_directory(
    server_id: str,
    path: str | None = Query(
        default=None,
        description="Távoli könyvtár útvonala. Üresen hagyva a user home könyvtára.",
    ),
) -> DirectoryListResponse:
    """Könyvtár tartalmának listázása (mappák és fájlok metaadatokkal)."""
    try:
        return await asyncio.to_thread(_sync_list_directory, server_id, path)
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc


@router.get("/{server_id}/file", response_model=FileContentResponse)
async def read_remote_text_file(
    server_id: str,
    path: str = Query(..., min_length=1, description="A szöveges fájl teljes útvonala."),
) -> FileContentResponse:
    """UTF-8 szöveges fájl beolvasása szerkesztéshez (max. 2 MB, bináris szűréssel)."""
    try:
        return await asyncio.to_thread(_sync_read_text_file, server_id, path)
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc


@router.put("/{server_id}/file", response_model=FileSaveResponse)
async def save_remote_text_file(
    server_id: str,
    body: FileSaveRequest,
) -> FileSaveResponse:
    """UTF-8 szöveges fájl mentése vissza a távoli szerverre SFTP-n."""
    try:
        return await asyncio.to_thread(
            _sync_save_text_file, server_id, body.path, body.content
        )
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc


@router.post("/{server_id}/upload", response_model=UploadResponse)
async def upload_remote_files(
    server_id: str,
    directory: str = Form(..., description="Célkönyvtár a távoli szerveren."),
    files: list[UploadFile] = File(..., description="Feltöltendő fájl(ok)."),
) -> UploadResponse:
    """Egy vagy több fájl streamelt feltöltése a kiválasztott távoli könyvtárba."""
    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nem érkezett feltöltendő fájl.",
        )

    prepared: list[tuple[str, UploadFile]] = []
    for item in files:
        raw_name = (item.filename or "").replace("\\", "/").strip()
        safe_name = posixpath.basename(raw_name)
        if not safe_name or safe_name in (".", ".."):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Érvénytelen fájlnév a feltöltésben: '{item.filename}'.",
            )
        prepared.append((safe_name, item))

    try:
        return await asyncio.to_thread(
            _sync_upload_files, server_id, directory, prepared
        )
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc
    finally:
        for _, item in prepared:
            await item.close()


@router.get("/{server_id}/download")
async def download_remote_file(
    server_id: str,
    path: str = Query(..., min_length=1, description="A letöltendő fájl teljes útvonala."),
) -> StreamingResponse:
    """Távoli fájl streamelt letöltése SFTP-n keresztül."""
    sftp: paramiko.SFTPClient | None = None
    remote_file: paramiko.SFTPFile | None = None

    def _open_for_download() -> tuple[paramiko.SFTPClient, paramiko.SFTPFile, str, int]:
        client_sftp = ssh_manager.open_sftp(server_id)
        try:
            target_path = _resolve_input_path(client_sftp, path)
            st = client_sftp.stat(target_path)
            if stat.S_ISDIR(st.st_mode or 0):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Könyvtár közvetlenül nem tölthető le fájlként.",
                )
            file_size = int(st.st_size or 0)
            rf = client_sftp.open(target_path, "rb")
            if file_size > 0:
                rf.prefetch(file_size)
            filename = posixpath.basename(target_path) or "download"
            return client_sftp, rf, filename, file_size
        except Exception:
            client_sftp.close()
            raise

    try:
        sftp, remote_file, filename, file_size = await asyncio.to_thread(
            _open_for_download
        )
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc

    async def _file_stream() -> AsyncGenerator[bytes, None]:
        try:
            while True:
                chunk = await asyncio.to_thread(remote_file.read, DOWNLOAD_CHUNK_SIZE)
                if not chunk:
                    break
                yield chunk
        finally:
            try:
                await asyncio.to_thread(remote_file.close)
            except Exception:
                pass
            try:
                await asyncio.to_thread(sftp.close)
            except Exception:
                pass

    headers = {
        "Content-Disposition": _build_content_disposition(filename),
    }
    if file_size >= 0:
        headers["Content-Length"] = str(file_size)

    return StreamingResponse(
        _file_stream(),
        media_type="application/octet-stream",
        headers=headers,
    )


@router.post("/{server_id}/rename", response_model=SFTPActionResponse)
async def rename_remote_item(
    server_id: str,
    body: RenameRequest,
) -> SFTPActionResponse:
    """Távoli fájl vagy mappa átnevezése / áthelyezése felülírás elleni védelemmel."""
    try:
        return await asyncio.to_thread(
            _sync_rename, server_id, body.old_path, body.new_path
        )
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc


@router.delete("/{server_id}/item", response_model=SFTPActionResponse)
async def delete_remote_item(
    server_id: str,
    path: str = Query(..., min_length=1, description="A törlendő fájl vagy mappa útvonala."),
    recursive: bool = Query(
        default=True,
        description="Nem üres mappa rekurzív törlése (szimbolikus linkek követése nélkül).",
    ),
) -> SFTPActionResponse:
    """Távoli fájl, szimbolikus link vagy könyvtár biztonságos törlése."""
    try:
        return await asyncio.to_thread(_sync_delete, server_id, path, recursive)
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc


@router.post("/{server_id}/mkdir", response_model=SFTPActionResponse)
async def create_remote_directory(
    server_id: str,
    body: MkdirRequest,
) -> SFTPActionResponse:
    """Új mappa létrehozása a távoli szerveren."""
    try:
        return await asyncio.to_thread(
            _sync_mkdir, server_id, body.path, body.parents
        )
    except Exception as exc:
        raise _translate_sftp_exception(exc, server_id) from exc