import json
import os
import sqlite3
from datetime import datetime, timedelta
from typing import Any

DB_PATH = os.getenv("POCOKCORE_DB_PATH", "data/pocokcore.db")


def get_conn() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def local_iso_date(offset_days: int = 0) -> str:
    return (datetime.now() + timedelta(days=offset_days)).strftime("%Y-%m-%d")


def default_meal_slots() -> list[dict[str, Any]]:
    return [
        {"id": "slot-1", "label": "Reggeli", "time": "08:00", "note": "Zabkása / tojás + vitaminok", "completed": False},
        {"id": "slot-2", "label": "Tízórai", "time": "10:30", "note": "Joghurt / szendvics", "completed": False},
        {"id": "slot-3", "label": "Ebéd", "time": "13:30", "note": "Főétkezés (csirke/rizs vagy készétel)", "completed": False},
        {"id": "slot-4", "label": "Uzsonna", "time": "16:30", "note": "Órák/meló közötti snack", "completed": False},
        {"id": "slot-5", "label": "Vacsora", "time": "20:00", "note": "Bőséges meleg vacsora", "completed": False},
        {"id": "slot-6", "label": "Esti turmix", "time": "21:30", "note": "Ha még hiányzik kalória", "completed": False},
    ]


def default_habits() -> list[dict[str, Any]]:
    return [
        {"id": "h-vit-c", "label": "C-vitamin", "type": "toggle", "current": 0, "target": 1, "completed": False},
        {"id": "h-vit-d", "label": "D-vitamin", "type": "toggle", "current": 0, "target": 1, "completed": False},
        {"id": "h-magnesium", "label": "Magnézium", "type": "toggle", "current": 0, "target": 1, "completed": False},
        {"id": "h-beres", "label": "Béres Csepp + C", "type": "toggle", "current": 0, "target": 1, "completed": False},
        {"id": "h-water", "label": "3L Víz", "type": "counter", "current": 0, "target": 3, "completed": False},
    ]


def init_db() -> None:
    conn = get_conn()
    cur = conn.cursor()

    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS meals (
            id TEXT PRIMARY KEY,
            iso_date TEXT NOT NULL,
            time TEXT NOT NULL,
            name TEXT NOT NULL,
            calories INTEGER NOT NULL,
            protein_g INTEGER NOT NULL,
            carbs_g INTEGER NOT NULL,
            fat_g INTEGER NOT NULL,
            source TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS weights (
            iso_date TEXT PRIMARY KEY,
            date_label TEXT NOT NULL,
            weight_kg REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS daily_supplements (
            iso_date TEXT PRIMARY KEY,
            habits_json TEXT NOT NULL,
            beres_taken_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS pantry (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            quantity TEXT NOT NULL,
            category TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS meal_schedules (
            iso_date TEXT PRIMARY KEY,
            slots_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS todos (
            id TEXT PRIMARY KEY,
            text TEXT NOT NULL,
            category TEXT NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notes (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            category TEXT NOT NULL,
            content TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS synced_events (
            id TEXT PRIMARY KEY,
            day TEXT NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            title TEXT NOT NULL,
            location TEXT NOT NULL,
            category TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS health_daily (
            iso_date TEXT PRIMARY KEY,
            steps INTEGER NOT NULL DEFAULT 0,
            step_goal INTEGER NOT NULL DEFAULT 10000,
            burned_kcal INTEGER NOT NULL DEFAULT 0,
            last_sync TEXT NOT NULL,
            workouts_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS chat_messages (
            id TEXT PRIMARY KEY,
            role TEXT NOT NULL,
            model TEXT,
            text TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            image_url TEXT,
            image_label TEXT,
            meal_card_json TEXT,
            command_card_json TEXT,
            created_ts INTEGER NOT NULL
        );
        """
    )

    # Alapértelmezett beállítások
    defaults = {
        "baseCalorieGoal": "2450",
        "macroTargets": json.dumps({"proteinG": 150, "carbsG": 380, "fatG": 90}),
        "quietWindowEnabled": "true",
    }
    for k, v in defaults.items():
        cur.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?);", (k, v))

    # Kezdő súlymérés, ha még üres
    if cur.execute("SELECT COUNT(*) FROM weights;").fetchone()[0] == 0:
        today = local_iso_date(0)
        cur.execute(
            "INSERT INTO weights (iso_date, date_label, weight_kg) VALUES (?, ?, ?);",
            (today, datetime.now().strftime("%m.%d"), 59.4),
        )

    # Kezdő jegyzet, ha még üres
    if cur.execute("SELECT COUNT(*) FROM notes;").fetchone()[0] == 0:
        cur.execute(
            "INSERT INTO notes (id, title, category, content, updated_at) VALUES (?, ?, ?, ?, ?);",
            (
                "nt-1",
                "1050 kcal Mentőöv Turmix Alaprecept",
                "Recept",
                "350 ml 3,5% tej + 100 g zabpehely + 45 g mogyoróvaj + 1 banán + 45 g tejsavó fehérje.",
                datetime.now().strftime("%Y.%m.%d"),
            ),
        )

    # Kezdő üdvözlő üzenet
    if cur.execute("SELECT COUNT(*) FROM chat_messages;").fetchone()[0] == 0:
        now_str = datetime.now().strftime("%H:%M")
        cur.execute(
            """INSERT INTO chat_messages
               (id, role, model, text, timestamp, created_ts)
               VALUES (?, 'assistant', 'Gemini 3.5 Flash-Lite', ?, ?, ?);""",
            (
                "msg-init",
                "PocokCore aktív a recskszerveren. Küldj egy ételfotót, dobd be a reggeli súlyod, vagy kérdezz rá a szerverekre!",
                now_str,
                int(datetime.now().timestamp() * 1000),
            ),
        )

    conn.commit()
    conn.close()
