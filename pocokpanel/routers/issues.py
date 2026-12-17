import asyncio
import logging
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Path as ApiPath, Query, Request, Response, status
from pydantic import BaseModel, Field, field_validator

from core.auth import require_auth

logger = logging.getLogger("pocokpanel.issues")

IssueCategory = Literal["Security", "Bug", "Performance", "UI"]
IssueSeverity = Literal["Critical", "High", "Medium", "Low", "Info"]
IssueModule = Literal[
    "SSH", "Kódszerkesztő", "FTP", "Docker", "Hálózat", "Auth", "Egyéb"
]
IssueStatus = Literal["Nyitott", "Folyamatban", "Javítva", "Ellenőrizve"]

VALID_CATEGORIES: tuple[str, ...] = ("Security", "Bug", "Performance", "UI")
VALID_SEVERITIES: tuple[str, ...] = ("Critical", "High", "Medium", "Low", "Info")
VALID_MODULES: tuple[str, ...] = (
    "SSH",
    "Kódszerkesztő",
    "FTP",
    "Docker",
    "Hálózat",
    "Auth",
    "Egyéb",
)
VALID_STATUSES: tuple[str, ...] = (
    "Nyitott",
    "Folyamatban",
    "Javítva",
    "Ellenőrizve",
)
RESOLVED_STATUSES: frozenset[str] = frozenset({"Javítva", "Ellenőrizve"})

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = Path(
    os.getenv("ISSUES_DB_PATH", str(BASE_DIR / "data" / "pocok_issues.db"))
).resolve()

_db_lock = threading.Lock()
_db_initialized = False


def verify_csrf_protection(request: Request) -> None:
    """
    Állapotmódosító kérések (POST, PATCH, DELETE) CSRF védelme:
    megköveteli az egyedi X-Requested-With fejlécet és ellenőrzi a Fetch Metadata fejlécet.
    """
    requested_with = request.headers.get("x-requested-with", "")
    if requested_with != "PocokPanel":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSRF védelem: hiányzó vagy érvénytelen X-Requested-With biztonsági fejléc.",
        )

    sec_fetch_site = request.headers.get("sec-fetch-site", "").strip().lower()
    if sec_fetch_site and sec_fetch_site not in ("same-origin", "none"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CSRF védelem: keresztoldali (cross-site) állapotmódosító kérés elutasítva.",
        )


router = APIRouter(
    prefix="/api/issues",
    tags=["issues"],
    dependencies=[Depends(require_auth)],
)


# --- Pydantic adatmodellek ---


class IssueItem(BaseModel):
    id: int
    title: str
    category: IssueCategory
    severity: IssueSeverity
    module: IssueModule
    status: IssueStatus
    description: str
    reproduction_steps: str
    remediation_notes: str
    created_at: str
    resolved_at: str | None = None


class IssueSummaryCounts(BaseModel):
    open_critical_high: int
    open_critical: int
    open_high: int
    open_total: int
    in_progress: int
    resolved_total: int
    total: int


class IssueListResponse(BaseModel):
    items: list[IssueItem]
    summary: IssueSummaryCounts


class IssueCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=250)
    category: IssueCategory
    severity: IssueSeverity
    module: IssueModule
    status: IssueStatus = "Nyitott"
    description: str = Field(..., min_length=1, max_length=30000)
    reproduction_steps: str = Field(default="", max_length=50000)
    remediation_notes: str = Field(default="", max_length=50000)

    @field_validator("title", "description")
    @classmethod
    def must_not_be_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A mező nem lehet üres vagy csupa szóköz.")
        return cleaned


class IssueUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=250)
    category: IssueCategory | None = None
    severity: IssueSeverity | None = None
    module: IssueModule | None = None
    status: IssueStatus | None = None
    description: str | None = Field(default=None, min_length=1, max_length=30000)
    reproduction_steps: str | None = Field(default=None, max_length=50000)
    remediation_notes: str | None = Field(default=None, max_length=50000)

    @field_validator("title", "description")
    @classmethod
    def optional_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A mező nem lehet üres vagy csupa szóköz.")
        return cleaned


