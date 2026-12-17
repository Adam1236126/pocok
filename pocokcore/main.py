from server_monitor import get_server_status, get_servers_list, get_servers_list
import json
import os
import shutil
import time
import uuid
from datetime import datetime
from typing import Any

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from agent import classify_brain_dump_text, run_agent_chat
from calendar_sync import get_upcoming_events
from database import (
    default_habits,
    default_meal_slots,
    get_conn,
    init_db,
    local_iso_date,
)

load_dotenv(".env")

app = FastAPI(title="PocokCore AI Backend")


@app.on_event("startup")
def on_startup() -> None:
    init_db()


# --- Pydantic modellek ---
class ChatJsonRequest(BaseModel):
    prompt: str
    model: str = "Gemini 3.5 Flash-Lite"
    ticketId: str | None = None
    pantryItems: list[dict[str, Any]] | None = None


class MealCreateRequest(BaseModel):
    time: str
    name: str
    calories: int
    proteinG: int
    carbsG: int
    fatG: int
    source: str = "manual"


class WeightCreateRequest(BaseModel):
    weightKg: float


class BrainDumpRequest(BaseModel):
    text: str


class HealthSyncRequest(BaseModel):
    steps: int | None = None
    stepGoal: int | None = None
    burnedKcal: int | None = None
    workouts: list[dict[str, Any]] | None = None


class PantryUpdateRequest(BaseModel):
    action: str
    item: dict[str, Any] | None = None
    id: str | None = None


class SupplementsUpdateRequest(BaseModel):
    habits: list[dict[str, Any]]
    beresTakenAt: int | None = None


class MealSchedulePutRequest(BaseModel):
    date: str
    slots: list[dict[str, Any]]


# --- Segédfüggvények ---
def _get_local_server_metrics() -> dict[str, Any]:
    try:
        with open("/proc/uptime", "r") as f:
            up_sec = int(float(f.read().split()[0]))
        days, rem = divmod(up_sec, 86400)
        hours, _ = divmod(rem, 3600)
        uptime_str = f"{days} nap {hours:02d} óra"
    except Exception:
        uptime_str = "Online"

    try:
        load1, _, _ = os.getloadavg()
        cpus = os.cpu_count() or 1
        cpu_pct = min(100, int((load1 / cpus) * 100))
    except Exception:
        cpu_pct = 12

    try:
        meminfo = {}
        with open("/proc/meminfo", "r") as f:
            for line in f:
                parts = line.split(":")
                if len(parts) == 2:
                    meminfo[parts[0].strip()] = int(parts[1].strip().split()[0])
        total_gb = round(meminfo.get("MemTotal", 0) / 1024 / 1024, 1)
        avail_gb = round(meminfo.get("MemAvailable", 0) / 1024 / 1024, 1)
        used_gb = round(max(0.0, total_gb - avail_gb), 1)
    except Exception:
        total_gb, used_gb = 16.0, 4.2

    try:
        du = shutil.disk_usage("/")
        disk_pct = int((du.used / du.total) * 100)
    except Exception:
        disk_pct = 45

    return {
        "id": "srv-recsk",
        "name": "recskszerver",
        "host": "100.117.32.119 • Otthoni Homelab",
        "online": True,
        "uptime": uptime_str,
        "cpuPercent": cpu_pct,
        "ramUsedGb": used_gb,
        "ramTotalGb": total_gb,
        "diskPercent": disk_pct,
        "containersRunning": 1,
        "containersTotal": 1,
    }


