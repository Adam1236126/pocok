import os
import re
import time
import hmac
import sqlite3
import smtplib
from email.message import EmailMessage
from datetime import datetime
from typing import Optional
from collections import defaultdict

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, Response, Depends
from fastapi.responses import FileResponse, HTMLResponse, PlainTextResponse
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired

load_dotenv()

ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")
SECRET_KEY = os.getenv("SECRET_KEY", "change-me-in-env")
DB_PATH = os.getenv("DB_PATH", "kivansagok.db")
ADSENSE_PUB_ID = os.getenv("ADSENSE_PUB_ID", "pub-0000000000000000")

SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587") or 587)
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASS = os.getenv("SMTP_PASS", "").strip()
SMTP_FROM = os.getenv("SMTP_FROM", SMTP_USER).strip()

if not ADMIN_PASSWORD:
    raise RuntimeError("ADMIN_PASSWORD nincs beállítva a .env fájlban!")

serializer = URLSafeTimedSerializer(SECRET_KEY)
app = FastAPI(title="Pocok Tech & Média")
templates = Jinja2Templates(directory="templates")

rate_limit_store: dict[str, list[float]] = defaultdict(list)

SEED_ARTICLES = [
    (
        "who-am-i-2014-kiber-thriller-ajanlo",
        "Film",
        "Who Am I (2014) – Az egyik leghitelesebb kiber-thriller",
        "9/10",
        "Egy német thriller, ami végre nem zölden pörgő mátrix-kódokkal, hanem valódi social engineeringgel és remek csavarokkal operál.",
        """A legtöbb hackeres film ott vérzik el, hogy a főszereplő három másodperc alatt feltöri a Pentagont egy látványos, de teljesen értelmetlen 3D-s grafikon segítségével. A 2014-es német Who Am I (Kein System ist sicher) pont azért üdítő kivétel, mert a hangsúlyt a valódi támadási vektorokra – különösen a social engineeringre – helyezi.

A történet középpontjában Benjamin, egy láthatatlan, zárkózott programozó áll, aki csatlakozik a CLAY nevű aktivista hackercsoporthoz. A film zseniálisan vizualizálja a darknetes fórumokat: egy sötét metrókocsiként ábrázolja őket, ahol minden felhasználó maszk mögé bújva kommunikál.

Ami igazán emlékezetessé teszi, az a tempó, a hangulat és a finálé fordulata, amely a Harcosok klubja legjobb pillanatait idézi. Informatikusoknak és kiberbiztonság iránt érdeklődőknek szinte kötelező darab, de laikus nézőknek is végig feszült, érthető élményt ad."""
    ),
    (
        "csernobil-minisorozat-kritika",
        "Sorozat",
        "Csernobil (Chernobyl) – Miért kihagyhatatlan mestermű?",
        "9.5/10",
        "Öt epizódnyi fojtogató feszültség, hibátlan korhűség és megrázó emberi történetek az 1986-os atomkatasztrófáról.",
        """Az HBO ötrészes minisorozata ritka bravúrt hajt végre: úgy tart fenn végig elviselhetetlen feszültséget, hogy minden néző pontosan tudja, mi fog történni. A készítők nem akciófilmet forgattak, hanem egy precíz, nyomasztó drámát a rendszerhibákról, a felelősség hárításáról és a láthatatlan veszélyről.

A hangdizájn – a Geiger–Müller-számláló kattogása – és a fakó, korhű látványvilág elképesztő atmoszférát teremt. Jared Harris, Stellan Skarsgård és Emily Watson játéka végig hiteles, a záró epizód tárgyalótermi magyarázata pedig tankönyvi példája annak, hogyan lehet bonyolult nukleáris fizikát közérthetően és mégis drámaian elmesélni.

Ha egyetlen rövid, de maradandó sorozatot kellene ajánlani hétvégére, a Csernobil magasan a lista élén áll."""
    ),
    (
        "dune-masodik-resz-ajanlo",
        "Film",
        "Dűne: Második rész – Audiovizuális csúcsteljesítmény",
        "9/10",
        "Denis Villeneuve monumentális sci-fi folytatása, amely látványban, hangzásban és világépítésben is magasra teszi a lécet.",
        """Míg az első rész inkább gondos előkészítés és világépítés volt, a Dűne: Második rész teljes gőzzel beindítja a történetet. Paul Atreides a fremenek között próbál túlélni és megtanulni a sivatag törvényeit, miközben a hatalmi játszmák az egész ismert univerzum sorsát eldöntik.

A film legnagyobb ereje a léptékérzet: a homokférgek megidézése, a Giedi Prime fekete-fehér arénajelenete és Hans Zimmer dübörgő zenéje együtt olyan mozis élményt adnak, amihez hasonlót ritkán látni. Egy jó hangrendszerrel vagy fejhallgatóval otthon is brutálisan üt.

Külön dicséretet érdemel, hogy nem egyszerű hőstörténetet mesél el, hanem bátran megmutatja a fanatizmus és a hatalom árnyoldalait is."""
    ),
    (
        "homelab-tailscale-caddy-utmutato",
        "Tech",
        "Saját szerver és biztonságos elérés: Tailscale + Caddy alapokon",
        "Útmutató",
        "Hogyan érheted el a saját otthoni szolgáltatásaidat biztonságosan, portnyitogatás és bonyolult tűzfalszabályok nélkül?",
        """Sokan ott akadnak el az otthoni szerver (homelab) építésénél, hogy az otthoni internet mögött nincs fix IP-cím (vagy CGNAT mögött van a router), és nem is biztonságos közvetlenül az otthoni hálózatra kiengedni az internetes forgalmat.

A legtisztább, modern megoldás a kétlépcsős architektúra:
1. Az otthoni szerver és egy olcsó felhős proxy VM között WireGuard-alapú Tailscale hálózat fut. Így a két gép titkosított alagúton, közvetlenül látja egymást anélkül, hogy az otthoni routeren egyetlen portot is ki kellene nyitni.
2. A publikus oldalon a Caddy webszerver fogadja a kéréseket, automatikusan intézi a Let's Encrypt HTTPS tanúsítványokat, és egyetlen 5 soros Caddyfile blokkal továbbítja a forgalmat a belső szolgáltatások felé.

Ez a felépítés nemcsak stabil és könnyen karbantartható, de az otthoni IP-címedet is teljesen elrejti a külvilág elől."""
    ),
    (
        "gran-turismo-7-es-szimulator-elmeny",
        "Játék",
        "Gran Turismo 7 – Autóskultúra és precíz vezetés egy csomagban",
        "8.5/10",
        "Miért marad évek után is az egyik legjobb választás a GT7, ha valódi vezetési élményre és fejlődésre vágysz?",
        """A Gran Turismo 7 nem csupán egy versenyjáték, hanem egyfajta interaktív autómúzeum is. A több száz részletesen kidolgozott autó, a dinamikus időjárás és a változó tapadási viszonyok miatt minden egyes pálya új kihívást tartogat.

Külön kiemelendő a PS5 DualSense kontroller támogatása: az adaptív ravaszoknál ténylegesen érezni, mikor blokkol a fék vagy mikor veszti el a tapadást a hátsó tengely kigyorsításkor. Az online Sport mód és a rendszeres tartalomfrissítések pedig hosszú távon is adnak célt a játékosoknak.

Azoknak ajánlott, akik szeretik a tizedmásodpercek faragását, az autók hangolását és a tiszta, sportszerű versenyzést."""
    ),
    (
        "otthoni-adatvedelem-veracrypt-vpn",
        "Tech",
        "Alapvető digitális adatvédelem: helyi titkosítás és VPN kill switch",
        "Útmutató",
        "Gyakorlati tippek ahhoz, hogyan védd meg a saját archívumaidat és hálózati forgalmadat felesleges felhőfüggőség nélkül.",
        """A kényelem miatt ma már szinte mindent felhőbe töltünk fel, pedig a személyes fotók, dokumentumok és mentések esetében a helyi, titkosított tárolás sokkal nagyobb kontrollt ad.

A VeraCrypt segítségével percek alatt létrehozható egy AES-256 titkosítású konténerfájl egy külső merevlemezen. Kívülről egyetlen ártalmatlan fájlnak tűnik, csatolás után viszont teljes értékű meghajtóként használható – jelszó nélkül senki nem fér hozzá a tartalmához, még akkor sem, ha a lemez illetéktelen kézbe kerül.

Hálózati oldalon hasonlóan fontos, hogy az érzékeny alkalmazásokat közvetlenül a VPN hálózati interfészhez kössük (interface binding), így a VPN megszakadása esetén egyetlen csomag sem szivárog ki a valódi IP-címről."""
    ),
]


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def init_db():
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS requests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                requester_name TEXT NOT NULL,
                email TEXT,
                category TEXT NOT NULL,
                title TEXT NOT NULL,
                details TEXT,
                status TEXT NOT NULL DEFAULT 'pending',
                fulfill_link TEXT,
                admin_note TEXT,
                created_at TEXT NOT NULL,
                completed_at TEXT
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS changelog (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version TEXT,
                tag TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS articles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                slug TEXT UNIQUE NOT NULL,
                category TEXT NOT NULL,
                title TEXT NOT NULL,
                rating TEXT NOT NULL,
                summary TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS contact_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                subject TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        count = conn.execute("SELECT COUNT(*) FROM articles").fetchone()[0]
        if count == 0:
            now_str = datetime.now().strftime("%Y-%m-%d")
            for slug, cat, title, rating, summary, content in SEED_ARTICLES:
                conn.execute(
                    "INSERT OR IGNORE INTO articles (slug, category, title, rating, summary, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (slug, cat, title, rating, summary, content, now_str),
                )
        conn.commit()


@app.on_event("startup")
def on_startup():
    init_db()


def is_admin(request: Request) -> bool:
    token = request.cookies.get("kivansag_admin")
    if not token:
        return False
    try:
        data = serializer.loads(token, max_age=60 * 60 * 24 * 14)
        return data.get("role") == "admin"
    except (BadSignature, SignatureExpired):
        return False


def require_admin(request: Request):
    if not is_admin(request):
        raise HTTPException(status_code=401, detail="Admin jogosultság szükséges.")


def slugify(text: str) -> str:
    tr = str.maketrans("áéíóöőúüűÁÉÍÓÖŐÚÜŰ", "aeiooouuuAEIOOOUUU")
    s = text.translate(tr).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or f"cikk-{int(time.time())}"


# --- PUBLIKUS OLDALAK ---

@app.get("/", response_class=HTMLResponse)
def page_home(request: Request, db: sqlite3.Connection = Depends(get_db)):
    articles = db.execute("SELECT * FROM articles ORDER BY id DESC LIMIT 3").fetchall()
    news = db.execute("SELECT * FROM changelog ORDER BY id DESC LIMIT 3").fetchall()
    return templates.TemplateResponse(request, "home.html", {
        "request": request, "active": "home",
        "articles": [dict(r) for r in articles],
        "news": [dict(r) for r in news],
    })


@app.get("/ajanlok", response_class=HTMLResponse)
@app.get("/ajanlok/", response_class=HTMLResponse)
def page_ajanlok(request: Request, cat: Optional[str] = None, db: sqlite3.Connection = Depends(get_db)):
    if cat in ("Film", "Sorozat", "Játék", "Tech"):
        rows = db.execute("SELECT * FROM articles WHERE category = ? ORDER BY id DESC", (cat,)).fetchall()
    else:
        rows = db.execute("SELECT * FROM articles ORDER BY id DESC").fetchall()
    return templates.TemplateResponse(request, "ajanlok.html", {
        "request": request, "active": "ajanlok",
        "articles": [dict(r) for r in rows],
        "is_admin": is_admin(request),
    })


@app.get("/ajanlok/{slug}", response_class=HTMLResponse)
def page_article(slug: str, request: Request, db: sqlite3.Connection = Depends(get_db)):
    row = db.execute("SELECT * FROM articles WHERE slug = ?", (slug,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="A cikk nem található.")
    return templates.TemplateResponse(request, "cikk.html", {
        "request": request, "active": "ajanlok",
        "article": dict(row),
        "is_admin": is_admin(request),
    })


@app.get("/rolam", response_class=HTMLResponse)
@app.get("/rolam/", response_class=HTMLResponse)
def page_rolam(request: Request):
    return templates.TemplateResponse(request, "rolam.html", {"request": request, "active": "rolam"})


@app.get("/kapcsolat", response_class=HTMLResponse)
@app.get("/kapcsolat/", response_class=HTMLResponse)
def page_kapcsolat(request: Request, db: sqlite3.Connection = Depends(get_db)):
    admin = is_admin(request)
    msgs = []
    if admin:
        msgs = [dict(r) for r in db.execute("SELECT * FROM contact_messages ORDER BY id DESC LIMIT 30").fetchall()]
    return templates.TemplateResponse(request, "kapcsolat.html", {
        "request": request, "active": "kapcsolat", "is_admin": admin, "messages": msgs
    })


@app.get("/adatvedelem", response_class=HTMLResponse)
@app.get("/adatvedelem/", response_class=HTMLResponse)
def page_adatvedelem(request: Request):
    return templates.TemplateResponse(request, "adatvedelem.html", {"request": request, "active": "adatvedelem"})


@app.get("/ads.txt", response_class=PlainTextResponse)
def serve_ads_txt():
    return f"google.com, {ADSENSE_PUB_ID}, DIRECT, f08c47fec0942fa0\n"


@app.get("/kivansag")
@app.get("/kivansag/")
def serve_kivansag():
    return FileResponse("static/index.html")


@app.get("/hirek")
@app.get("/hirek/")
def serve_hirek():
    return FileResponse("static/hirek.html")


# --- AUTH API ---

class LoginBody(BaseModel):
    password: str


@app.get("/api/auth/status")
def auth_status(request: Request):
    return {"is_admin": is_admin(request)}


@app.post("/api/auth/login")
def login(body: LoginBody, response: Response):
    if not hmac.compare_digest(body.password.encode("utf-8"), ADMIN_PASSWORD.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Hibás jelszó.")
    token = serializer.dumps({"role": "admin"})
    response.set_cookie(
        key="kivansag_admin", value=token, httponly=True, samesite="lax", max_age=60 * 60 * 24 * 14
    )
    return {"ok": True}


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie("kivansag_admin")
    return {"ok": True}


# --- KÍVÁNSÁGLISTA API ---

class CreateRequestBody(BaseModel):
    requester_name: str = Field(..., min_length=1, max_length=60)
    email: Optional[str] = Field(default=None, max_length=120)
    category: str = Field(..., pattern="^(Film|Sorozat|Játék)$")
    title: str = Field(..., min_length=1, max_length=150)
    details: Optional[str] = Field(default="", max_length=250)
    website: Optional[str] = Field(default="")


class CompleteRequestBody(BaseModel):
    fulfill_link: str = Field(..., min_length=5, max_length=500)
    admin_note: Optional[str] = Field(default="", max_length=250)


def send_notification_email(to_email: str, name: str, category: str, title: str, link: str, note: str):
    if not (SMTP_HOST and SMTP_USER and SMTP_PASS and to_email):
        return
    try:
        msg = EmailMessage()
        msg["Subject"] = f"Teljesítve: {title} ({category}) - Pocok Média"
        msg["From"] = SMTP_FROM
        msg["To"] = to_email
        body = f"Szia {name}!\n\nA kérésed teljesítve lett:\n- Kategória: {category}\n- Cím: {title}\n- Link: {link}\n"
        if note:
            body += f"- Megjegyzés: {note}\n"
        body += "\nJó szórakozást!\nPocok Média"
        msg.set_content(body)
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.starttls()
            server.login(SMTP_USER, SMTP_PASS)
            server.send_message(msg)
    except Exception as exc:
        print(f"[EMAIL HIBA] {exc}")


@app.get("/api/requests")
def list_requests(request: Request, db: sqlite3.Connection = Depends(get_db)):
    admin = is_admin(request)
    rows = db.execute(
        "SELECT * FROM requests ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END, id DESC"
    ).fetchall()
    result = []
    for r in rows:
        item = dict(r)
        if not admin:
            item.pop("email", None)
        result.append(item)
    return {"items": result, "is_admin": admin}


@app.post("/api/requests")
def create_request(body: CreateRequestBody, request: Request, db: sqlite3.Connection = Depends(get_db)):
    if body.website:
        return {"ok": True}
    client_ip = request.headers.get("X-Forwarded-For", request.client.host if request.client else "unknown").split(",")[0].strip()
    now_ts = time.time()
    recent = [t for t in rate_limit_store[client_ip] if now_ts - t < 600]
    if len(recent) >= 4:
        raise HTTPException(status_code=429, detail="Túl sok kérés rövid időn belül. Próbáld újra 10 perc múlva.")
    recent.append(now_ts)
    rate_limit_store[client_ip] = recent

    email_clean = (body.email or "").strip()
    if email_clean and not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email_clean):
        raise HTTPException(status_code=400, detail="Érvénytelen email-cím formátum.")

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    db.execute(
        "INSERT INTO requests (requester_name, email, category, title, details, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
        (body.requester_name.strip(), email_clean or None, body.category, body.title.strip(), (body.details or "").strip(), now_str),
    )
    db.commit()
    return {"ok": True}


@app.post("/api/requests/{req_id}/complete", dependencies=[Depends(require_admin)])
def complete_request(req_id: int, body: CompleteRequestBody, db: sqlite3.Connection = Depends(get_db)):
    link = body.fulfill_link.strip()
    if not (link.startswith("http://") or link.startswith("https://")):
        raise HTTPException(status_code=400, detail="A linknek http:// vagy https:// előtaggal kell kezdődnie.")
    row = db.execute("SELECT * FROM requests WHERE id = ?", (req_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="A kérés nem található.")
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    note = (body.admin_note or "").strip()
    db.execute(
        "UPDATE requests SET status = 'completed', fulfill_link = ?, admin_note = ?, completed_at = ? WHERE id = ?",
        (link, note, now_str, req_id),
    )
    db.commit()
    if row["email"]:
        send_notification_email(row["email"], row["requester_name"], row["category"], row["title"], link, note)
    return {"ok": True}


@app.post("/api/requests/{req_id}/reopen", dependencies=[Depends(require_admin)])
def reopen_request(req_id: int, db: sqlite3.Connection = Depends(get_db)):
    db.execute("UPDATE requests SET status = 'pending', fulfill_link = NULL, admin_note = NULL, completed_at = NULL WHERE id = ?", (req_id,))
    db.commit()
    return {"ok": True}


@app.delete("/api/requests/{req_id}", dependencies=[Depends(require_admin)])
def delete_request(req_id: int, db: sqlite3.Connection = Depends(get_db)):
    db.execute("DELETE FROM requests WHERE id = ?", (req_id,))
    db.commit()
    return {"ok": True}


# --- HÍREK API ---

class CreateNewsBody(BaseModel):
    version: Optional[str] = Field(default="", max_length=30)
    tag: str = Field(..., pattern="^(Újdonság|Fejlesztés|Javítás|Karbantartás)$")
    title: str = Field(..., min_length=1, max_length=150)
    content: str = Field(..., min_length=1, max_length=3000)


@app.get("/api/news")
def list_news(request: Request, db: sqlite3.Connection = Depends(get_db)):
    rows = db.execute("SELECT * FROM changelog ORDER BY id DESC").fetchall()
    return {"items": [dict(r) for r in rows], "is_admin": is_admin(request)}


@app.post("/api/news", dependencies=[Depends(require_admin)])
def create_news(body: CreateNewsBody, db: sqlite3.Connection = Depends(get_db)):
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    db.execute(
        "INSERT INTO changelog (version, tag, title, content, created_at) VALUES (?, ?, ?, ?, ?)",
        ((body.version or "").strip(), body.tag, body.title.strip(), body.content.strip(), now_str),
    )
    db.commit()
    return {"ok": True}


@app.delete("/api/news/{news_id}", dependencies=[Depends(require_admin)])
def delete_news(news_id: int, db: sqlite3.Connection = Depends(get_db)):
    db.execute("DELETE FROM changelog WHERE id = ?", (news_id,))
    db.commit()
    return {"ok": True}


# --- AJÁNLÓK & KAPCSOLAT API ---

class CreateArticleBody(BaseModel):
    title: str = Field(..., min_length=3, max_length=160)
    category: str = Field(..., pattern="^(Film|Sorozat|Játék|Tech)$")
    rating: str = Field(default="8/10", max_length=20)
    summary: str = Field(..., min_length=10, max_length=300)
    content: str = Field(..., min_length=20, max_length=15000)


@app.post("/api/articles", dependencies=[Depends(require_admin)])
def create_article(body: CreateArticleBody, db: sqlite3.Connection = Depends(get_db)):
    slug = slugify(body.title)
    if db.execute("SELECT 1 FROM articles WHERE slug = ?", (slug,)).fetchone():
        slug = f"{slug}-{int(time.time())}"
    now_str = datetime.now().strftime("%Y-%m-%d")
    db.execute(
        "INSERT INTO articles (slug, category, title, rating, summary, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (slug, body.category, body.title.strip(), body.rating.strip(), body.summary.strip(), body.content.strip(), now_str),
    )
    db.commit()
    return {"ok": True, "slug": slug}


@app.delete("/api/articles/{article_id}", dependencies=[Depends(require_admin)])
def delete_article(article_id: int, db: sqlite3.Connection = Depends(get_db)):
    db.execute("DELETE FROM articles WHERE id = ?", (article_id,))
    db.commit()
    return {"ok": True}


class ContactBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    email: str = Field(..., min_length=5, max_length=120)
    subject: str = Field(..., min_length=2, max_length=120)
    message: str = Field(..., min_length=5, max_length=2000)
    website: Optional[str] = Field(default="")


@app.post("/api/contact")
def submit_contact(body: ContactBody, request: Request, db: sqlite3.Connection = Depends(get_db)):
    if body.website:
        return {"ok": True}
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", body.email.strip()):
        raise HTTPException(status_code=400, detail="Érvénytelen email-cím.")
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    db.execute(
        "INSERT INTO contact_messages (name, email, subject, message, created_at) VALUES (?, ?, ?, ?, ?)",
        (body.name.strip(), body.email.strip(), body.subject.strip(), body.message.strip(), now_str),
    )
    db.commit()
    return {"ok": True}


@app.get("/robots.txt", response_class=PlainTextResponse)
def robots_txt():
    return (
        "User-agent: *\n"
        "Allow: /\n\n"
        "User-agent: Mediapartners-Google\n"
        "Allow: /\n\n"
        "Sitemap: https://pocok.tech/sitemap.xml\n"
    )

@app.get("/sitemap.xml")
def sitemap_xml():
    static_paths = ["/", "/ajanlok/", "/kivansag/", "/hirek/", "/rolam/", "/kapcsolat/", "/adatvedelem/"]
    urls = [f"  <url><loc>https://pocok.tech{p}</loc></url>" for p in static_paths]
    with sqlite3.connect(DB_PATH) as conn:
        rows = conn.execute("SELECT slug, created_at FROM articles ORDER BY id DESC").fetchall()
        for slug, created_at in rows:
            lastmod = f"<lastmod>{created_at[:10]}</lastmod>" if created_at else ""
            urls.append(f"  <url><loc>https://pocok.tech/ajanlok/{slug}</loc>{lastmod}</url>")
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(urls)
        + "\n</urlset>"
    )
    return Response(content=xml, media_type="application/xml")