class IssueDeleteResponse(BaseModel):
    status: str = "ok"
    id: int
    message: str


# --- SQLite adatbázis inicializálás és kapcsolatkezelés ---


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _get_connection() -> sqlite3.Connection:
    global _db_initialized

    if not _db_initialized:
        with _db_lock:
            if not _db_initialized:
                DB_PATH.parent.mkdir(parents=True, exist_ok=True)
                try:
                    os.chmod(DB_PATH.parent, 0o700)
                except OSError:
                    pass

                init_conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
                try:
                    init_conn.execute("PRAGMA journal_mode=WAL;")
                    init_conn.execute("PRAGMA foreign_keys=ON;")
                    init_conn.execute(
                        """
                        CREATE TABLE IF NOT EXISTS issues (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            title TEXT NOT NULL,
                            category TEXT NOT NULL CHECK(category IN ('Security', 'Bug', 'Performance', 'UI')),
                            severity TEXT NOT NULL CHECK(severity IN ('Critical', 'High', 'Medium', 'Low', 'Info')),
                            module TEXT NOT NULL CHECK(module IN ('SSH', 'Kódszerkesztő', 'FTP', 'Docker', 'Hálózat', 'Auth', 'Egyéb')),
                            status TEXT NOT NULL DEFAULT 'Nyitott' CHECK(status IN ('Nyitott', 'Folyamatban', 'Javítva', 'Ellenőrizve')),
                            description TEXT NOT NULL,
                            reproduction_steps TEXT DEFAULT '',
                            remediation_notes TEXT DEFAULT '',
                            created_at TEXT NOT NULL,
                            resolved_at TEXT
                        );
                        """
                    )
                    init_conn.execute(
                        "CREATE INDEX IF NOT EXISTS idx_issues_status ON issues(status);"
                    )
                    init_conn.execute(
                        "CREATE INDEX IF NOT EXISTS idx_issues_severity ON issues(severity);"
                    )
                    init_conn.execute(
                        "CREATE INDEX IF NOT EXISTS idx_issues_module ON issues(module);"
                    )
                    init_conn.commit()
                    try:
                        os.chmod(DB_PATH, 0o600)
                    except OSError:
                        pass
                    _db_initialized = True
                    logger.info("Biztonsági & Hibagyűjtő SQLite adatbázis kész: %s", DB_PATH)
                finally:
                    init_conn.close()

    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def _row_to_issue(row: sqlite3.Row) -> IssueItem:
    return IssueItem(
        id=int(row["id"]),
        title=str(row["title"]),
        category=row["category"],
        severity=row["severity"],
        module=row["module"],
        status=row["status"],
        description=str(row["description"]),
        reproduction_steps=str(row["reproduction_steps"] or ""),
        remediation_notes=str(row["remediation_notes"] or ""),
        created_at=str(row["created_at"]),
        resolved_at=str(row["resolved_at"]) if row["resolved_at"] else None,
    )


def _escape_like_pattern(raw_query: str) -> str:
    escaped = (
        raw_query.replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )
    return f"%{escaped}%"


# --- Szinkron SQLite műveletek (kizárólag paraméterezett lekérdezésekkel) ---


