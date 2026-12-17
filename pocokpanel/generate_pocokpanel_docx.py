from datetime import datetime
from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from docx.shared import Cm, Pt, RGBColor

OUTPUT_FILENAME = "PocokPanel_Dokumentacio.docx"

# Színpaletta (VS Code Dark+ ihletésű vállalati dokumentáció színek)
COLOR_PRIMARY = RGBColor(0x00, 0x7A, 0xCC)     # VS Code kék (#007ACC)
COLOR_DARK = RGBColor(0x1E, 0x1E, 0x1E)        # Sötét címszín (#1E1E1E)
COLOR_TEXT = RGBColor(0x2D, 0x37, 0x48)        # Törzsszöveg (#2D3748)
COLOR_MUTED = RGBColor(0x64, 0x74, 0x8B)       # Halvány szürke (#64748B)
COLOR_WHITE = RGBColor(0xFF, 0xFF, 0xFF)       # Fehér
COLOR_CODE_TEXT = RGBColor(0x1E, 0x29, 0x3B)   # Kód szövegszín

HEX_HEADER_BG = "1E1E1E"
HEX_ALT_ROW_BG = "F8FAFC"
HEX_CODE_BG = "F1F5F9"
HEX_CALLOUT_BG = "EFF6FF"
HEX_WARN_BG = "FEF2F2"


