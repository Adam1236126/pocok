import asyncio
import codecs
import json
import logging

import paramiko
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from starlette.websockets import WebSocketState

from core.auth import verify_websocket_auth
from core.ssh_manager import SSHManagerError, ssh_manager

logger = logging.getLogger("pocokpanel.ssh_ws")

router = APIRouter(tags=["ssh-terminal"])


@router.websocket("/ws/ssh/{server_id}")
async def ssh_terminal_websocket(
    websocket: WebSocket,
    server_id: str,
    cols: int = Query(default=100, ge=10, le=500),
    rows: int = Query(default=30, ge=5, le=200),
) -> None:
    await websocket.accept()

    if not verify_websocket_auth(websocket):
        await websocket.send_json(
            {
                "type": "error",
                "message": "Hitelesítés szükséges. Kérlek, jelentkezz be újra!",
            }
        )
        await websocket.close(code=4401)
        return

    try:
        profile = ssh_manager.get_profile(server_id)
    except SSHManagerError as exc:
        await websocket.send_json({"type": "error", "message": exc.safe_message})
        await websocket.close(code=4004)
        return

    await websocket.send_json(
        {
            "type": "status",
            "status": "connecting",
            "message": f"SSH kapcsolat építése: {profile.user}@{profile.host}:{profile.port}...",
        }
    )

    channel: paramiko.Channel | None = None
    try:
        channel = await asyncio.to_thread(
            ssh_manager.open_pty_channel,
            server_id,
            cols,
            rows,
        )
    except SSHManagerError as exc:
        await websocket.send_json({"type": "error", "message": exc.safe_message})
        await websocket.close(code=4000)
        return
    except Exception as exc:
        logger.exception("Váratlan SSH terminál nyitási hiba (%s): %s", server_id, exc)
        await websocket.send_json(
            {
                "type": "error",
                "message": "Váratlan szerverhiba történt az SSH kapcsolat indításakor.",
            }
        )
        await websocket.close(code=4000)
        return

    await websocket.send_json(
        {
            "type": "status",
            "status": "connected",
            "message": f"Kapcsolódva: {profile.name} ({profile.user}@{profile.host})",
        }
    )

    async def forward_ssh_to_ws(ssh_channel: paramiko.Channel) -> None:
        decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
        try:
            while True:
                chunk: bytes = await asyncio.to_thread(ssh_channel.recv, 8192)
                if not chunk:
                    tail = decoder.decode(b"", final=True)
                    if tail:
                        await websocket.send_json({"type": "output", "data": tail})
                    await websocket.send_json(
                        {
                            "type": "status",
                            "status": "disconnected",
                            "message": "A távoli terminál munkamenet lezárult.",
                        }
                    )
                    break

                text = decoder.decode(chunk, final=False)
                if text:
                    await websocket.send_json({"type": "output", "data": text})
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("SSH olvasó ciklus leállt (%s): %s", server_id, exc)

    async def forward_ws_to_ssh(ssh_channel: paramiko.Channel) -> None:
        try:
            while True:
                raw_message = await websocket.receive_text()
                try:
                    payload = json.loads(raw_message)
                except json.JSONDecodeError:
                    continue

                if not isinstance(payload, dict):
                    continue

                msg_type = payload.get("type")

                if msg_type == "input":
                    data = payload.get("data", "")
                    if isinstance(data, str) and data:
                        await asyncio.to_thread(
                            ssh_channel.sendall, data.encode("utf-8")
                        )

                elif msg_type == "resize":
                    try:
                        new_cols = max(10, min(500, int(payload.get("cols", 80))))
                        new_rows = max(5, min(200, int(payload.get("rows", 24))))
                        await asyncio.to_thread(
                            ssh_channel.resize_pty,
                            width=new_cols,
                            height=new_rows,
                        )
                    except (ValueError, TypeError, paramiko.SSHException):
                        pass

                elif msg_type == "ping":
                    await websocket.send_json(
                        {"type": "pong", "ts": payload.get("ts")}
                    )

        except WebSocketDisconnect:
            pass
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.debug("WS fogadó ciklus leállt (%s): %s", server_id, exc)

    reader_task = asyncio.create_task(forward_ssh_to_ws(channel))
    writer_task = asyncio.create_task(forward_ws_to_ssh(channel))

    try:
        _, pending = await asyncio.wait(
            {reader_task, writer_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
    finally:
        if channel is not None:
            try:
                await asyncio.to_thread(channel.close)
            except Exception:
                pass

        for task in (reader_task, writer_task):
            if not task.done():
                task.cancel()

        await asyncio.gather(reader_task, writer_task, return_exceptions=True)

        if websocket.client_state == WebSocketState.CONNECTED:
            try:
                await websocket.close()
            except Exception:
                pass