def _sync_query_issues(
    status_filter: str | None,
    severity_filter: str | None,
    category_filter: str | None,
    module_filter: str | None,
    search_q: str | None,
) -> IssueListResponse:
    conn = _get_connection()
    try:
        # 1. Globális összesítő kártyák lekérdezése
        sum_row = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                COALESCE(SUM(CASE WHEN status IN ('Nyitott', 'Folyamatban') AND severity IN ('Critical', 'High') THEN 1 ELSE 0 END), 0) AS open_critical_high,
                COALESCE(SUM(CASE WHEN status IN ('Nyitott', 'Folyamatban') AND severity = 'Critical' THEN 1 ELSE 0 END), 0) AS open_critical,
                COALESCE(SUM(CASE WHEN status IN ('Nyitott', 'Folyamatban') AND severity = 'High' THEN 1 ELSE 0 END), 0) AS open_high,
                COALESCE(SUM(CASE WHEN status = 'Nyitott' THEN 1 ELSE 0 END), 0) AS open_total,
                COALESCE(SUM(CASE WHEN status = 'Folyamatban' THEN 1 ELSE 0 END), 0) AS in_progress,
                COALESCE(SUM(CASE WHEN status IN ('Javítva', 'Ellenőrizve') THEN 1 ELSE 0 END), 0) AS resolved_total
            FROM issues;
            """
        ).fetchone()

        summary = IssueSummaryCounts(
            open_critical_high=int(sum_row["open_critical_high"]),
            open_critical=int(sum_row["open_critical"]),
            open_high=int(sum_row["open_high"]),
            open_total=int(sum_row["open_total"]),
            in_progress=int(sum_row["in_progress"]),
            resolved_total=int(sum_row["resolved_total"]),
            total=int(sum_row["total"]),
        )

        # 2. Szűrt lista lekérdezése statikus SQL feltételekkel és '?' paraméterekkel
        where_clauses: list[str] = []
        params: list[Any] = []

        if status_filter:
            where_clauses.append("status = ?")
            params.append(status_filter)
        if severity_filter:
            where_clauses.append("severity = ?")
            params.append(severity_filter)
        if category_filter:
            where_clauses.append("category = ?")
            params.append(category_filter)
        if module_filter:
            where_clauses.append("module = ?")
            params.append(module_filter)
        if search_q and search_q.strip():
            cleaned_q = search_q.strip()
            like_pat = _escape_like_pattern(cleaned_q)
            if cleaned_q.lstrip("#").isdigit():
                where_clauses.append(
                    "(id = ? OR title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' "
                    "OR reproduction_steps LIKE ? ESCAPE '\\' OR remediation_notes LIKE ? ESCAPE '\\')"
                )
                params.extend(
                    [int(cleaned_q.lstrip("#")), like_pat, like_pat, like_pat, like_pat]
                )
            else:
                where_clauses.append(
                    "(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' "
                    "OR reproduction_steps LIKE ? ESCAPE '\\' OR remediation_notes LIKE ? ESCAPE '\\')"
                )
                params.extend([like_pat, like_pat, like_pat, like_pat])

        where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

        query_sql = f"""
            SELECT
                id, title, category, severity, module, status,
                description, reproduction_steps, remediation_notes,
                created_at, resolved_at
            FROM issues
            {where_sql}
            ORDER BY
                CASE status
                    WHEN 'Nyitott' THEN 1
                    WHEN 'Folyamatban' THEN 2
                    WHEN 'Javítva' THEN 3
                    WHEN 'Ellenőrizve' THEN 4
                    ELSE 5
                END ASC,
                CASE severity
                    WHEN 'Critical' THEN 1
                    WHEN 'High' THEN 2
                    WHEN 'Medium' THEN 3
                    WHEN 'Low' THEN 4
                    WHEN 'Info' THEN 5
                    ELSE 6
                END ASC,
                id DESC;
        """

        rows = conn.execute(query_sql, tuple(params)).fetchall()
        items = [_row_to_issue(r) for r in rows]
        return IssueListResponse(items=items, summary=summary)
    finally:
        conn.close()


def _sync_create_issue(body: IssueCreateRequest) -> IssueItem:
    created_ts = _now_iso()
    resolved_ts = created_ts if body.status in RESOLVED_STATUSES else None

    with _db_lock:
        conn = _get_connection()
        try:
            cur = conn.execute(
                """
                INSERT INTO issues (
                    title, category, severity, module, status,
                    description, reproduction_steps, remediation_notes,
                    created_at, resolved_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    body.title,
                    body.category,
                    body.severity,
                    body.module,
                    body.status,
                    body.description,
                    body.reproduction_steps,
                    body.remediation_notes,
                    created_ts,
                    resolved_ts,
                ),
            )
            new_id = int(cur.lastrowid or 0)
            conn.commit()

            row = conn.execute(
                "SELECT * FROM issues WHERE id = ?;", (new_id,)
            ).fetchone()
            return _row_to_issue(row)
        finally:
            conn.close()


