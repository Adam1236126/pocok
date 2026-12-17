import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from core.auth import (
    COOKIE_NAME,
    create_session_token,
    get_session_ttl,
    is_cookie_secure,
    is_password_configured,
    login_rate_limiter,
    require_auth,
    verify_panel_password,
    verify_session_token,
)
from core.ssh_manager import SSHManagerError, ServerPublicProfile, ssh_manager
from routers.sftp import router as sftp_router
from routers.ssh_ws import router as ssh_ws_router
from routers.stats import router as stats_router
from routers.docker_ctrl import router as docker_router
from routers.network import router as network_router
from routers.ai import router as ai_router
from routers.issues import router as issues_router

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("pocokpanel.main")

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"


@asynccontextmanager
async def lifespan(_: FastAPI):
    if not is_password_configured():
        logger.warning(
            "FIGYELEM: A PANEL_PASSWORD nincs beállítva a .env fájlban! A belépés le van tiltva."
        )
    try:
        ssh_manager.reload_profiles()
    except SSHManagerError as exc:
        logger.error("Szerverprofilok betöltése sikertelen induláskor: %s", exc.safe_message)
    yield
    logger.info("PocokPanel leállítása, aktív SSH kapcsolatok lezárása...")
    ssh_manager.close_all()


app = FastAPI(
    title="PocokPanel",
    description="Moduláris webes szerverkezelő alkalmazás",
    version="0.2.0",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.include_router(ssh_ws_router)
app.include_router(sftp_router)
app.include_router(stats_router)
app.include_router(docker_router)
app.include_router(network_router)
app.include_router(ai_router)
app.include_router(issues_router)


class LoginRequest(BaseModel):
    password: str


@app.get("/", include_in_schema=False)
async def serve_spa() -> FileResponse:
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/api/auth/status")
async def auth_status(request: Request) -> dict[str, bool]:
    token = request.cookies.get(COOKIE_NAME)
    return {
        "authenticated": verify_session_token(token),
        "configured": is_password_configured(),
    }


@app.post("/api/auth/login")
async def auth_login(
    body: LoginRequest,
    request: Request,
    response: Response,
) -> dict[str, str]:
    client_ip = request.client.host if request.client else "unknown"
    login_rate_limiter.check_allowed(client_ip)

    if not is_password_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A szerveren nincs beállítva a PANEL_PASSWORD környezeti változó.",
        )

    if not verify_panel_password(body.password):
        login_rate_limiter.record_failure(client_ip)
        logger.warning("Sikertelen belépési kísérlet innen: %s", client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Hibás jelszó.",
        )

    login_rate_limiter.reset(client_ip)
    token = create_session_token()
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        max_age=get_session_ttl(),
        httponly=True,
        secure=is_cookie_secure(),
        samesite="lax",
        path="/",
    )
    logger.info("Sikeres belépés innen: %s", client_ip)
    return {"status": "ok", "message": "Sikeres bejelentkezés."}


@app.post("/api/auth/logout")
async def auth_logout(response: Response) -> dict[str, str]:
    response.delete_cookie(
        key=COOKIE_NAME,
        path="/",
        httponly=True,
        secure=is_cookie_secure(),
        samesite="lax",
    )
    return {"status": "ok", "message": "Kijelentkezve."}


@app.get(
    "/api/servers",
    response_model=list[ServerPublicProfile],
    dependencies=[Depends(require_auth)],
)
async def list_servers() -> list[ServerPublicProfile]:
    return ssh_manager.list_public_profiles()


@app.post(
    "/api/servers/reload",
    response_model=list[ServerPublicProfile],
    dependencies=[Depends(require_auth)],
)
async def reload_servers() -> list[ServerPublicProfile]:
    try:
        return ssh_manager.reload_profiles()
    except SSHManagerError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=exc.safe_message,
        ) from exc


@app.post(
    "/api/servers/{server_id}/disconnect",
    dependencies=[Depends(require_auth)],
)
async def disconnect_server(server_id: str) -> dict[str, str]:
    ssh_manager.get_profile(server_id)
    ssh_manager.disconnect_server(server_id)
    return {"status": "ok", "message": f"{server_id} SSH kapcsolat lezárva."}


if __name__ == "__main__":
    host = os.getenv("HOST", "0.0.0.0")
    try:
        port = int(os.getenv("PORT", "8000"))
    except ValueError:
        port = 8000

    uvicorn.run("main:app", host=host, port=port, reload=False)