def set_cell_shading(cell, hex_color: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    tc_pr.append(shd)


def configure_document_styles(doc: Document) -> None:
    for section in doc.sections:
        section.top_margin = Cm(2.0)
        section.bottom_margin = Cm(2.0)
        section.left_margin = Cm(2.1)
        section.right_margin = Cm(2.1)

        # Élőfej
        header = section.header
        hp = header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hrun = hp.add_run("PocokPanel v1.0 — Architektúra és Funkcionális Dokumentáció")
        hrun.font.name = "Calibri"
        hrun.font.size = Pt(8.5)
        hrun.font.color.rgb = COLOR_MUTED

        # Élőláb
        footer = section.footer
        fp = footer.paragraphs[0]
        fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        frun = fp.add_run(
            f"PocokPanel Szerverkezelő Rendszer • Generálva: {datetime.now().strftime('%Y-%m-%d')}"
        )
        frun.font.name = "Calibri"
        frun.font.size = Pt(8.5)
        frun.font.color.rgb = COLOR_MUTED

    normal_style = doc.styles["Normal"]
    normal_style.font.name = "Calibri"
    normal_style.font.size = Pt(10.5)
    normal_style.font.color.rgb = COLOR_TEXT
    normal_style.paragraph_format.space_after = Pt(5)
    normal_style.paragraph_format.line_spacing = 1.15


def add_h1(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(16)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True

    p_pr = p._p.get_or_add_pPr()
    bdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'  <w:bottom w:val="single" w:sz="12" w:space="4" w:color="007ACC"/>'
        f"</w:pBdr>"
    )
    p_pr.append(bdr)

    run = p.add_run(text)
    run.bold = True
    run.font.name = "Calibri"
    run.font.size = Pt(16)
    run.font.color.rgb = COLOR_DARK


def add_h2(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True

    run = p.add_run(text)
    run.bold = True
    run.font.name = "Calibri"
    run.font.size = Pt(13)
    run.font.color.rgb = COLOR_PRIMARY


def add_h3(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(8)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True

    run = p.add_run(text)
    run.bold = True
    run.font.name = "Calibri"
    run.font.size = Pt(11)
    run.font.color.rgb = COLOR_DARK


def add_body(doc: Document, text: str, bold_prefix: str = "") -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(5)
    if bold_prefix:
        rb = p.add_run(bold_prefix)
        rb.bold = True
        rb.font.color.rgb = COLOR_DARK
    r = p.add_run(text)
    r.font.color.rgb = COLOR_TEXT


def add_bullet(doc: Document, bold_prefix: str, text: str) -> None:
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.space_after = Pt(3)
    if bold_prefix:
        rb = p.add_run(bold_prefix)
        rb.bold = True
        rb.font.color.rgb = COLOR_DARK
    r = p.add_run(text)
    r.font.color.rgb = COLOR_TEXT


def add_code_block(doc: Document, code_text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.left_indent = Cm(0.3)
    p.paragraph_format.right_indent = Cm(0.3)
    p.paragraph_format.line_spacing = 1.08

    p_pr = p._p.get_or_add_pPr()
    bdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'  <w:left w:val="single" w:sz="18" w:space="8" w:color="007ACC"/>'
        f'  <w:top w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/>'
        f'  <w:right w:val="single" w:sz="4" w:space="8" w:color="CBD5E1"/>'
        f'  <w:bottom w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/>'
        f"</w:pBdr>"
    )
    shd = parse_xml(
        f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{HEX_CODE_BG}"/>'
    )
    p_pr.append(bdr)
    p_pr.append(shd)

    run = p.add_run(code_text.strip("\n"))
    run.font.name = "Consolas"
    run.font.size = Pt(9)
    run.font.color.rgb = COLOR_CODE_TEXT


def add_callout(doc: Document, title: str, text: str, is_warning: bool = False) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.left_indent = Cm(0.3)
    p.paragraph_format.right_indent = Cm(0.3)

    border_hex = "DC2626" if is_warning else "007ACC"
    bg_hex = HEX_WARN_BG if is_warning else HEX_CALLOUT_BG

    p_pr = p._p.get_or_add_pPr()
    bdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'  <w:left w:val="single" w:sz="24" w:space="8" w:color="{border_hex}"/>'
        f"</w:pBdr>"
    )
    shd = parse_xml(
        f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{bg_hex}"/>'
    )
    p_pr.append(bdr)
    p_pr.append(shd)

    rt = p.add_run(f"{title}: ")
    rt.bold = True
    rt.font.color.rgb = RGBColor(0x99, 0x1B, 0x1B) if is_warning else COLOR_PRIMARY

    rb = p.add_run(text)
    rb.font.color.rgb = COLOR_TEXT


def add_styled_table(
    doc: Document, headers: list[str], rows: list[list[str]], mono_cols: set[int] | None = None
) -> None:
    mono_cols = mono_cols or set()
    table = doc.add_table(rows=1 + len(rows), cols=len(headers))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER

    # Fejléc sor
    hdr_cells = table.rows[0].cells
    for idx, h_text in enumerate(headers):
        cell = hdr_cells[idx]
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(cell, HEX_HEADER_BG)
        cp = cell.paragraphs[0]
        cp.paragraph_format.space_before = Pt(4)
        cp.paragraph_format.space_after = Pt(4)
        run = cp.add_run(h_text)
        run.bold = True
        run.font.name = "Calibri"
        run.font.size = Pt(9.5)
        run.font.color.rgb = COLOR_WHITE

    # Adatsorok
    for r_idx, row_data in enumerate(rows):
        row_cells = table.rows[r_idx + 1].cells
        is_alt = r_idx % 2 == 1
        for c_idx, val in enumerate(row_data):
            cell = row_cells[c_idx]
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            if is_alt:
                set_cell_shading(cell, HEX_ALT_ROW_BG)
            cp = cell.paragraphs[0]
            cp.paragraph_format.space_before = Pt(3)
            cp.paragraph_format.space_after = Pt(3)
            run = cp.add_run(val)
            if c_idx in mono_cols:
                run.font.name = "Consolas"
                run.font.size = Pt(8.5)
                run.font.color.rgb = COLOR_CODE_TEXT
            else:
                run.font.name = "Calibri"
                run.font.size = Pt(9.5)
                run.font.color.rgb = COLOR_TEXT

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(4)


def build_documentation() -> Path:
    doc = Document()
    configure_document_styles(doc)

    # =========================================================================
    # CÍMLAP / FEJLÉC BLOKK
    # =========================================================================
    title_p = doc.add_paragraph()
    title_p.paragraph_format.space_before = Pt(24)
    title_p.paragraph_format.space_after = Pt(4)
    trun = title_p.add_run("POCOKPANEL")
    trun.bold = True
    trun.font.name = "Calibri"
    trun.font.size = Pt(28)
    trun.font.color.rgb = COLOR_PRIMARY

    sub_p = doc.add_paragraph()
    sub_p.paragraph_format.space_after = Pt(14)
    srun = sub_p.add_run(
        "Moduláris, Önállóan Futtatható Webes Szerverkezelő Alkalmazás\n"
        "Teljes Rendszerarchitektúra, Funkcionális, API és Üzemeltetési Dokumentáció"
    )
    srun.bold = True
    srun.font.size = Pt(13.5)
    srun.font.color.rgb = COLOR_DARK

    add_styled_table(
        doc,
        headers=["Tulajdonság", "Részletek"],
        rows=[
            ["Alkalmazás neve / Verzió", "PocokPanel v1.0 (1–5. fejlesztési fázis teljes kiépítése)"],
            ["Backend technológia", "Python 3.10+, FastAPI, Uvicorn (ASGI), Paramiko (SSH2/SFTP), Pydantic v2"],
            ["AI integráció", "Google Gemini API (hivatalos google-genai SDK, gemini-2.5-flash modell)"],
            ["Frontend technológia", "Build-lépés mentes HTML5 + Tailwind CSS CDN + Vanilla ES Modulok"],
            ["Beágyazott komponensek", "xterm.js v5.3 (FitAddon, WebLinksAddon), Monaco Editor v0.45 (vs-dark)"],
            ["Felhasználói felület téma", "VS Code Dark+ (#1e1e1e munkaterület, #252526 oldalsáv, #007acc akcentus)"],
            ["Támogatott célszerverek", "Agentless (ügynökmentes) Linux szerverek OpenSSH-val (pl. recskszerver, pocok-proxy-vm)"],
            ["Hitelesítés", "PANEL_PASSWORD alapú HMAC-SHA256 aláírt HTTP-only munkamenet-süti + IP Rate Limiter"],
        ],
        mono_cols={0},
    )

    # =========================================================================
    # 1. RENDSZERÁTTEKINTÉS ÉS TERVEZÉSI ALAPELVEK
    # =========================================================================
    add_h1(doc, "1. Rendszeráttekintés és Tervezési Alapelvek")
    add_body(
        doc,
        "A PocokPanel egy modern, pehelysúlyú, központosított webes szerverüzemeltető és DevOps vezérlőpult. "
        "Célja, hogy egyetlen böngészőablakból, VS Code Dark+ fejlesztői élménnyel tegye lehetővé több Linux "
        "szerver (fizikai gépek, VPS-ek, proxy VM-ek, konténerhosztok) párhuzamos felügyeletét anélkül, hogy "
        "a célszerverekre külön háttérügynököt (agentet) kellene telepíteni.",
    )

    add_h2(doc, "1.1. Fő architekturális pillérek")
    add_bullet(
        doc,
        "Ügynökmentes (Agentless) működés: ",
        "A PocokPanel minden műveletet (interaktív terminál, SFTP fájlszerkesztés, élő hardvermonitorozás, "
        "Docker menedzsment, tűzfal és sávszélesség-szabályozás) szabványos, titkosított SSH2 csatornákon "
        "keresztül végez a központi kapcsolatkezelőn át.",
    )
    add_bullet(
        doc,
        "Build-lépés nélküli (No-Build) Frontend: ",
        "Nincs szükség Node.js-re, Webpackre vagy Vite fordítási lépésre. A frontend tiszta ES6 modulokból "
        "(static/js/<modul>.js) és CDN-ről betöltött iparági könyvtárakból (Tailwind CSS, xterm.js, Monaco Editor) áll.",
    )
    add_bullet(
        doc,
        "Szigorú modularitás: ",
        "Minden funkció önálló FastAPI routerben (routers/<modul>.py) és különálló frontend JS modulban "
        "(static/js/<modul>.js) helyezkedik el, amelyeket eseményvezérelt (CustomEvent) architektúra köt össze.",
    )
    add_bullet(
        doc,
        "Aszinkron, nem-blokkoló végrehajtás: ",
        "A blokkoló Paramiko SSH és SFTP hívásokat a backend az asyncio.to_thread() szálkészletében futtatja, "
        "így egy nagy fájlfeltöltés vagy lassabb tűzfalművelet sem akasztja meg az élő WebSocket terminálokat.",
    )

    # =========================================================================
    # 2. KÖNYVTÁRSZERKEZET ÉS FÁJLOK SZEREPE
    # =========================================================================
    add_h1(doc, "2. Projekt Könyvtárszerkezete")
    add_code_block(
        doc,
        """pocokpanel/
├── .env                    # Éles környezeti változók (PANEL_PASSWORD, SECRET_KEY, GEMINI_API_KEY)
├── .env.example            # Környezeti változók sablonfájlja
├── requirements.txt        # Python csomagfüggőségek listája
├── servers.json            # Szerverprofilok definíciója (név, host, port, user, private_key_path)
├── main.py                 # FastAPI belépési pont, életciklus, auth API, szerverlista API, routerek
├── core/
│   ├── auth.py             # HMAC-SHA256 munkamenet-tokenek, HTTP-only cookie ellenőrzés, Rate Limiter
│   └── ssh_manager.py      # Szálbiztos SSH/SFTP kapcsolat-pool, PTY/SFTP/exec_command multiplexelés
├── routers/
│   ├── ssh_ws.py           # 1. fázis: Interaktív SSH PTY WebSocket végpont (/ws/ssh/{server_id})
│   ├── sftp.py             # 2. fázis: SFTP fájlkezelő és szövegszerkesztő REST API (/api/sftp/...)
│   ├── stats.py            # 3/A fázis: Élő rendszermonitorozó API memóriabeli deltával (/api/stats/...)
│   ├── docker_ctrl.py      # 3/B fázis: Docker konténervezérlő és log API (/api/docker/...)
│   ├── network.py          # 4. fázis: Hálózat (ip), UFW tűzfal és tc sávszélesség API (/api/network/...)
│   └── ai.py               # 5. fázis: Google Gemini DevOps AI Asszisztens API (/api/ai/...)
└── static/
    ├── index.html          # VS Code Dark+ keretalkalmazás (Shell, Login, Szerverválasztó, Fülsor)
    └── js/
        ├── terminal.js     # Többfüles xterm.js SSH terminál kliensmodul
        ├── editor.js       # Kétpaneles SFTP böngésző + többfüles Monaco Editor modul
        ├── stats.js        # 3 mp-es aktív-fül vezérelt élő rendszermonitor + SVG sparkline modul
        ├── docker.js       # Docker konténertáblázat + ANSI-színezett sötét Logok Modal modul
        ├── network.js      # Interfész táblázat, UFW szabálykezelő és tc sávszélesség-korlátozó modul
        └── ai.js           # Jobb oldali kihúzható Gemini AI panel + kontextuscsatolók + terminál paste""",
    )

    # =========================================================================
    # 3. BIZTONSÁGI MODELL (SECURITY BY DESIGN)
    # =========================================================================
    add_h1(doc, "3. Biztonsági Modell és Védelmi Mechanizmusok")

    add_h2(doc, "3.1. Hitelesítés és Munkamenet-védelem")
    add_bullet(
        doc,
        "HTTP-only Cookie alapú munkamenet: ",
        "Sikeres bejelentkezéskor a szerver egy 'issued_at.nonce.hmac_sha256' formátumú aláírt tokent állít ki "
        "a pocok_session sütiben (HttpOnly=True, SameSite=Lax, konfigurálható Secure flag és SESSION_TTL). "
        "JavaScriptből (document.cookie) a munkamenet-token nem olvasható ki, így XSS esetén sem lopható el.",
    )
    add_bullet(
        doc,
        "Konstans idejű jelszó- és aláírás-ellenőrzés: ",
        "A PANEL_PASSWORD és a HMAC aláírások összehasonlítása kizárólag a hmac.compare_digest() függvénnyel "
        "történik az időzítéses támadások (timing attacks) megelőzésére.",
    )
    add_bullet(
        doc,
        "Brute-force elleni védelem (LoginRateLimiter): ",
        "A core/auth.py IP-címenként figyeli a sikertelen belépési kísérleteket: 60 másodpercen belül 5 hibás "
        "próbálkozás után HTTP 429 (Too Many Requests) válasszal blokkolja a támadót.",
    )
    add_bullet(
        doc,
        "Minden végpont és WebSocket védelme: ",
        "Az összes funkcionális APIRouter router-szintű Depends(require_auth) védelmet használ, a WebSocket "
        "végpont pedig a kapcsolat felépítésekor ellenőrzi a sütit (hiba esetén 4401 kóddal bontja a csatornát).",
    )

    add_h2(doc, "3.2. Privát Kulcsok és Érzékeny Adatok Izolációja")
    add_callout(
        doc,
        "Alapszabály",
        "Privát SSH kulcsok, azok szerveroldali fájlrendszerbeli elérési útjai (private_key_path), "
        "a PANEL_PASSWORD és a GEMINI_API_KEY soha, semmilyen API válaszon vagy hibaüzeneten keresztül "
        "nem kerülhetnek ki a frontendre.",
    )
    add_bullet(
        doc,
        "Kettéválasztott Pydantic modellek: ",
        "A belső ServerProfile tartalmazza a private_key_path mezőt, de a /api/servers végpont szigorúan a "
        "ServerPublicProfile (id, name, host, port, user, connected) modellt szerializálja.",
    )
    add_bullet(
        doc,
        "Szanitizált hibaüzenetek: ",
        "Az SSHManager minden Paramiko és OS kivételt elfog, a teljes hibát szerveroldalon naplózza, a kliensnek "
        "pedig csak biztonságos magyar nyelvű hibaüzenetet (SSHManagerError.safe_message) továbbít.",
    )
    add_bullet(
        doc,
        "Izolált statikus fájlkiszolgálás: ",
        "A FastAPI kizárólag a /static almappát publikálja, a projekt gyökérkönyvtárát soha, így a .env és a "
        "servers.json közvetlen HTTP kéréssel elérhetetlen.",
    )

    add_h2(doc, "3.3. Parancs-injekció, Szimbolikus Link és Kizárás Elleni Védelem")
    add_bullet(
        doc,
        "Szigorú Regex és CLI flag védelem: ",
        "A Docker konténerazonosítókat és a hálózati interfészneveket minden SSH futtatás előtt a "
        "^[a-zA-Z0-9_.-]+$ kifejezéssel (re.fullmatch) ellenőrzi a rendszer, tiltja a '-' vagy '.' kezdőkaraktert, "
        "és '--' opciólezárót használ a parancsokban.",
    )
    add_bullet(
        doc,
        "Kritikus portok tűzfal-védelme (22 és 41641): ",
        "Az UFW szabálytörlés előtt a backend valós időben lekérdezi a sorszámhoz tartozó szabályt, és HTTP 403 "
        "hibával megtagadja a törlést, ha a szabály a 22-es (SSH / OpenSSH) vagy a 41641-es (Tailscale) portot védi "
        "(akár önálló portként, akár porttartomány vagy vesszős lista részeként).",
    )
    add_bullet(
        doc,
        "SFTP szimbolikus link védelem: ",
        "Rekurzív mappatörléskor a backend sftp.lstat()-ot használ, így a szimbolikus linkeket soha nem követi "
        "a célkönyvtárba (csak magát a linket törli), a '/' gyökérkönyvtár törlését pedig tiltja.",
    )
    add_bullet(
        doc,
        "Enter nélküli AI parancs-beillesztés: ",
        "Az AI által javasolt bash parancsok terminálba küldésekor a frontend eltávolítja a végrehajtó '\\r' "
        "karaktereket, így egyetlen AI által generált parancs sem futhat le emberi jóváhagyás (Enter leütése) nélkül.",
    )

    # =========================================================================
    # 4. KÖZPONTI MAGMODULOK (CORE)
    # =========================================================================
    add_h1(doc, "4. Központi Magmodulok (core/)")

    add_h2(doc, "4.1. Központi SSH/SFTP Kapcsolatkezelő (core/ssh_manager.py)")
    add_body(
        doc,
        "Az SSHManager osztály egy szálbiztos singleton példányon keresztül kezeli a servers.json fájlban "
        "definiált összes szerverprofilt. Nem nyit minden API kéréshez új TCP/SSH kézfogást, hanem szerverenként "
        "életben tartja (25 másodperces SSH transport keepalive csomagokkal) a felépített Paramiko SSHClient "
        "kapcsolatot, és azon multiplexeli a különböző csatornákat:",
    )
    add_bullet(doc, "open_pty_channel(): ", "Interaktív xterm-256color PTY héjat nyit a WebSocket termináloknak.")
    add_bullet(doc, "open_sftp(): ", "SFTP alrendszer-csatornát nyit a fájlböngészőnek és a Monaco szerkesztőnek.")
    add_bullet(doc, "exec_command(): ", "Gyors, nem-interaktív parancsvégrehajtás a Rendszer, Docker és Hálózat moduloknak.")
    add_bullet(
        doc,
        "Automatikus öngyógyítás és konkurencia: ",
        "Szerverenként külön threading.Lock zárolást alkalmaz (így egy lassabban válaszoló szerver nem blokkolja "
        "a többit), megszakadt NAT/tűzfal kapcsolat esetén pedig automatikusan újraépíti az SSH transportot.",
    )

    # =========================================================================
    # 5. FUNKCIONÁLIS MODULOK RÉSZLETES LEÍRÁSA
    # =========================================================================
    add_h1(doc, "5. Funkcionális Modulok Részletes Dokumentációja")

    # 5.1 Terminál
    add_h2(doc, "5.1. Interaktív SSH Terminál Modul (routers/ssh_ws.py + static/js/terminal.js)")
    add_body(
        doc,
        "Teljes értékű, többfüles webes SSH terminál VS Code Dark+ ANSI színsémával. A böngésző és a FastAPI "
        "között strukturált JSON WebSocket protokoll közlekedik.",
    )
    add_bullet(
        doc,
        "Több párhuzamos munkamenet: ",
        "Ugyanahhoz vagy különböző szerverekhez (pl. recskszerver #1, pocok-proxy-vm #1, recskszerver #2) "
        "egyszerre több fül is nyitható. Szerver- vagy modulváltáskor a háttérben futó programok (pl. htop, mc) "
        "kapcsolata élő marad.",
    )
    add_bullet(
        doc,
        "Inkrementális UTF-8 dekódolás: ",
        "A backend codecs.getincrementaldecoder('utf-8') dekódert használ, így a TCP csomaghatáron kettévágott "
        "magyar ékezetes karakterek és keretrajzoló szimbólumok soha nem sérülnek.",
    )
    add_bullet(
        doc,
        "Valós idejű PTY átméretezés és RTT mérés: ",
        "A frontend ResizeObserver + FitAddon segítségével figyeli az ablak, az oldalsáv és az AI panel méretváltozását, "
        "és azonnal meghívja a távoli channel.resize_pty() metódust. 15 másodpercenként ping/pong üzenettel méri "
        "a késleltetést (RTT ms), amelyet az alsó VS Code állapotsávon jelenít meg.",
    )

    # 5.2 Szerkesztő & SFTP
    add_h2(doc, "5.2. Szerkesztő & SFTP Modul (routers/sftp.py + static/js/editor.js)")
    add_body(
        doc,
        "Kétpaneles, húzható elválasztósávval méretezhető távoli fájlkezelő és kódszerkesztő munkaterület.",
    )
    add_bullet(
        doc,
        "SFTP fájlböngésző (bal panel): ",
        "Alapértelmezetten a felhasználó home könyvtárából indul. Tartalmaz szerkeszthető útvonal-sávot, "
        "szülőmappába (..) és Home mappába ugrást, fájlok és mappák metaadatait (méret, szimbolikus és oktális "
        "jogosultság, törött symlink jelzés), továbbá Új fájl, Új mappa, Átnevezés és Törlés műveleteket.",
    )
    add_bullet(
        doc,
        "Streamelt feltöltés és memóriakímélő letöltés: ",
        "Támogatja a többfájlos gombos és Drag & Drop feltöltést (sftp.putfo streameléssel). A letöltés "
        "64 KB-os darabokban, Paramiko prefetch gyorsítással és RFC 5987 UTF-8 fájlnév-kódolással zajlik "
        "egy rejtett iframe-en keresztül (így jogosultsági hiba esetén sem navigál el az SPA oldalról).",
    )
    add_bullet(
        doc,
        "2 MB-os és bináris fájlvédelem: ",
        "Szöveges megnyitáskor a backend elutasítja a 2 MB-nál nagyobb fájlokat (HTTP 413), valamint null-bájt "
        "és vezérlőkarakter-elemzéssel + szigorú UTF-8 dekódolással kiszűri a bináris állományokat (HTTP 415).",
    )
    add_bullet(
        doc,
        "Monaco Editor integráció (jobb panel): ",
        "CDN-ről, Web Worker Blob-proxyval töltődik be (vs-dark téma). Támogatja a többfüles megnyitást "
        "(szerverenkénti elnevezéssel, kurzorpozíció és Undo/Redo történet megőrzésével), a nem mentett módosítások "
        "jelzését (sárga ● pötty és bezárási megerősítő ablak), a Ctrl+S / Cmd+S mentést (meglévő jogosultságok "
        "megőrzésével), valamint 15 nyelv automatikus felismerését fájlnév, kiterjesztés és '#!' shebang alapján.",
    )

    # 5.3 Rendszer
    add_h2(doc, "5.3. Élő Rendszermonitor Modul (routers/stats.py + static/js/stats.js)")
    add_body(
        doc,
        "Valós idejű hardver- és operációsrendszer-diagnosztikai felület színkódolt folyamatjelző sávokkal és "
        "vektoros SVG mini-grafikonokkal (sparklines).",
    )
    add_bullet(
        doc,
        "Egyetlen kombinált SSH lekérdezés: ",
        "A backend egyetlen LC_ALL=C környezetű shell hívásban olvassa ki az uname, /proc/stat, free -b "
        "(Alpine/BusyBox esetén /proc/meminfo fallback), /proc/uptime, /proc/loadavg, /proc/net/dev és "
        "df -P -B1 (tmpfs, devtmpfs, squashfs, overlay kizárásával) adatokat.",
    )
    add_bullet(
        doc,
        "Szerveroldali memóriabeli delta-számítás: ",
        "A backend server_id szerint tárolja az előző minta CPU jiffies és hálózati RX/TX bájtszámlálóit. "
        "Ebből pontos össz- és magonkénti CPU %-ot, valamint pillanatnyi le- és feltöltési sebességet (KB/s vagy MB/s) "
        "számol, kiszűrve a loopback (lo) és a Docker virtuális (veth, docker0, br-*) interfészek duplikációját.",
    )
    add_bullet(
        doc,
        "Erőforrás-takarékos frontend lekérdezés: ",
        "A 3 másodperces időzítő kizárólag akkor fut, amikor a 'Rendszer' fül aktív. Fülváltáskor azonnal leáll, "
        "szerverváltáskor pedig azonnal frissít (első bázismintánál 650 ms-os automatikus bemelegítő mintával).",
    )

    # 5.4 Docker
    add_h2(doc, "5.4. Docker Konténervezérlő Modul (routers/docker_ctrl.py + static/js/docker.js)")
    add_bullet(
        doc,
        "Konténerlista és intelligens jogosultságkezelés: ",
        "Feldolgozza a docker ps -a --format '{{json .}}' kimenetét (ID, név, image, állapot, státusz, összevont "
        "IPv4/IPv6 portok). Ha a felhasználónak nincs közvetlen joga a /var/run/docker.sock írására, automatikusan "
        "megpróbálja jelszómentes sudo -n docker hívással; ha a Docker nincs telepítve vagy nem fut, hiba helyett "
        "tiszta információs kártyát jelenít meg.",
    )
    add_bullet(
        doc,
        "Konténervezérlés és szűrés: ",
        "Soronkénti Start, Stop és Restart gombok (35 mp-es SIGTERM türelmi idővel), azonnali név/image/port "
        "keresőmezővel és állapotszűrővel (Mind / Csak futó / Csak leállított).",
    )
    add_bullet(
        doc,
        "Sötét Logok Modal: ",
        "Megjeleníti a kiválasztott konténer utolsó 100 sornyi egyesített (stdout + stderr) naplóját, XSS-biztos "
        "ANSI színkód-konverzióval, automatikus alulra görgetéssel, Frissítés és Vágólapra másolás gombbal.",
    )

    # 5.5 Hálózat
    add_h2(doc, "5.5. Hálózat, UFW Tűzfal és Sávszélesség Modul (routers/network.py + static/js/network.js)")
    add_body(
        doc,
        "Három áttekinthető blokkra osztott hálózatfelügyeleti és forgalomszabályozó modul, Debian/Ubuntu "
        "/usr/sbin PATH-kompatibilitással.",
    )
    add_bullet(
        doc,
        "1. Interfészek és IP-címek: ",
        "Az ip -br a és tc qdisc show alapján táblázatban mutatja az összes interfészt, állapotukat (UP, UNKNOWN, DOWN), "
        "IPv4/IPv6 címeiket és az adott interfészen érvényben lévő sávszélesség-korlátot.",
    )
    add_bullet(
        doc,
        "2. UFW Tűzfal kezelő: ",
        "Listázza a sorszámozott szabályokat (sudo -n ufw status numbered), lehetővé teszi új portok (1–65535, TCP/UDP) "
        "engedélyezését és a meglévők törlését, miközben a 22-es (SSH) és 41641-es (Tailscale) szabályokat lakattal védi.",
    )
    add_bullet(
        doc,
        "3. Sávszélesség-korlátozás (tc tbf): ",
        "Kimenő forgalomkorlátozás (tc qdisc replace dev <iface> root tbf rate <mbit>mbit burst 32kbit latency 400ms) "
        "interfészválasztóval, 10M/50M/100M/500M gyorsgombokkal, interfészenkénti feloldással és egy kiemelt piros "
        "'Összes korlátozás törlése' gombbal.",
    )

    # 5.6 AI
    add_h2(doc, "5.6. Beépített Gemini AI Asszisztens (routers/ai.py + static/js/ai.js)")
    add_bullet(
        doc,
        "Oldalsó kihúzható (dockable) panel: ",
        "A felső 'AI' gombra kattintva jobb oldalról nyílik meg és bal szélén szabadon átméretezhető, így a "
        "Terminál vagy a Kódszerkesztő mellette teljes értékűen nyitva marad.",
    )
    add_bullet(
        doc,
        "Egykattintásos kontextus-csatolók (15 000 karakteres backend vágással): ",
        "(1) Aktív fájl csatolása a Monaco Editorból; (2) Terminál kimenet csatolása (az aktív xterm.js puffer "
        "utolsó ~50 sora); (3) Docker log csatolása (a nyitott vagy legutóbb megtekintett konténernapló).",
    )
    add_bullet(
        doc,
        "Biztonságos 'Beillesztés a terminálba': ",
        "A Gemini válaszában szereplő ```bash kódblokkok fejlécében található gomb átküldi a parancsot az aktív "
        "xterm.js munkamenetbe (szükség esetén átváltva a Terminál fülre), de biztonsági okból nem küld utána Entert.",
    )

    # =========================================================================
    # 6. TELJES API REFERENCIA
    # =========================================================================
    add_h1(doc, "6. Backend REST és WebSocket API Referencia")
    add_styled_table(
        doc,
        headers=["Metódus", "Útvonal", "Modul", "Funkció leírása"],
        rows=[
            ["GET", "/", "main.py", "A static/index.html SPA keretalkalmazás kiszolgálása."],
            ["GET", "/api/auth/status", "main.py", "Hitelesítési állapot és PANEL_PASSWORD konfiguráltság ellenőrzése."],
            ["POST", "/api/auth/login", "main.py", "Belépés jelszóval, HTTP-only pocok_session süti kiállítása."],
            ["POST", "/api/auth/logout", "main.py", "Kijelentkezés, munkamenet-süti törlése."],
            ["GET", "/api/servers", "main.py", "Publikus szerverprofilok listázása (privát kulcsok nélkül)."],
            ["POST", "/api/servers/reload", "main.py", "A servers.json újratöltése lemezről futásidőben."],
            ["POST", "/api/servers/{id}/disconnect", "main.py", "Adott szerver gyorsítótárazott SSH kapcsolatának bontása."],
            ["WS", "/ws/ssh/{server_id}", "ssh_ws.py", "Full-duplex interaktív SSH PTY terminál (input/output/resize/ping)."],
            ["GET", "/api/sftp/{id}/list", "sftp.py", "Távoli könyvtár listázása (alapértelmezetten a user home mappája)."],
            ["GET", "/api/sftp/{id}/file", "sftp.py", "UTF-8 szöveges fájl beolvasása (max. 2 MB, bináris szűréssel)."],
            ["PUT", "/api/sftp/{id}/file", "sftp.py", "Szöveges fájl mentése vagy új üres fájl létrehozása SFTP-n."],
            ["POST", "/api/sftp/{id}/upload", "sftp.py", "Egy vagy több fájl streamelt feltöltése a célkönyvtárba."],
            ["GET", "/api/sftp/{id}/download", "sftp.py", "Távoli fájl streamelt letöltése (RFC 5987 UTF-8 fejléccel)."],
            ["POST", "/api/sftp/{id}/rename", "sftp.py", "Fájl vagy mappa átnevezése felülírás elleni védelemmel (409)."],
            ["DELETE", "/api/sftp/{id}/item", "sftp.py", "Fájl, symlink vagy mappa biztonságos (lstat alapú) törlése."],
            ["POST", "/api/sftp/{id}/mkdir", "sftp.py", "Új távoli mappa létrehozása."],
            ["GET", "/api/stats/{server_id}", "stats.py", "CPU %, magok, RAM, Swap, Uptime, Load, Hálózat sebesség, Partíciók."],
            ["GET", "/api/docker/containers", "docker_ctrl.py", "Docker konténerek listázása és démon állapot-ellenőrzés."],
            ["POST", "/api/docker/{action}", "docker_ctrl.py", "Konténer vezérlése: start, stop vagy restart (regex validációval)."],
            ["GET", "/api/docker/logs", "docker_ctrl.py", "Konténer utolsó N (alapért. 100) soros naplójának lekérése."],
            ["GET", "/api/network/overview", "network.py", "Interfészek (ip -br a), tc szabályok és UFW állapot lekérése."],
            ["POST", "/api/network/ufw/allow", "network.py", "Új TCP/UDP port engedélyezése UFW-ben."],
            ["DELETE", "/api/network/ufw/rule", "network.py", "UFW szabály törlése sorszám alapján (22 és 41641 védelemmel)."],
            ["POST", "/api/network/tc/limit", "network.py", "Kimenő sávszélesség-korlát (Mbit/s) beállítása tc tbf-fel."],
            ["POST", "/api/network/tc/clear", "network.py", "Adott vagy összes interfész tc korlátozásának feloldása."],
            ["GET", "/api/ai/status", "ai.py", "AI modul konfiguráltságának és aktív modellnevének lekérdezése."],
            ["POST", "/api/ai/chat", "ai.py", "Kontextusérzékeny DevOps chat üzenetküldés a Gemini modellnek."],
        ],
        mono_cols={0, 1, 2},
    )

    # =========================================================================
    # 7. FRONTEND ESEMÉNYBUSZ ARCHITEKTÚRA
    # =========================================================================
    add_h1(doc, "7. Frontend Eseményvezérelt Architektúra (CustomEvent Busz)")
    add_body(
        doc,
        "A static/index.html keretalkalmazás és a hat darab ES modul közvetlen egymásra hivatkozás helyett "
        "a window objektumon kiváltott szabványos CustomEvent eseményekkel kommunikál:",
    )
    add_styled_table(
        doc,
        headers=["Esemény neve", "Kiváltó", "Hallgató modulok és reakció"],
        rows=[
            ["pocok:server-selected", "index.html", "Minden modul: aktív szerver váltása / terminál fókuszálása vagy nyitása."],
            ["pocok:module-activated", "index.html", "Modulok: nézet frissítése, stats.js 3 mp-es polling indítása/leállítása."],
            ["pocok:layout-resized", "index.html, ai.js", "terminal.js (FitAddon) és editor.js (monaco.layout): azonnali átméretezés."],
            ["pocok:toggle-ai", "index.html", "ai.js: a jobb oldali AI asszisztens oldalsáv ki-/becsukása."],
            ["pocok:status-update", "terminal.js", "index.html: alsó állapotsáv (RTT ms, cols×rows) és oldalsáv zöld pont frissítése."],
            ["pocok:unauthorized", "Bármely modul", "index.html: lejárt süti (401 / WS 4401) esetén belépési ablak megjelenítése."],
            ["pocok:logged-out", "index.html", "Minden modul: nyitott WebSocketek, Monaco modellek és időzítők biztonságos törlése."],
        ],
        mono_cols={0, 1},
    )

    # =========================================================================
    # 8. TELEPÍTÉSI ÉS ÉLES ÜZEMELTETÉSI ÚTMUTATÓ
    # =========================================================================
    add_h1(doc, "8. Telepítési, Konfigurációs és Üzemeltetési Útmutató")

    add_h2(doc, "8.1. Környezeti változók (.env) és Szerverprofilok (servers.json)")
    add_code_block(
        doc,
        """# .env példa konfiguráció
PANEL_PASSWORD=ErősAdminJelszó2025!
SECRET_KEY=hosszu-veletlenszeru-hmac-alairo-titkos-kulcs
COOKIE_SECURE=false
SESSION_TTL=86400
SERVERS_CONFIG_PATH=servers.json
GEMINI_API_KEY=AIzaSy...
GEMINI_MODEL=gemini-2.5-flash
HOST=0.0.0.0
PORT=8000""",
    )

    add_code_block(
        doc,
        """// servers.json példa konfiguráció
[
  {
    "id": "recskszerver",
    "name": "recskszerver",
    "host": "192.168.1.10",
    "port": 22,
    "user": "pocok",
    "private_key_path": "~/.ssh/id_ed25519"
  },
  {
    "id": "pocok-proxy-vm",
    "name": "pocok-proxy-vm",
    "host": "10.10.0.25",
    "port": 22,
    "user": "ubuntu",
    "private_key_path": "~/.ssh/pocok_proxy_rsa"
  }
]""",
    )

    add_h2(doc, "8.2. Célszerver jogosultságok (Docker, UFW és tc nem-root felhasználónál)")
    add_body(
        doc,
        "Ha a servers.json-ben megadott SSH felhasználó nem a root, érdemes a célszerveren hozzáadni a docker "
        "csoporthoz, valamint jelszómentes sudo jogot biztosítani kizárólag az ufw és tc binárisokra:",
    )
    add_code_block(
        doc,
        """# Célszerveren (pl. recskszerver / pocok-proxy-vm) futtatandó:
sudo usermod -aG docker pocok
echo 'pocok ALL=(ALL) NOPASSWD: /usr/sbin/ufw, /usr/sbin/tc, /sbin/tc' | sudo tee /etc/sudoers.d/pocokpanel
sudo chmod 440 /etc/sudoers.d/pocokpanel""",
    )

    add_h2(doc, "8.3. Automatikus indítás systemd szolgáltatásként")
    add_body(
        doc,
        "Éles üzemben a PocokPanelt ajánlott systemd szolgáltatásként futtatni (pl. /etc/systemd/system/pocokpanel.service):",
    )
    add_code_block(
        doc,
        """[Unit]
Description=PocokPanel Webes Szerverkezelo
After=network.target

[Service]
Type=simple
User=pocok
WorkingDirectory=/home/pocok/pocokpanel
EnvironmentFile=/home/pocok/pocokpanel/.env
ExecStart=/home/pocok/pocokpanel/.venv/bin/python main.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target""",
    )

    add_callout(
        doc,
        "HTTPS Reverse Proxy javaslat",
        "Amennyiben a PocokPanelt nyilvános hálózatról vagy Tailscale HTTPS-en kívülről is eléred, helyezd "
        "Caddy vagy Nginx reverse proxy mögé TLS tanúsítvánnyal (WebSocket Upgrade fejlécek továbbításával), "
        "és a .env fájlban állítsd a COOKIE_SECURE=true értéket.",
        is_warning=False,
    )

    out_path = Path(OUTPUT_FILENAME).resolve()
    doc.save(str(out_path))
    return out_path


if __name__ == "__main__":
    generated = build_documentation()
    print(f"Sikeresen elkészült a DOCX dokumentáció: {generated}")