def _sync_update_issue(issue_id: int, body: IssueUpdateRequest) -> IssueItem:
    # Fix oszlopnév-fehérlista (dinamikus felhasználói kulcs soha nem kerülhet SQL-be)
    column_whitelist: tuple[str, ...] = (
        "title",
        "category",
        "severity",
        "module",
        "status",
        "description",
        "reproduction_steps",
        "remediation_notes",
    )

    provided_data = body.model_dump(exclude_unset=True)

    with _db_lock:
        conn = _get_connection()
        try:
            existing = conn.execute(
                "SELECT * FROM issues WHERE id = ?;", (issue_id,)
            ).fetchone()
            if existing is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"A(z) #{issue_id} azonosítójú bejegyzés nem található.",
                )

            set_fragments: list[str] = []
            params: list[Any] = []

            for col in column_whitelist:
                if col in provided_data and provided_data[col] is not None:
                    set_fragments.append(f"{col} = ?")
                    params.append(provided_data[col])

            # Automatikus resolved_at kezelés státuszváltáskor
            if "status" in provided_data and provided_data["status"] is not None:
                next_status = provided_data["status"]
                prev_resolved = existing["resolved_at"]
                if next_status in RESOLVED_STATUSES:
                    new_resolved = prev_resolved if prev_resolved else _now_iso()
                else:
                    new_resolved = None
                set_fragments.append("resolved_at = ?")
                params.append(new_resolved)

            if set_fragments:
                params.append(issue_id)
                update_sql = (
                    f"UPDATE issues SET {', '.join(set_fragments)} WHERE id = ?;"
                )
                conn.execute(update_sql, tuple(params))
                conn.commit()

            updated = conn.execute(
                "SELECT * FROM issues WHERE id = ?;", (issue_id,)
            ).fetchone()
            return _row_to_issue(updated)
        finally:
            conn.close()


def _sync_delete_issue(issue_id: int) -> IssueDeleteResponse:
    with _db_lock:
        conn = _get_connection()
        try:
            cur = conn.execute("DELETE FROM issues WHERE id = ?;", (issue_id,))
            conn.commit()
            if cur.rowcount == 0:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"A(z) #{issue_id} azonosítójú bejegyzés nem található.",
                )
            return IssueDeleteResponse(
                id=issue_id,
                message=f"A(z) #{issue_id} bejegyzés véglegesen törölve.",
            )
        finally:
            conn.close()


# --- Markdown riport generálás ---


def _md_escape_table_cell(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace("|", "\\|")
        .replace("\r", " ")
        .replace("\n", " ")
        .strip()
    )


def _wrap_in_safe_fence(code_text: str) -> str:
    """
    Ha a PoC szöveg maga is tartalmaz ``` karaktereket, hosszabb (````) keretet használ,
    hogy a payload ne törhesse szét a Markdown riport struktúráját.
    """
    fence = "```"
    while fence in code_text:
        fence += "`"
    return f"{fence}text\n{code_text}\n{fence}"


