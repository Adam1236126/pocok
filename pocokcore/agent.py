import io
import json
import os
import re
from typing import Any

from dotenv import load_dotenv
from google import genai
from google.genai import types
from PIL import Image

load_dotenv(".env")

MODEL_MAP = {
    "Gemini 3.5 Flash-Lite": "gemini-3.5-flash-lite",
    "Gemini 4 Hydrogen": "gemini-3.5-flash-lite",
    "Gemini 4 Neon": "gemini-3.5-flash-lite",
    "Gemini 4 Carbon": "gemini-3.5-flash-lite",
    "Claude Fable 5.2": "gemini-3.5-flash-lite",
}


def get_genai_client() -> genai.Client:
    return genai.Client(
        vertexai=True,
        project=os.getenv("GOOGLE_CLOUD_PROJECT", "flash-hour-321712"),
        location=os.getenv("GOOGLE_CLOUD_LOCATION", "global"),
    )


def resolve_model_id(label: str) -> str:
    if label in MODEL_MAP:
        return MODEL_MAP[label]
    if label.startswith("gemini-"):
        return label
    return "gemini-3.5-flash-lite"


def compress_image(raw_bytes: bytes, max_side: int = 1024) -> bytes:
    img = Image.open(io.BytesIO(raw_bytes))
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    img.thumbnail((max_side, max_side))
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=82)
    return out.getvalue()


def run_agent_chat(
    prompt: str,
    model_label: str,
    context_summary: str,
    image_bytes: bytes | None = None,
    image_mode: str | None = None,
) -> dict[str, Any]:
    client = get_genai_client()
    model_id = resolve_model_id(model_label)

    system_instruction = f"""Te vagy a PocokCore AI, Ádám személyes parancsnoki központja (tömegnövelés/hízás, egyetemi időbeosztás, kiberbiztonság és Linux szerverüzemeltetés).
Válaszolj tömören, gyakorlatiasan, barátságos de lényegretörő stílusban, magyar nyelven.

Aktuális élő állapot:
{context_summary}

Szabályok:
1. Ha ételfotót vagy tápértéktáblázatot kapsz, becsüld meg pontosan az adagot, kalóriát és makrókat (fehérje, szénhidrát, zsír), és töltsd ki a `mealCard` mezőt.
2. Ha hűtőfotót kapsz (`image_mode == 'fridge'`), sorold fel a felismert alapanyagokat/készételeket a `recognizedPantryItems` listában (`Alapanyag` vagy `Készétel` kategóriával).
3. Ha a felhasználó „Mentőöv kalóriabombát” vagy otthoni készletből ételötletet kér, vedd figyelembe a még hiányzó napi kalóriát/fehérjét és a hűtőkészletet, és ha konkrét ételt javasolsz, add vissza a `mealCard` mezőben is, hogy egy kattintással rögzíthesse.
4. Ha a felhasználó új eseményt, órát, edzést vagy programot szeretne rögzíteni a naptárba, töltsd ki a `newCalendarEvent` mezőt (YYYY-MM-DD dátummal és HH:MM időpontokkal).
5. Ha szerver-hibajegyről vagy diagnosztikáról van szó, adj konkrét, biztonságos Linux/Docker ellenőrző parancsot a `commandCard` mezőben.
"""

    response_schema = {
        "type": "OBJECT",
        "properties": {
            "text": {"type": "STRING", "description": "A felhasználónak szóló magyar nyelvű válasz."},
            "mealCard": {
                "type": "OBJECT",
                "nullable": True,
                "properties": {
                    "name": {"type": "STRING"},
                    "portion": {"type": "STRING"},
                    "calories": {"type": "INTEGER"},
                    "proteinG": {"type": "INTEGER"},
                    "carbsG": {"type": "INTEGER"},
                    "fatG": {"type": "INTEGER"},
                    "addedToDay": {"type": "BOOLEAN"},
                },
                "required": ["name", "portion", "calories", "proteinG", "carbsG", "fatG", "addedToDay"],
            },
            "commandCard": {
                "type": "OBJECT",
                "nullable": True,
                "properties": {
                    "title": {"type": "STRING"},
                    "command": {"type": "STRING"},
                },
                "required": ["title", "command"],
            },
            "newCalendarEvent": {
                "type": "OBJECT",
                "nullable": True,
                "properties": {
                    "title": {"type": "STRING"},
                    "isoDate": {"type": "STRING", "description": "YYYY-MM-DD formátum"},
                    "startTime": {"type": "STRING", "description": "HH:MM formátum"},
                    "endTime": {"type": "STRING", "description": "HH:MM formátum"},
                    "location": {"type": "STRING"},
                },
                "required": ["title", "isoDate", "startTime", "endTime"],
            },
            "recognizedPantryItems": {
                "type": "ARRAY",
                "nullable": True,
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "name": {"type": "STRING"},
                        "quantity": {"type": "STRING"},
                        "category": {"type": "STRING", "enum": ["Alapanyag", "Készétel"]},
                    },
                    "required": ["name", "quantity", "category"],
                },
            },
        },
        "required": ["text"],
    }

    contents: list[Any] = []
    if image_bytes:
        jpeg_bytes = compress_image(image_bytes)
        contents.append(types.Part.from_bytes(data=jpeg_bytes, mime_type="image/jpeg"))

    mode_hint = f"[Kép mód: {image_mode}] " if image_mode else ""
    contents.append(f"{mode_hint}{prompt.strip() or 'Elemezd a csatolt képet!'}")

    resp = client.models.generate_content(
        model=model_id,
        contents=contents,
        config=types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=response_schema,
            temperature=0.3,
        ),
    )

    try:
        return json.loads(resp.text)
    except Exception:
        return {"text": resp.text or "Nem sikerült feldolgozni a választ."}


def classify_brain_dump_text(text: str) -> dict[str, Any]:
    clean = text.strip()
    # Gyors lokális felismerés súlymérésre (pl. "59.6 kg", "ma reggel 60,1kg")
    weight_match = re.search(r"\b([4-9]\d(?:[.,]\d{1,2})?)\s*kg\b", clean, re.IGNORECASE)
    if weight_match:
        val = round(float(weight_match.group(1).replace(",", ".")), 1)
        return {"kind": "weight", "weightKg": val}

    lower = clean.lower()
    if any(k in lower for k in ("docker", "szerver", "ssh", "ufw", "backup", "zfs", "nginx", "caddy", "pocokpanel", "port")):
        cat = "Szerver"
    elif any(k in lower for k in ("labor", "vizsga", "zh", "előadás", "beadandó", "egyetem", "pcap", "siem")):
        cat = "Egyetem"
    else:
        cat = "Személyes"

    return {"kind": "todo", "text": clean, "category": cat}
