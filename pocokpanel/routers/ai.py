import asyncio
import logging
import os
import threading
from typing import Any, Literal

from dotenv import load_dotenv
from fastapi import APIRouter, Depends, HTTPException, status
from google import genai
from google.genai import types
from google.genai.errors import APIError
from pydantic import BaseModel, Field

from core.auth import require_auth
from core.ssh_manager import SSHManagerError, ssh_manager

load_dotenv()

logger = logging.getLogger("pocokpanel.ai")

router = APIRouter(
    prefix="/api/ai",
    tags=["ai"],
    dependencies=[Depends(require_auth)],
)

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
MAX_CONTEXT_CHARS = 15_000
MAX_HISTORY_TURNS = 20

AVAILABLE_MODELS: list[dict[str, Any]] = [
    {
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 3.5 Flash-Lite",
        "price_label": "$0.30 / $2.50 (1M) • Fastest",
        "description": "Gyors log- és hibajegy-elemzéshez",
        "input_price_per_m": 0.30,
        "output_price_per_m": 2.50,
        "thinking_levels": ["minimal", "low", "medium", "high"],
        "default_thinking": "minimal",
    },
    {
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 4 Hydrogen",
        "price_label": "$1.50 / $7.50 (1M) • Fast",
        "description": "Kódjavításhoz és hibajegyek megoldásához",
        "input_price_per_m": 1.50,
        "output_price_per_m": 7.50,
        "thinking_levels": ["low", "medium", "high", "xhigh"],
        "default_thinking": "high",
    },
    {
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 4 Neon",
        "price_label": "$3.00 / $15.00 (1M) • Moderate",
        "description": "Mélyebb biztonsági audithoz és hibakereséshez",
        "input_price_per_m": 3.00,
        "output_price_per_m": 15.00,
        "thinking_levels": ["low", "medium", "high", "xhigh"],
        "default_thinking": "high",
    },
    {
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 4 Carbon",
        "price_label": "$4.00 / $20.00 (1M) • Deliberate",
        "description": "Csúcsmodell komplex architektúra- és sérülékenység-elemzéshez",
        "input_price_per_m": 4.00,
        "output_price_per_m": 20.00,
        "thinking_levels": ["low", "medium", "high"],
        "default_thinking": "medium",
    },
]

MODELS_BY_ID: dict[str, dict[str, Any]] = {m["id"]: m for m in AVAILABLE_MODELS}

SYSTEM_INSTRUCTION = (
    "Te a PocokPanel beépített senior Linux rendszerüzemeltető, DevOps és kiberbiztonsági AI asszisztense vagy. "
    "Válaszolj magyar nyelven, tömören, lényegretörően és gyakorlatiasan.\n"
    "Kötelező szabályok:\n"
    "1. Minden terminálban közvetlenül futtatható shell/Linux parancsot KÖTELEZŐEN önálló ```bash kódblokkba tegyél! "
    "A parancsok elé ne írj '$' vagy '#' prompt jelet, hogy a kódblokk egyetlen kattintással beilleszthető legyen a terminálba.\n"
    "2. Nem-shell forráskódokat (pl. Python, JavaScript, HTML, Nginx, YAML patch) a saját nyelvi címkéjükkel "
    "(pl. ```python, ```javascript, ```yaml) láss el, NE ```bash címkével!\n"
    "3. Kockázatos vagy adatvesztéssel járó parancsok (pl. rm, tűzfal szabály törlés, szolgáltatás leállítás) előtt "
    "röviden figyelmeztesd a felhasználót.\n"
    "4. Ha csatolt kontextust (fájltartalmat, terminál kimenetet, Docker logot vagy Biztonsági/Hibajegyet) kapsz, "
    "konkrétan annak a tartalmából és PoC lépéseiből indulj ki: add meg a kiváltó okot, a lépésről lépésre követhető "
    "javítási tervet, a biztonságos kódrészletet és az újratesztelési parancsot.\n"
    "5. Soha ne kérj el és ne jeleníts meg nyílt szövegű jelszavakat, API kulcsokat vagy privát SSH kulcsokat."
)

_client_lock = threading.Lock()
_cached_client: genai.Client | None = None
_cached_key: str = ""


# --- Pydantic modellek ---


class ModelOption(BaseModel):
    id: str
    label: str
    price_label: str
    description: str
    input_price_per_m: float
    output_price_per_m: float
    thinking_levels: list[str]
    default_thinking: str


class AiStatusResponse(BaseModel):
    configured: bool
    model: str
    available_models: list[ModelOption]