def _sync_export_markdown() -> str:
    data = _sync_query_issues(None, None, None, None, None)
    generated_at = _now_iso()

    lines: list[str] = [
        "# PocokPanel — Biztonsági Audit és Hibagyűjtő Riport",
        "",
        f"- **Generálás ideje (UTC):** `{generated_at}`",
        f"- **Összes rögzített bejegyzés:** **{data.summary.total}**",
        f"- **Nyitott / Folyamatban lévő Kritikus és Magas kockázatok:** **{data.summary.open_critical_high}** "
        f"(`Critical`: {data.summary.open_critical}, `High`: {data.summary.open_high})",
        f"- **Státusz megoszlás:** Nyitott: **{data.summary.open_total}** | "
        f"Folyamatban: **{data.summary.in_progress}** | "
        f"Javítva / Ellenőrizve: **{data.summary.resolved_total}**",
        "",
        "---",
        "",
        "## 1. Összesítő Táblázat",
        "",
        "| ID | Súlyosság | Kategória | Modul | Státusz | Cím | Rögzítve | Lezárva |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ]

    if not data.items:
        lines.append("| — | — | — | — | — | *Nincs rögzített bejegyzés* | — | — |")
    else:
        for item in data.items:
            lines.append(
                f"| #{item.id} "
                f"| **{item.severity}** "
                f"| {item.category} "
                f"| {item.module} "
                f"| {item.status} "
                f"| {_md_escape_table_cell(item.title)} "
                f"| `{item.created_at}` "
                f"| `{item.resolved_at or '—'}` |"
            )

    lines.extend(["", "---", "", "## 2. Részletes Dossziék és PoC Dokumentáció", ""])

    if not data.items:
        lines.append("*Az adatbázis jelenleg nem tartalmaz biztonsági vagy hibabejegyzést.*")
    else:
        for item in data.items:
            lines.extend(
                [
                    f"### [#{item.id}] [{item.severity.upper()}] {item.title}",
                    "",
                    f"- **Kategória:** `{item.category}`",
                    f"- **Érintett modul:** `{item.module}`",
                    f"- **Státusz:** `{item.status}`",
                    f"- **Létrehozva:** `{item.created_at}`",
                    f"- **Lezárva (`resolved_at`):** `{item.resolved_at or 'Nincs lezárva'}`",
                    "",
                    "#### Részletes leírás",
                    "",
                    _wrap_in_safe_fence(item.description),
                    "",
                    "#### Reprodukálási lépések és Proof of Concept (PoC)",
                    "",
                    _wrap_in_safe_fence(
                        item.reproduction_steps.strip()
                        if item.reproduction_steps.strip()
                        else "Nincs megadva."
                    ),
                    "",
                    "#### Javítási terv / Patch jegyzet / Újratesztelés",
                    "",
                    _wrap_in_safe_fence(
                        item.remediation_notes.strip()
                        if item.remediation_notes.strip()
                        else "Nincs megadva."
                    ),
                    "",
                    "---",
                    "",
                ]
            )

    return "\n".join(lines)


# --- API Végpontok ---


@router.get("", response_model=IssueListResponse)
async def list_issues(
    status_filter: str | None = Query(default=None, alias="status"),
    severity: str | None = Query(default=None),
    category: str | None = Query(default=None),
    module: str | None = Query(default=None),
    q: str | None = Query(default=None, max_length=200),
) -> IssueListResponse:
    """Hibák és biztonsági észrevételek szűrhető listázása globális összesítővel."""
    if status_filter and status_filter not in VALID_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen státusz szűrőérték.",
        )
    if severity and severity not in VALID_SEVERITIES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen súlyosság szűrőérték.",
        )
    if category and category not in VALID_CATEGORIES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen kategória szűrőérték.",
        )
    if module and module not in VALID_MODULES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Érvénytelen modul szűrőérték.",
        )

    return await asyncio.to_thread(
        _sync_query_issues, status_filter, severity, category, module, q
    )


@router.get("/export")
async def export_issues_markdown() -> Response:
    """Teljes biztonsági audit riport letöltése Markdown (.md) formátumban."""
    md_content = await asyncio.to_thread(_sync_export_markdown)
    date_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    filename = f"pocokpanel_security_audit_{date_tag}.md"

    return Response(
        content=md_content.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.post(
    "",
    response_model=IssueItem,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf_protection)],
)
async def create_issue(body: IssueCreateRequest) -> IssueItem:
    """Új hiba vagy sebezhetőség rögzítése szigorú enum validációval."""
    return await asyncio.to_thread(_sync_create_issue, body)


@router.patch(
    "/{issue_id}",
    response_model=IssueItem,
    dependencies=[Depends(verify_csrf_protection)],
)
async def update_issue(
    body: IssueUpdateRequest,
    issue_id: int = ApiPath(..., ge=1),
) -> IssueItem:
    """Meglévő bejegyzés módosítása, automatikus resolved_at kitöltéssel."""
    return await asyncio.to_thread(_sync_update_issue, issue_id, body)


@router.delete(
    "/{issue_id}",
    response_model=IssueDeleteResponse,
    dependencies=[Depends(verify_csrf_protection)],
)
async def delete_issue(
    issue_id: int = ApiPath(..., ge=1),
) -> IssueDeleteResponse:
    """Bejegyzés végleges törlése azonosító alapján."""
    return await asyncio.to_thread(_sync_delete_issue, issue_id)