import os
import time
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import icalendar
import recurring_ical_events

TZ = ZoneInfo("Europe/Budapest")
_cache: dict[str, Any] = {"ts": 0.0, "events": []}


def _guess_category(title: str, location: str) -> str:
    text = f"{title} {location}".lower()
    if any(k in text for k in ("előadás", "labor", "gyakorlat", "szeminárium", "zh", "vizsga", "egyetem", "óe", "nik")):
        return "Egyetem"
    if any(k in text for k in ("edzés", "futás", "terem", "boulder", "kondi", "meccs")):
        return "Edzés"
    if any(k in text for k in ("szerver", "backup", "zfs", "docker", "karbantartás")):
        return "Szerver"
    return "Személyes"


def get_upcoming_events() -> list[dict[str, Any]]:
    raw_urls = os.getenv("GCAL_ICS_URL", "").strip()
    if not raw_urls:
        return []

    now_ts = time.time()
    if now_ts - _cache["ts"] < 300 and _cache["events"]:
        return _cache["events"]

    now = datetime.now(TZ)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    tomorrow_start = today_start + timedelta(days=1)
    day_after_start = today_start + timedelta(days=2)

    result: list[dict[str, Any]] = []
    urls = [u.strip().replace("webcal://", "https://") for u in raw_urls.split(",") if u.strip()]

    for u_idx, ics_url in enumerate(urls):
        try:
            resp = httpx.get(ics_url, timeout=10.0, follow_redirects=True)
            resp.raise_for_status()
            cal = icalendar.Calendar.from_ical(resp.content)
        except Exception:
            continue

        raw_events = recurring_ical_events.of(cal).between(today_start, day_after_start)
        for idx, ev in enumerate(raw_events):
            dtstart = ev.get("DTSTART").dt
            dtend = ev.get("DTEND").dt if ev.get("DTEND") else dtstart

            if not isinstance(dtstart, datetime):
                start_dt = datetime.combine(dtstart, datetime.min.time(), tzinfo=TZ)
                start_str, end_str = "00:00", "23:59"
            else:
                start_dt = dtstart.astimezone(TZ) if dtstart.tzinfo else dtstart.replace(tzinfo=TZ)
                end_dt = (dtend.astimezone(TZ) if dtend.tzinfo else dtend.replace(tzinfo=TZ)) if isinstance(dtend, datetime) else start_dt
                start_str = start_dt.strftime("%H:%M")
                end_str = end_dt.strftime("%H:%M")

            if today_start <= start_dt < tomorrow_start:
                day_label = "today"
            elif tomorrow_start <= start_dt < day_after_start:
                day_label = "tomorrow"
            else:
                continue

            title = str(ev.get("SUMMARY", "Névtelen esemény"))
            location = str(ev.get("LOCATION", "")) if ev.get("LOCATION") else ""

            result.append({
                "id": f"ics-{u_idx}-{idx}-{start_str}",
                "day": day_label,
                "startTime": start_str,
                "endTime": end_str,
                "title": title,
                "location": location,
                "category": _guess_category(title, location),
                "_sort": start_dt.timestamp(),
            })

    result.sort(key=lambda x: x["_sort"])
    for item in result:
        item.pop("_sort", None)

    _cache["ts"] = now_ts
    _cache["events"] = result
    return result