class ChatHistoryItem(BaseModel):
    role: Literal["user", "model", "assistant"]
    content: str = Field(..., min_length=1, max_length=30000)


class AttachedContext(BaseModel):
    type: Literal["file", "terminal", "docker_log", "custom"] = "custom"
    label: str = Field(default="", max_length=300)
    content: str = Field(default="")


class AiChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=12000)
    history: list[ChatHistoryItem] = Field(default_factory=list)
    server_id: str | None = Field(default=None, max_length=128)
    server_name: str | None = Field(default=None, max_length=128)
    server_system: str | None = Field(default=None, max_length=256)
    context: AttachedContext | None = None
    model: str | None = Field(default=None, max_length=64)
    thinking_level: str | None = Field(default=None, max_length=24)


class AiChatResponse(BaseModel):
    reply: str
    model: str
    thinking_level: str
    context_truncated: bool = False
    input_tokens: int = 0
    output_tokens: int = 0
    estimated_cost_usd: float = 0.0


# --- Segédfüggvények ---


def _get_default_model_name() -> str:
    env_model = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL).strip()
    if env_model in MODELS_BY_ID:
        return env_model
    return DEFAULT_GEMINI_MODEL


def _resolve_model_and_thinking(
    requested_model: str | None, requested_thinking: str | None
) -> tuple[dict[str, Any], str]:
    model_id = (requested_model or "").strip() or _get_default_model_name()
    model_meta = MODELS_BY_ID.get(model_id)
    if not model_meta:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Nem támogatott modell: '{model_id}'.",
        )

    allowed_levels: list[str] = model_meta["thinking_levels"]
    default_level: str = model_meta["default_thinking"]

    raw_level = (requested_thinking or "").strip().lower()
    if not raw_level or raw_level == "default":
        effective_level = default_level
    elif raw_level in allowed_levels:
        effective_level = raw_level
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"A '{model_id}' modell nem támogatja a '{raw_level}' thinking szintet. "
                f"Engedélyezett értékek: {', '.join(allowed_levels)}."
            ),
        )

    return model_meta, effective_level


def _get_genai_client() -> genai.Client:
    global _cached_client, _cached_key

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="A GEMINI_API_KEY nincs beállítva a szerver .env fájljában.",
        )

    with _client_lock:
        if _cached_client is None or _cached_key != api_key:
            _cached_client = genai.Client(api_key=api_key)
            _cached_key = api_key
        return _cached_client


def _truncate_context(ctx: AttachedContext) -> tuple[str, bool]:
    raw = ctx.content
    if len(raw) <= MAX_CONTEXT_CHARS:
        return raw, False

    if ctx.type in ("terminal", "docker_log"):
        return raw[-MAX_CONTEXT_CHARS:], True
    return raw[:MAX_CONTEXT_CHARS], True


def _build_server_header(body: AiChatRequest) -> str:
    srv_name = (body.server_name or "").strip()
    srv_sys = (body.server_system or "").strip()

    if body.server_id:
        try:
            prof = ssh_manager.get_profile(body.server_id)
            if not srv_name:
                srv_name = prof.name
            conn_info = f"{prof.user}@{prof.host}:{prof.port}"
            srv_sys = f"{srv_sys} ({conn_info})".strip() if srv_sys else conn_info
        except SSHManagerError:
            pass

    if not srv_name and not srv_sys:
        return ""

    parts = []
    if srv_name:
        parts.append(f"Aktív szerver: {srv_name}")
    if srv_sys:
        parts.append(f"Rendszer/Elérés: {srv_sys}")
    return f"[{' | '.join(parts)}]"


