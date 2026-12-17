import hashlib
import hmac
import logging
import os
import secrets
import time
from collections import defaultdict
from fastapi import HTTPException, Request, WebSocket, status
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger("pocokpanel.auth")

COOKIE_NAME = "pocok_session"
_RAW_SECRET = os.getenv("SECRET_KEY", "").strip()
_SECRET_KEY = (_RAW_SECRET if _RAW_SECRET else secrets.token_hex(32)).encode("utf-8")


def get_session_ttl() -> int:
    try:
        return max(300, int(os.getenv("SESSION_TTL", "86400")))
    except ValueError:
        return 86400


def is_cookie_secure() -> bool:
    return os.getenv("COOKIE_SECURE", "false").strip().lower() in ("1", "true", "yes")


def is_password_configured() -> bool:
    return bool(os.getenv("PANEL_PASSWORD", "").strip())


def verify_panel_password(candidate: str) -> bool:
    configured = os.getenv("PANEL_PASSWORD", "")
    if not configured or not candidate:
        return False
    return hmac.compare_digest(
        configured.encode("utf-8"),
        candidate.encode("utf-8"),
    )


def create_session_token() -> str:
    issued_at = str(int(time.time()))
    nonce = secrets.token_hex(16)
    payload = f"{issued_at}.{nonce}"
    signature = hmac.new(
        _SECRET_KEY,
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{payload}.{signature}"


def verify_session_token(token: str | None) -> bool:
    if not token:
        return False
    parts = token.split(".")
    if len(parts) != 3:
        return False

    issued_at_str, nonce, provided_sig = parts
    try:
        issued_at = int(issued_at_str)
    except ValueError:
        return False

    now = int(time.time())
    if issued_at > now + 60 or (now - issued_at) > get_session_ttl():
        return False

    payload = f"{issued_at_str}.{nonce}"
    expected_sig = hmac.new(
        _SECRET_KEY,
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    return hmac.compare_digest(expected_sig, provided_sig)


class LoginRateLimiter:
    """Egyszerű memóriabeli brute-force védelem IP cím alapján."""

    def __init__(self, max_attempts: int = 5, window_seconds: int = 60) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, list[float]] = defaultdict(list)

    def check_allowed(self, client_ip: str) -> None:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        recent = [ts for ts in self._attempts[client_ip] if ts > cutoff]
        self._attempts[client_ip] = recent
        if len(recent) >= self.max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Túl sok sikertelen belépési kísérlet. Próbáld újra 1 perc múlva.",
            )

    def record_failure(self, client_ip: str) -> None:
        self._attempts[client_ip].append(time.monotonic())

    def reset(self, client_ip: str) -> None:
        self._attempts.pop(client_ip, None)


login_rate_limiter = LoginRateLimiter()


def require_auth(request: Request) -> None:
    token = request.cookies.get(COOKIE_NAME)
    if not verify_session_token(token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Érvénytelen vagy lejárt munkamenet. Kérlek, jelentkezz be.",
        )


def verify_websocket_auth(websocket: WebSocket) -> bool:
    token = websocket.cookies.get(COOKIE_NAME)
    return verify_session_token(token)