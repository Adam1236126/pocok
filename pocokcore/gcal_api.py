import os
import time
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from google.oauth2 import service_account
from googleapiclient.discovery import build

TZ = ZoneInfo("Europe/Budapest")
SCOPES = ["https://www.googleapis.com/auth/calendar"]
_cache: dict[str, Any] = {"ts": 0.0, "events": []}


def _get_service():
    key_path = os.getenv("GOOGLE_APPLICATION_CREDENTIALS", "/home/adam/pocokcore/gcp-vertex-key.json")
    creds = service_account.Credentials.from_service_account_file(key_path, scopes=SCOPES)
    return build("calendar", "v3", credentials=creds, cache_discovery=False)


def _guess_category(title: str, location: str) -> str:
    text = f"{title} {location}".lower()
    if any(k in text for k in ("előadás", "labor", "gyakorlat", "szeminárium", "zh", "vizsga", "egyetem", "óe", "nik")):
        return "Egyetem"
    if any(k in text for k in ("edzés", "futás", "terem", "boulder", "kondi", "meccs")):
        return "Edzés"
    if any(k in text for k in ("szerver", "backup", "zfs", "docker", "karbantartás")):
        return "Szerver"
    return "Személyes"


def fetch_google_events() -> list[dict[str, Any]]:
    cal_id = os.getenv("GCAL_CALENDAR_ID", "").strip()
    if not cal_id:
        return []

    now_ts = time.time()
    if now_ts - _cache["ts"] < 120 and _cache["events"]:
        return _cache["events"]

    try:
        service = _get_service()
        now = datetime.now(TZ)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        tomorrow_start = today_start + timedelta(days=1)
        day_after_start = today_start + timedelta(days=2)

        resp = service.events().list(
            calendarId=cal_id,
            timeMin=today_start.isoformat(),
            timeMax=day_after_start.isoformat(),
            singleEvents=True,
            orderBy="startTime",
        ).execute()

        result: list[dict[str, Any]] = []
        for ev in resp.get("items", []):
            start_raw = ev.get("start", {})
            end_raw = ev.get("end", {})

            if "dateTime" in start_raw:
                s_dt = datetime.fromisoformat(start_raw["dateTime"]).astimezone(TZ)
                e_dt = datetime.fromisoformat(end_raw["dateTime"]).astimezone(TZ)
                start_str, end_str = s_dt.strftime("%H:%M"), e_dt.strftime("%H:%M")
            else:
                s_dt = datetime.strptime(start_raw["date"], "%Y-%m-%d").replace(tzinfo=TZ)
                start_str, end_str = "00:00", "23:59"

            day_label = "today" if today_start <= s_dt < tomorrow_start else "tomorrow"
            title = ev.get("summary", "Névtelen esemény")
            location = ev.get("location", "")

            result.append({
                "id": f"gcal-{ev['id']}",
                "day": day_label,
                "startTime": start_str,
                "endTime": end_str,
                "title": title,
                "location": location,
                "category": _guess_category(title, location),
            })

        _cache["ts"] = now_ts
        _cache["events"] = result
        return result
    except Exception:
        return _cache["events"]


def create_google_event(title: str, iso_date: str, start_time: str, end_time: str, location: str = "") -> dict[str, Any]:
    cal_id = os.getenv("GCAL_CALENDAR_ID", "").strip()
    if not cal_id:
        raise RuntimeError("GCAL_CALENDAR_ID nincs beállítva a .env-ben")

    service = _get_service()
    start_dt = datetime.strptime(f"{iso_date} {start_time}", "%Y-%m-%d %H:%M").replace(tzinfo=TZ)
    end_dt = datetime.strptime(f"{iso_date} {end_time}", "%Y-%m-%d %H:%M").replace(tzinfo=TZ)

    body = {
        "summary": title,
        "location": location,
        "start": {"dateTime": start_dt.isoformat(), "timeZone": "Europe/Budapest"},
        "end": {"dateTime": end_dt.isoformat(), "timeZone": "Europe/Budapest"},
    }
    created = service.events().insert(calendarId=cal_id, body=body).execute()
    _cache["ts"] = 0.0  # cache érvénytelenítése
    return {"id": created["id"], "title": title, "start": start_dt.isoformat(), "end": end_dt.isoformat()}