def _build_contents(body: AiChatRequest) -> tuple[list[types.Content], bool]:
    contents: list[types.Content] = []

    recent_history = body.history[-MAX_HISTORY_TURNS:]
    for item in recent_history:
        text = item.content.strip()
        if not text:
            continue
        norm_role = "user" if item.role == "user" else "model"

        if not contents and norm_role == "model":
            continue

        if contents and contents[-1].role == norm_role:
            prev_text = contents[-1].parts[0].text or ""
            contents[-1] = types.Content(
                role=norm_role,
                parts=[types.Part(text=f"{prev_text}\n\n{text}")],
            )
        else:
            contents.append(
                types.Content(
                    role=norm_role,
                    parts=[types.Part(text=text)],
                )
            )

    prompt_blocks: list[str] = []
    server_header = _build_server_header(body)
    if server_header:
        prompt_blocks.append(server_header)

    context_truncated = False
    if body.context and body.context.content.strip():
        trimmed_ctx, context_truncated = _truncate_context(body.context)
        type_labels = {
            "file": "Megnyitott fájl",
            "terminal": "Terminál kimenet",
            "docker_log": "Docker konténer log",
            "custom": "Csatolt kontextus / Hibajegy",
        }
        kind_str = type_labels.get(body.context.type, "Kontextus")
        label_part = f" — {body.context.label}" if body.context.label else ""
        trunc_part = " (15 000 karakterre vágva)" if context_truncated else ""

        prompt_blocks.append(
            f"[Csatolt kontextus: {kind_str}{label_part}{trunc_part}]\n"
            f"```\n{trimmed_ctx}\n```"
        )

    prompt_blocks.append(body.message.strip())
    final_user_text = "\n\n".join(prompt_blocks)

    if contents and contents[-1].role == "user":
        prev_text = contents[-1].parts[0].text or ""
        contents[-1] = types.Content(
            role="user",
            parts=[types.Part(text=f"{prev_text}\n\n{final_user_text}")],
        )
    else:
        contents.append(
            types.Content(
                role="user",
                parts=[types.Part(text=final_user_text)],
            )
        )

    return contents, context_truncated


def _sync_generate_reply(
    model_meta: dict[str, Any],
    thinking_level: str,
    contents: list[types.Content],
) -> tuple[str, int, int, float]:
    client = _get_genai_client()
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_INSTRUCTION,
        temperature=0.25,
        thinking_config=types.ThinkingConfig(thinking_level=thinking_level.upper()),
    )
    response = client.models.generate_content(
        model=model_meta["id"],
        contents=contents,
        config=config,
    )
    reply_text = (response.text or "").strip()
    if not reply_text:
        reply_text = "A modell nem adott vissza szöveges választ erre a kérésre."

    usage = getattr(response, "usage_metadata", None)
    in_tokens = int(getattr(usage, "prompt_token_count", 0) or 0)
    cand_tokens = int(getattr(usage, "candidates_token_count", 0) or 0)
    thought_tokens = int(getattr(usage, "thoughts_token_count", 0) or 0)
    out_tokens = cand_tokens + thought_tokens

    est_cost = (
        (in_tokens / 1_000_000.0) * model_meta["input_price_per_m"]
        + (out_tokens / 1_000_000.0) * model_meta["output_price_per_m"]
    )
    return reply_text, in_tokens, out_tokens, round(est_cost, 6)


# --- API Végpontok ---


@router.get("/status", response_model=AiStatusResponse)
async def get_ai_status() -> AiStatusResponse:
    """Jelzi, hogy be van-e állítva a GEMINI_API_KEY, és visszaadja a választható modelleket."""
    configured = bool(os.getenv("GEMINI_API_KEY", "").strip())
    return AiStatusResponse(
        configured=configured,
        model=_get_default_model_name(),
        available_models=[ModelOption(**m) for m in AVAILABLE_MODELS],
    )


@router.post("/chat", response_model=AiChatResponse)
async def chat_with_gemini(body: AiChatRequest) -> AiChatResponse:
    """Kontextusérzékeny chat végpont a Gemini modellekhez állítható thinking_level-lel."""
    model_meta, effective_thinking = _resolve_model_and_thinking(
        body.model, body.thinking_level
    )
    contents, was_truncated = _build_contents(body)

    try:
        reply, in_tok, out_tok, cost_usd = await asyncio.to_thread(
            _sync_generate_reply, model_meta, effective_thinking, contents
        )
        return AiChatResponse(
            reply=reply,
            model=model_meta["id"],
            thinking_level=effective_thinking,
            context_truncated=was_truncated,
            input_tokens=in_tok,
            output_tokens=out_tok,
            estimated_cost_usd=cost_usd,
        )
    except HTTPException:
        raise
    except APIError as exc:
        code = getattr(exc, "code", None)
        logger.warning("Gemini API hiba (code=%s): %s", code, exc)
        if code == 429:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="A Gemini API kérésszám-korlátja (kvóta) ideiglenesen betelt. Próbáld újra pár másodperc múlva.",
            ) from exc
        if code in (400, 401, 403):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Gemini API hitelesítési vagy konfigurációs hiba (ellenőrizd a GEMINI_API_KEY értékét vagy a modell jogosultságát).",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="A Gemini AI szolgáltatás hibát jelzett a válasz generálásakor.",
        ) from exc
    except Exception as exc:
        logger.exception("Váratlan hiba az AI chat végponton: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Váratlan szerveroldali hiba történt az AI válasz generálása közben.",
        ) from exc