def _get_all_events() -> list[dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute("SELECT * FROM synced_events ORDER BY iso_date ASC, start_time ASC;").fetchall()
    conn.close()
    today_s = local_iso_date(0)
    tomorrow_s = local_iso_date(1)
    local_evs = [
        {
            "id": r["id"],
            "isoDate": r["iso_date"] or (today_s if r["day"] == "today" else tomorrow_s if r["day"] == "tomorrow" else ""),
            "day": "today" if (r["iso_date"] == today_s or (not r["iso_date"] and r["day"] == "today")) else ("tomorrow" if (r["iso_date"] == tomorrow_s or (not r["iso_date"] and r["day"] == "tomorrow")) else None),
            "startTime": r["start_time"],
            "endTime": r["end_time"],
            "allDay": bool(r["all_day"]) if "all_day" in r.keys() else False,
            "title": r["title"],
            "location": r["location"],
            "description": r["description"] if "description" in r.keys() else "",
            "category": r["category"],
        }
        for r in rows
    ]
    return local_evs + get_upcoming_events()


def _build_dashboard_payload() -> dict[str, Any]:
    conn = get_conn()
    cur = conn.cursor()
    today = local_iso_date(0)
    tomorrow = local_iso_date(1)

    settings = {r["key"]: r["value"] for r in cur.execute("SELECT key, value FROM settings;").fetchall()}
    base_goal = int(settings.get("baseCalorieGoal", "2450"))
    macro_targets = json.loads(settings.get("macroTargets", '{"proteinG":150,"carbsG":380,"fatG":90}'))
    quiet_enabled = settings.get("quietWindowEnabled", "true") == "true"

    # Mai étkezések
    meals = [
        {
            "id": r["id"],
            "time": r["time"],
            "name": r["name"],
            "calories": r["calories"],
            "proteinG": r["protein_g"],
            "carbsG": r["carbs_g"],
            "fatG": r["fat_g"],
            "source": r["source"],
        }
        for r in cur.execute("SELECT * FROM meals WHERE iso_date = ? ORDER BY time ASC;", (today,)).fetchall()
    ]

    # Samsung Health
    h_row = cur.execute("SELECT * FROM health_daily WHERE iso_date = ?;", (today,)).fetchone()
    if h_row:
        health = {
            "steps": h_row["steps"],
            "stepGoal": h_row["step_goal"],
            "burnedKcal": h_row["burned_kcal"],
            "lastSync": h_row["last_sync"],
            "workouts": json.loads(h_row["workouts_json"]),
        }
    else:
        health = {
            "steps": 0,
            "stepGoal": 10000,
            "burnedKcal": 0,
            "lastSync": "Még nincs",
            "workouts": [],
        }

    # Súlymérések (utolsó 14)
    w_rows = cur.execute("SELECT * FROM weights ORDER BY iso_date DESC LIMIT 14;").fetchall()
    weights = [
        {"date": r["date_label"], "isoDate": r["iso_date"], "weightKg": r["weight_kg"]}
        for r in reversed(w_rows)
    ]

    # Vitaminok és Béres csepp
    sup_row = cur.execute("SELECT * FROM daily_supplements WHERE iso_date = ?;", (today,)).fetchone()
    if sup_row:
        habits = json.loads(sup_row["habits_json"])
        beres_taken_at = sup_row["beres_taken_at"]
    else:
        habits = default_habits()
        beres_taken_at = None

    # Hűtő & Készételek
    pantry = [
        {"id": r["id"], "name": r["name"], "quantity": r["quantity"], "category": r["category"]}
        for r in cur.execute("SELECT * FROM pantry;").fetchall()
    ]

    # Étkezési ütemterv (Ma és Holnap)
    meal_schedules: dict[str, Any] = {}
    for d in (today, tomorrow):
        s_row = cur.execute("SELECT slots_json FROM meal_schedules WHERE iso_date = ?;", (d,)).fetchone()
        meal_schedules[d] = json.loads(s_row["slots_json"]) if s_row else default_meal_slots()

    # Teendők
    todos = [
        {
            "id": r["id"],
            "text": r["text"],
            "category": r["category"],
            "done": bool(r["done"]),
            "createdAt": r["created_at"],
        }
        for r in cur.execute("SELECT * FROM todos ORDER BY rowid DESC;").fetchall()
    ]

    # Tudásbázis jegyzetek
    notes = [
        {
            "id": r["id"],
            "title": r["title"],
            "category": r["category"],
            "content": r["content"],
            "updatedAt": r["updated_at"],
        }
        for r in cur.execute("SELECT * FROM notes ORDER BY rowid DESC;").fetchall()
    ]

    # Chat üzenetek (utolsó 30)
    m_rows = cur.execute("SELECT * FROM chat_messages ORDER BY created_ts DESC LIMIT 30;").fetchall()
    messages = []
    for r in reversed(m_rows):
        msg: dict[str, Any] = {
            "id": r["id"],
            "role": r["role"],
            "text": r["text"],
            "timestamp": r["timestamp"],
        }
        if r["model"]:
            msg["model"] = r["model"]
        if r["image_url"]:
            msg["imageUrl"] = r["image_url"]
        if r["image_label"]:
            msg["imageLabel"] = r["image_label"]
        if r["meal_card_json"]:
            msg["mealCard"] = json.loads(r["meal_card_json"])
        if r["command_card_json"]:
            msg["commandCard"] = json.loads(r["command_card_json"])
        messages.append(msg)

    conn.close()

    recsk_srv = _get_local_server_metrics()
    azure_srv = {
        "id": "srv-azure",
        "name": "Azure VM",
        "host": "Azure Cloud • B2s",
        "online": True,
        "uptime": "Aktív",
        "cpuPercent": 15,
        "ramUsedGb": 1.8,
        "ramTotalGb": 4,
        "diskPercent": 42,
        "containersRunning": 2,
        "containersTotal": 2,
    }

    return {
        "baseCalorieGoal": base_goal,
        "macroTargets": macro_targets,
        "meals": meals,
        "health": health,
        "weights": weights,
        "habits": habits,
        "beresTakenAt": beres_taken_at,
        "pantry": pantry,
        "mealSchedules": meal_schedules,
        "events": _get_all_events(),
        "todos": todos,
        "notes": notes,
        "servers": get_servers_list(),
        "tickets": [],
        "quietWindowEnabled": quiet_enabled,
        "quietWindowReason": "Egyetemi / Munka sáv • Csak Critical riasztás aktív",
        "messages": messages,
    }


def _build_context_summary(dash: dict[str, Any]) -> str:
    eaten_kcal = sum(m["calories"] for m in dash["meals"])
    eaten_prot = sum(m["proteinG"] for m in dash["meals"])
    total_goal = dash["baseCalorieGoal"] + dash["health"]["burnedKcal"]
    rem_kcal = total_goal - eaten_kcal
    rem_prot = dash["macroTargets"]["proteinG"] - eaten_prot
    pantry_str = ", ".join(f"{p['name']} ({p['quantity']}, {p['category']})" for p in dash["pantry"]) or "Üres"
    return (
        f"- Mai kalória: {eaten_kcal} / {total_goal} kcal (hiányzik még: {rem_kcal} kcal)\n"
        f"- Mai fehérje: {eaten_prot} / {dash['macroTargets']['proteinG']} g (hiányzik még: {rem_prot} g)\n"
        f"- Samsung Health: {dash['health']['steps']} lépés, +{dash['health']['burnedKcal']} kcal elégetve\n"
        f"- Hűtő & Készételek: {pantry_str}"
    )


# --- API Végpontok ---
@app.get("/api/core/dashboard")
def api_get_dashboard() -> dict[str, Any]:
    return _build_dashboard_payload()


@app.post("/api/core/chat")
async def api_post_chat(
    request: Request,
    prompt: str | None = Form(default=None),
    model: str = Form(default="Gemini 3.5 Flash-Lite"),
    image: UploadFile | None = File(default=None),
    image_mode: str | None = Form(default=None),
    ticket_id: str | None = Form(default=None),
) -> dict[str, Any]:
    content_type = request.headers.get("content-type", "")
    image_bytes: bytes | None = None
    image_label: str | None = None

    if "application/json" in content_type:
        body = await request.json()
        prompt_text = body.get("prompt", "")
        model_label = body.get("model", "Gemini 3.5 Flash-Lite")
        ticket_id = body.get("ticketId")
        if ticket_id:
            prompt_text = f"[PocokPanel hibajegy #{ticket_id}] {prompt_text}"
    else:
        prompt_text = prompt or ""
        model_label = model
        if image is not None:
            image_bytes = await image.read()
            image_label = image.filename

    dash = _build_dashboard_payload()
    ctx_summary = _build_context_summary(dash)

    now = datetime.now()
    hhmm = now.strftime("%H:%M")
    now_ms = int(time.time() * 1000)

    conn = get_conn()
    cur = conn.cursor()

    # Felhasználói üzenet mentése
    cur.execute(
        """INSERT INTO chat_messages
           (id, role, text, timestamp, image_label, created_ts)
           VALUES (?, 'user', ?, ?, ?, ?);""",
        (f"msg-{uuid.uuid4().hex[:8]}", prompt_text or "📷 Kép csatolva", hhmm, image_label, now_ms),
    )

    ai_res = run_agent_chat(
        prompt=prompt_text,
        model_label=model_label,
        context_summary=ctx_summary,
        image_bytes=image_bytes,
        image_mode=image_mode,
    )

    # Ha új naptáreseményt kért a chatben
    if ai_res.get("newCalendarEvent"):
        ev = ai_res["newCalendarEvent"]
        try:
            create_google_event(
                title=ev["title"],
                iso_date=ev["isoDate"],
                start_time=ev["startTime"],
                end_time=ev["endTime"],
                location=ev.get("location", ""),
            )
        except Exception as exc:
            ai_res["text"] = f"{ai_res.get('text', '')}\n⚠️ Google Naptár mentési hiba: {exc}"

    # Ha hűtőfotóról felismert alapanyagokat, rögtön mentsük a SQLite kamrába
    if ai_res.get("recognizedPantryItems"):
        for item in ai_res["recognizedPantryItems"]:
            cur.execute(
                "INSERT INTO pantry (id, name, quantity, category) VALUES (?, ?, ?, ?);",
                (
                    f"p-{uuid.uuid4().hex[:8]}",
                    item.get("name", "Ismeretlen"),
                    item.get("quantity", "1 adag"),
                    item.get("category", "Alapanyag"),
                ),
            )

    ai_msg_id = f"msg-{uuid.uuid4().hex[:8]}"
    ai_text = ai_res.get("text", "")
    meal_card = ai_res.get("mealCard")
    if isinstance(meal_card, dict):
        meal_card["addedToDay"] = False
    if meal_card and meal_card.get("addedToDay"):
        meal_name = meal_card.get("name", "Étkezés")
        if meal_card.get("portion"):
            meal_name = f"{meal_name} ({meal_card['portion']})"
        cur.execute(
            """INSERT INTO meals (id, iso_date, time, name, calories, protein_g, carbs_g, fat_g, source)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);""",
            (
                f"m-{uuid.uuid4().hex[:8]}",
                local_iso_date(0),
                hhmm,
                meal_name,
                int(meal_card.get("calories", 0)),
                int(meal_card.get("proteinG", 0)),
                int(meal_card.get("carbsG", 0)),
                int(meal_card.get("fatG", 0)),
                "ai-photo" if image_bytes else "ai-chat",
            ),
        )
    cmd_card = ai_res.get("commandCard")

    cur.execute(
        """INSERT INTO chat_messages
           (id, role, model, text, timestamp, meal_card_json, command_card_json, created_ts)
           VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?);""",
        (
            ai_msg_id,
            model_label,
            ai_text,
            hhmm,
            json.dumps(meal_card) if meal_card else None,
            json.dumps(cmd_card) if cmd_card else None,
            now_ms + 1,
        ),
    )
    conn.commit()
    conn.close()

    reply: dict[str, Any] = {
        "id": ai_msg_id,
        "role": "assistant",
        "model": model_label,
        "text": ai_text,
        "timestamp": hhmm,
    }
    if meal_card:
        reply["mealCard"] = meal_card
    if cmd_card:
        reply["commandCard"] = cmd_card
    return reply


@app.post("/api/core/meal")
def api_add_meal(req: MealCreateRequest) -> dict[str, Any]:
    meal_id = f"m-{uuid.uuid4().hex[:8]}"
    today = local_iso_date(0)
    conn = get_conn()
    conn.execute(
        """INSERT INTO meals (id, iso_date, time, name, calories, protein_g, carbs_g, fat_g, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);""",
        (meal_id, today, req.time, req.name, req.calories, req.proteinG, req.carbsG, req.fatG, req.source),
    )
    conn.commit()
    conn.close()
    return {"id": meal_id, **req.model_dump()}


@app.post("/api/core/weight")
def api_log_weight(req: WeightCreateRequest) -> dict[str, Any]:
    today = local_iso_date(0)
    date_label = datetime.now().strftime("%m.%d")
    w = round(req.weightKg, 1)
    conn = get_conn()
    conn.execute(
        """INSERT INTO weights (iso_date, date_label, weight_kg)
           VALUES (?, ?, ?)
           ON CONFLICT(iso_date) DO UPDATE SET weight_kg = excluded.weight_kg;""",
        (today, date_label, w),
    )
    conn.commit()
    conn.close()
    return {"date": date_label, "isoDate": today, "weightKg": w}


@app.post("/api/core/brain-dump")
def api_brain_dump(req: BrainDumpRequest) -> dict[str, Any]:
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Üres bejegyzés")

    cls = classify_brain_dump_text(req.text)
    if cls["kind"] == "weight":
        w_entry = api_log_weight(WeightCreateRequest(weightKg=cls["weightKg"]))
        return {"classification": cls, "weightEntry": w_entry}

    todo_id = f"td-{uuid.uuid4().hex[:8]}"
    created_at = f"Ma {datetime.now().strftime('%H:%M')}"
    conn = get_conn()
    conn.execute(
        "INSERT INTO todos (id, text, category, done, created_at) VALUES (?, ?, ?, 0, ?);",
        (todo_id, cls["text"], cls["category"], created_at),
    )
    conn.commit()
    conn.close()

    return {
        "classification": cls,
        "todoItem": {
            "id": todo_id,
            "text": cls["text"],
            "category": cls["category"],
            "done": False,
            "createdAt": created_at,
        },
    }


@app.post("/api/core/health/sync")
def api_health_sync(req: HealthSyncRequest) -> dict[str, Any]:
    today = local_iso_date(0)
    hhmm = datetime.now().strftime("%H:%M")
    conn = get_conn()
    row = conn.execute("SELECT * FROM health_daily WHERE iso_date = ?;", (today,)).fetchone()

    steps = req.steps if req.steps is not None else (row["steps"] if row else 0)
    step_goal = req.stepGoal if req.stepGoal is not None else (row["step_goal"] if row else 10000)
    burned = req.burnedKcal if req.burnedKcal is not None else (row["burned_kcal"] if row else 0)
    workouts = req.workouts if req.workouts is not None else (json.loads(row["workouts_json"]) if row else [])

    conn.execute(
        """INSERT INTO health_daily (iso_date, steps, step_goal, burned_kcal, last_sync, workouts_json)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(iso_date) DO UPDATE SET
             steps = excluded.steps,
             step_goal = excluded.step_goal,
             burned_kcal = excluded.burned_kcal,
             last_sync = excluded.last_sync,
             workouts_json = excluded.workouts_json;""",
        (today, steps, step_goal, burned, hhmm, json.dumps(workouts)),
    )
    conn.commit()
    conn.close()

    return {
        "steps": steps,
        "stepGoal": step_goal,
        "burnedKcal": burned,
        "lastSync": hhmm,
        "workouts": workouts,
    }


@app.post("/api/core/pantry")
def api_update_pantry(req: PantryUpdateRequest) -> dict[str, Any]:
    conn = get_conn()
    if req.action == "add" and req.item:
        new_id = f"p-{uuid.uuid4().hex[:8]}"
        conn.execute(
            "INSERT INTO pantry (id, name, quantity, category) VALUES (?, ?, ?, ?);",
            (
                new_id,
                req.item.get("name", ""),
                req.item.get("quantity", "1 db"),
                req.item.get("category", "Alapanyag"),
            ),
        )
        conn.commit()
        conn.close()
        return {"added": {"id": new_id, **req.item}}

    if req.action == "delete" and req.id:
        conn.execute("DELETE FROM pantry WHERE id = ?;", (req.id,))
        conn.commit()
        conn.close()
        return {"deletedId": req.id}

    conn.close()
    raise HTTPException(status_code=400, detail="Érvénytelen pantry művelet")


@app.post("/api/core/supplements")
def api_update_supplements(req: SupplementsUpdateRequest) -> dict[str, Any]:
    today = local_iso_date(0)
    conn = get_conn()
    conn.execute(
        """INSERT INTO daily_supplements (iso_date, habits_json, beres_taken_at)
           VALUES (?, ?, ?)
           ON CONFLICT(iso_date) DO UPDATE SET
             habits_json = excluded.habits_json,
             beres_taken_at = excluded.beres_taken_at;""",
        (today, json.dumps(req.habits), req.beresTakenAt),
    )
    conn.commit()
    conn.close()
    return {"habits": req.habits, "beresTakenAt": req.beresTakenAt}


@app.put("/api/core/meal-schedule")
def api_save_meal_schedule(req: MealSchedulePutRequest) -> dict[str, Any]:
    conn = get_conn()
    conn.execute(
        """INSERT INTO meal_schedules (iso_date, slots_json)
           VALUES (?, ?)
           ON CONFLICT(iso_date) DO UPDATE SET slots_json = excluded.slots_json;""",
        (req.date, json.dumps(req.slots)),
    )
    conn.commit()
    conn.close()
    return {"date": req.date, "slots": req.slots}



from zoneinfo import ZoneInfo

def _guess_ev_category(title: str, location: str) -> str:
    txt = f"{title} {location}".lower()
    if any(k in txt for k in ("előadás", "labor", "gyakorlat", "szeminárium", "zh", "vizsga", "egyetem", "óe", "nik")):
        return "Egyetem"
    if any(k in txt for k in ("edzés", "futás", "terem", "boulder", "kondi", "meccs")):
        return "Edzés"
    if any(k in txt for k in ("szerver", "backup", "zfs", "docker")):
        return "Szerver"
    return "Személyes"


@app.post("/api/core/calendar/sync")
async def api_sync_calendar(request: Request) -> dict[str, Any]:
    raw_bytes = await request.body()
    print("MACRODROID_CAL_RAW:", raw_bytes.decode("utf-8", errors="replace")[:1500], flush=True)
    payload = await request.json()

    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        if "events" in payload and isinstance(payload["events"], list):
            items = payload["events"]
        else:
            # MacroDroid tömb-szótár ("0": {...}, "1": {...}) vagy egyetlen esemény kezelése
            dict_vals = [v for v in payload.values() if isinstance(v, dict)]
            items = dict_vals if dict_vals else [payload]
    else:
        items = []

    tz = ZoneInfo("Europe/Budapest")
    today_str = local_iso_date(0)
    tomorrow_str = local_iso_date(1)
    max_date_str = local_iso_date(14)

    conn = get_conn()
    conn.execute("DELETE FROM synced_events;")
    saved = 0

    for idx, ev in enumerate(items):
        if not isinstance(ev, dict):
            continue
        ev_lc = {str(k).strip().lower(): v for k, v in ev.items()}
        title = str(ev_lc.get("title") or ev_lc.get("summary") or ev_lc.get("name") or ev_lc.get("cím") or "").strip()
        if not title:
            continue
        location = str(ev_lc.get("location") or ev_lc.get("place") or ev_lc.get("helyszín") or "").strip()
        day = ev_lc.get("day")
        start_time = ev_lc.get("starttime")
        end_time = ev_lc.get("endtime")

        if not day or not start_time:
            raw_start = ev_lc.get("start timestamp") or ev_lc.get("start_time") or ev_lc.get("start") or ev_lc.get("startms") or ev_lc.get("begin")
            raw_end = ev_lc.get("end timestamp") or ev_lc.get("end_time") or ev_lc.get("end") or ev_lc.get("endms") or raw_start
            try:
                if isinstance(raw_start, (int, float)) or (isinstance(raw_start, str) and raw_start.strip().isdigit()):
                    ts_s = int(float(raw_start))
                    ts_e = int(float(raw_end))
                    if ts_s > 10_000_000_000:
                        ts_s /= 1000
                    if ts_e > 10_000_000_000:
                        ts_e /= 1000
                    s_dt = datetime.fromtimestamp(ts_s, tz=tz)
                    e_dt = datetime.fromtimestamp(ts_e, tz=tz)
                else:
                    s_dt = datetime.fromisoformat(str(raw_start)).astimezone(tz)
                    e_dt = datetime.fromisoformat(str(raw_end)).astimezone(tz)
                ev_date = s_dt.strftime("%Y-%m-%d")
                if ev_date < today_str or ev_date > max_date_str:
                    continue
                if ev_date == today_str:
                    day = "today"
                elif ev_date == tomorrow_str:
                    day = "tomorrow"
                else:
                    day = ev_date
                start_time = s_dt.strftime("%H:%M")
                end_time = e_dt.strftime("%H:%M")
            except Exception:
                continue
        else:
            ev_date = str(ev_lc.get("isodate") or (today_str if day == "today" else tomorrow_str if day == "tomorrow" else "")).strip()
            if not ev_date:
                continue

        all_day = 1 if str(ev_lc.get("all day event") or ev_lc.get("allday") or ev_lc.get("all_day") or "").lower() in ("true", "1", "yes") else 0
        description = str(ev_lc.get("description") or "").strip()
        cat = ev_lc.get("category") or _guess_ev_category(title, location)
        conn.execute(
            """INSERT INTO synced_events (id, day, iso_date, start_time, end_time, all_day, title, location, description, category)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);""",
            (f"sc-{idx}-{ev_date}-{start_time}", day, ev_date, start_time, end_time or start_time, all_day, title, location, description, cat),
        )
        saved += 1

    conn.commit()
    conn.close()
    return {"status": "ok", "synced": saved}



@app.put("/api/core/meals/{meal_id}")
async def api_update_meal(meal_id: str, request: Request) -> dict[str, Any]:
    body = await request.json()
    conn = get_conn()
    row = conn.execute("SELECT id FROM meals WHERE id = ?;", (meal_id,)).fetchone()
    if not row:
        conn.close()
        return {"status": "not_found", "id": meal_id}

    fields = []
    params = []
    col_map = {
        "name": "name",
        "title": "name",
        "kcal": "kcal",
        "calories": "kcal",
        "proteinG": "protein_g",
        "protein_g": "protein_g",
        "carbsG": "carbs_g",
        "carbs_g": "carbs_g",
        "fatG": "fat_g",
        "fat_g": "fat_g",
        "time": "time",
    }
    for k, col in col_map.items():
        if k in body and body[k] is not None:
            fields.append(f"{col} = ?")
            params.append(body[k])

    if fields:
        params.append(meal_id)
        conn.execute(f"UPDATE meals SET {', '.join(fields)} WHERE id = ?;", params)
        conn.commit()
    conn.close()
    return {"status": "ok", "id": meal_id}

# --- React Frontend kiszolgálása ---
if os.path.isdir("static/assets"):
    app.mount("/assets", StaticFiles(directory="static/assets"), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        return JSONResponse(status_code=404, content={"detail": "Not found"})
    candidate = os.path.join("static", full_path)
    if full_path and os.path.isfile(candidate):
        return FileResponse(candidate)
    index_file = os.path.join("static", "index.html")
    if os.path.isfile(index_file):
        return FileResponse(index_file)
    return JSONResponse(
        content={"status": "PocokCore API fut", "hint": "Másold a lefordított React dist/ mappát a static/ alá."}
    )
