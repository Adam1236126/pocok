const CATEGORIES = ['Security', 'Bug', 'Performance', 'UI'];
const SEVERITIES = ['Critical', 'High', 'Medium', 'Low', 'Info'];
const MODULES = [
  'SSH',
  'Kódszerkesztő',
  'FTP',
  'Docker',
  'Hálózat',
  'Auth',
  'Egyéb',
];
const STATUSES = ['Nyitott', 'Folyamatban', 'Javítva', 'Ellenőrizve'];

const CSRF_HEADER = { 'X-Requested-With': 'PocokPanel' };

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSeverityBadgeClass(severity) {
  switch (severity) {
    case 'Critical':
      return 'bg-red-500/20 text-red-400 border-red-500/40';
    case 'High':
      return 'bg-orange-500/20 text-orange-400 border-orange-500/40';
    case 'Medium':
      return 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40';
    case 'Low':
      return 'bg-sky-500/20 text-sky-400 border-sky-500/40';
    case 'Info':
    default:
      return 'bg-zinc-500/20 text-zinc-300 border-zinc-500/40';
  }
}

function getStatusVisual(status) {
  switch (status) {
    case 'Nyitott':
      return {
        dot: 'bg-vscode-danger',
        pill: 'bg-vscode-danger/15 text-vscode-danger border-vscode-danger/30',
      };
    case 'Folyamatban':
      return {
        dot: 'bg-vscode-warning',
        pill: 'bg-vscode-warning/15 text-vscode-warning border-vscode-warning/30',
      };
    case 'Javítva':
      return {
        dot: 'bg-[#3b8eea]',
        pill: 'bg-[#3b8eea]/15 text-[#3b8eea] border-[#3b8eea]/30',
      };
    case 'Ellenőrizve':
    default:
      return {
        dot: 'bg-vscode-success',
        pill: 'bg-vscode-success/15 text-vscode-success border-vscode-success/30',
      };
  }
}

function formatIsoDisplay(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  return d.toLocaleString('hu-HU', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function populateSelectOptions(selectEl, values, allLabel = null) {
  while (selectEl.firstChild) {
    selectEl.removeChild(selectEl.firstChild);
  }
  if (allLabel !== null) {
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = allLabel;
    selectEl.appendChild(allOpt);
  }
  for (const val of values) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = val;
    selectEl.appendChild(opt);
  }
}

export function initIssuesModule(appContext) {
  const rootSection = document.getElementById('module-view-issues');
  if (!rootSection) {
    console.error('A #module-view-issues konténer nem található.');
    return;
  }

  const wasHidden = rootSection.classList.contains('hidden');
  rootSection.className = `${
    wasHidden ? 'hidden' : 'flex'
  } h-full w-full flex-col overflow-hidden bg-vscode-bg relative select-none`;

  // Statikus szerkezeti váz (felhasználói/dinamikus adat nélkül).
  // A modalok 'absolute inset-0' pozícionálást használnak, így a jobb oldali AI fiók mellette szabadon látható marad.
  rootSection.innerHTML = `
    <div class="flex-1 flex flex-col min-h-0 max-w-7xl w-full mx-auto p-4 md:p-6 gap-4">
      <!-- 1. Felső összegző kártyák (4 db) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 shrink-0">
        <div class="bg-vscode-sidebar border border-red-500/30 rounded-md p-3.5 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-red-400">Nyitott Kritikus / Magas</span>
            <span class="w-2 h-2 rounded-full bg-red-500"></span>
          </div>
          <div id="issues-card-crit-high" class="text-2xl font-mono font-bold text-vscode-bright mt-1.5">0</div>
          <div id="issues-card-crit-sub" class="text-[11px] font-mono text-vscode-muted mt-1">0 Critical • 0 High</div>
        </div>

        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-3.5 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-vscode-muted">Összes Nyitott</span>
            <span class="w-2 h-2 rounded-full bg-vscode-danger"></span>
          </div>
          <div id="issues-card-open" class="text-2xl font-mono font-bold text-vscode-bright mt-1.5">0</div>
          <div class="text-[11px] text-vscode-muted mt-1">Beavatkozásra vár</div>
        </div>

        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-3.5 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-vscode-muted">Folyamatban</span>
            <span class="w-2 h-2 rounded-full bg-vscode-warning"></span>
          </div>
          <div id="issues-card-progress" class="text-2xl font-mono font-bold text-vscode-bright mt-1.5">0</div>
          <div class="text-[11px] text-vscode-muted mt-1">Javítás / vizsgálat alatt</div>
        </div>

        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-3.5 flex flex-col justify-between">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-vscode-muted">Javítva / Ellenőrizve</span>
            <span class="w-2 h-2 rounded-full bg-vscode-success"></span>
          </div>
          <div id="issues-card-resolved" class="text-2xl font-mono font-bold text-vscode-bright mt-1.5">0</div>
          <div id="issues-card-total-sub" class="text-[11px] font-mono text-vscode-muted mt-1">Összesen: 0 bejegyzés</div>
        </div>
      </div>

      <!-- 2. Szűrő- és műveleti sáv -->
      <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <select id="issues-filter-severity" class="px-2.5 py-1.5 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-text focus:outline-none focus:border-vscode-accent"></select>
          <select id="issues-filter-category" class="px-2.5 py-1.5 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-text focus:outline-none focus:border-vscode-accent"></select>
          <select id="issues-filter-module" class="px-2.5 py-1.5 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-text focus:outline-none focus:border-vscode-accent"></select>
          <select id="issues-filter-status" class="px-2.5 py-1.5 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-text focus:outline-none focus:border-vscode-accent"></select>

          <div class="relative flex-1 min-w-[180px] max-w-xs">
            <input
              id="issues-filter-q"
              type="text"
              spellcheck="false"
              placeholder="Keresés (cím, leírás, PoC, #ID)..."
              class="w-full px-2.5 py-1.5 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright placeholder-vscode-muted focus:outline-none focus:border-vscode-accent"
            />
          </div>

          <button
            id="issues-btn-reset"
            type="button"
            title="Szűrők alaphelyzetbe állítása"
            class="px-2 py-1.5 rounded bg-vscode-active hover:bg-vscode-hover text-xs text-vscode-muted hover:text-white transition-colors"
          >
            Alaphelyzet
          </button>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            id="issues-btn-export"
            type="button"
            class="px-3 py-1.5 rounded text-xs font-medium bg-vscode-active hover:bg-vscode-hover text-vscode-bright border border-vscode-border flex items-center gap-1.5 transition-colors"
          >
            <svg class="w-3.5 h-3.5 text-vscode-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Markdown export</span>
          </button>

          <button
            id="issues-btn-new"
            type="button"
            class="px-3 py-1.5 rounded text-xs font-semibold bg-vscode-accent hover:bg-vscode-accentHover text-white flex items-center gap-1.5 transition-colors"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>Új bejegyzés</span>
          </button>
        </div>
      </div>

      <!-- 3. Bejegyzések táblázata -->
      <div class="flex-1 min-h-0 bg-vscode-sidebar border border-vscode-subtle rounded-md overflow-auto">
        <table class="w-full text-left border-collapse">
          <thead class="sticky top-0 z-10 bg-vscode-titlebar border-b border-vscode-subtle text-[11px] uppercase tracking-wider text-vscode-muted">
            <tr>
              <th class="py-2.5 px-3 font-semibold w-16">ID</th>
              <th class="py-2.5 px-3 font-semibold w-28">Súlyosság</th>
              <th class="py-2.5 px-3 font-semibold">Cím</th>
              <th class="py-2.5 px-3 font-semibold w-28">Típus</th>
              <th class="py-2.5 px-3 font-semibold w-32">Modul</th>
              <th class="py-2.5 px-3 font-semibold w-32">Státusz</th>
              <th class="py-2.5 px-3 font-semibold w-36">Rögzítve</th>
              <th class="py-2.5 px-3 font-semibold text-right w-56">Műveletek</th>
            </tr>
          </thead>
          <tbody id="issues-tbody" class="divide-y divide-vscode-subtle/70 text-xs"></tbody>
        </table>
      </div>
    </div>

    <!-- 4. Részletes Nézet / Szerkesztő Modal -->
    <div id="issues-editor-modal" class="hidden absolute inset-0 z-30 bg-black/75 backdrop-blur-[1px] items-center justify-center p-3 sm:p-5">
      <div class="w-full max-w-4xl max-h-full bg-vscode-sidebar border border-vscode-border rounded-md shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3 bg-vscode-titlebar border-b border-vscode-subtle flex items-center justify-between gap-3 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <svg class="w-4 h-4 text-vscode-accent shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
            <h3 id="issues-modal-heading" class="text-sm font-semibold text-vscode-bright truncate">Új bejegyzés</h3>
          </div>
          <button id="issues-modal-close-x" type="button" class="p-1 rounded hover:bg-vscode-active text-vscode-muted hover:text-white transition-colors">
            ✕
          </button>
        </div>

        <form id="issues-editor-form" class="flex-1 overflow-y-auto p-5 space-y-4 select-text">
          <div id="issues-modal-meta-bar" class="hidden px-3 py-2 rounded bg-vscode-bg border border-vscode-subtle text-[11px] font-mono text-vscode-muted flex-wrap items-center justify-between gap-2">
            <span id="issues-meta-created"></span>
            <span id="issues-meta-resolved"></span>
          </div>

          <div>
            <label for="issues-input-title" class="block text-xs font-medium text-vscode-bright mb-1">
              Cím <span class="text-vscode-danger">*</span>
            </label>
            <input
              id="issues-input-title"
              type="text"
              required
              maxlength="250"
              placeholder="Rövid, lényegre törő megnevezés..."
              class="w-full px-3 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright focus:outline-none focus:border-vscode-accent"
            />
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label for="issues-input-category" class="block text-xs font-medium text-vscode-text mb-1">Típus (Kategória)</label>
              <select id="issues-input-category" class="w-full px-2.5 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright focus:outline-none focus:border-vscode-accent"></select>
            </div>
            <div>
              <label for="issues-input-severity" class="block text-xs font-medium text-vscode-text mb-1">Súlyosság</label>
              <select id="issues-input-severity" class="w-full px-2.5 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright focus:outline-none focus:border-vscode-accent"></select>
            </div>
            <div>
              <label for="issues-input-module" class="block text-xs font-medium text-vscode-text mb-1">Érintett modul</label>
              <select id="issues-input-module" class="w-full px-2.5 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright focus:outline-none focus:border-vscode-accent"></select>
            </div>
            <div>
              <label for="issues-input-status" class="block text-xs font-medium text-vscode-text mb-1">Státusz</label>
              <select id="issues-input-status" class="w-full px-2.5 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright focus:outline-none focus:border-vscode-accent"></select>
            </div>
          </div>

          <div>
            <label for="issues-input-description" class="block text-xs font-medium text-vscode-bright mb-1">
              Részletes leírás <span class="text-vscode-danger">*</span>
            </label>
            <textarea
              id="issues-input-description"
              rows="4"
              required
              maxlength="30000"
              placeholder="A hiba vagy sebezhetőség pontos hatása, érintett végpontok, kockázatok..."
              class="w-full px-3 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright leading-relaxed focus:outline-none focus:border-vscode-accent"
            ></textarea>
          </div>

          <div>
            <div class="flex items-center justify-between mb-1">
              <label for="issues-input-poc" class="text-xs font-medium text-vscode-bright font-mono">
                Reprodukálási lépések &amp; PoC (Proof of Concept)
              </label>
              <button
                id="issues-btn-copy-poc"
                type="button"
                class="px-2 py-0.5 rounded bg-vscode-active hover:bg-vscode-hover text-[10px] text-vscode-text hover:text-white transition-colors"
              >
                PoC másolása
              </button>
            </div>
            <textarea
              id="issues-input-poc"
              rows="6"
              spellcheck="false"
              maxlength="50000"
              placeholder="1. Lépés...\nHTTP kérés / curl parancs / payload (XSS-biztos nyers szövegmező)..."
              class="w-full px-3 py-2.5 rounded bg-[#161616] border border-vscode-border font-mono text-xs text-[#d4d4d4] leading-relaxed focus:outline-none focus:border-vscode-accent"
            ></textarea>
          </div>

          <div>
            <label for="issues-input-remediation" class="block text-xs font-medium text-vscode-bright font-mono mb-1">
              Javítási terv / Patch jegyzet / Újratesztelés
            </label>
            <textarea
              id="issues-input-remediation"
              rows="5"
              spellcheck="false"
              maxlength="50000"
              placeholder="Javasolt mitigáció, commit hash, patch részletek, újratesztelés dátuma..."
              class="w-full px-3 py-2.5 rounded bg-[#161616] border border-vscode-border font-mono text-xs text-[#d4d4d4] leading-relaxed focus:outline-none focus:border-vscode-accent transition-colors duration-300"
            ></textarea>
          </div>
        </form>

        <!-- Modal lábléc: bal oldalon Törlés, jobb oldalon Megoldás AI-val (Mégse és Mentés mellett balra) -->
        <div class="px-5 py-3 bg-vscode-titlebar border-t border-vscode-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            <button
              id="issues-modal-btn-delete"
              type="button"
              class="hidden px-3 py-1.5 rounded text-xs font-medium bg-vscode-danger/15 hover:bg-vscode-danger text-vscode-danger hover:text-white border border-vscode-danger/40 transition-colors"
            >
              Bejegyzés törlése
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2 ml-auto">
            <button
              id="issues-modal-btn-ai"
              type="button"
              title="Az aktuálisan megnyitott (akár módosított) hibajegy átküldése a Gemini AI asszisztensnek"
              class="px-3.5 py-1.5 rounded text-xs font-semibold bg-purple-500/20 hover:bg-purple-600 text-purple-300 hover:text-white border border-purple-500/40 flex items-center gap-1.5 transition-colors"
            >
              <svg class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2Z" />
              </svg>
              <span>Megoldás AI-val</span>
            </button>

            <button
              id="issues-modal-btn-cancel"
              type="button"
              class="px-3.5 py-1.5 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-text hover:text-white transition-colors"
            >
              Mégse
            </button>

            <button
              id="issues-modal-btn-save"
              type="button"
              class="px-4 py-1.5 rounded text-xs font-semibold bg-vscode-accent hover:bg-vscode-accentHover text-white transition-colors disabled:opacity-40"
            >
              Mentés
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 5. Törlés megerősítő Modal -->
    <div id="issues-confirm-modal" class="hidden absolute inset-0 z-40 bg-black/75 items-center justify-center p-4">
      <div class="w-full max-w-md bg-vscode-sidebar border border-vscode-border rounded-md shadow-2xl overflow-hidden">
        <div class="px-4 py-3 border-b border-vscode-subtle">
          <h4 class="text-sm font-semibold text-vscode-bright">Törlés megerősítése</h4>
        </div>
        <div class="p-4">
          <p id="issues-confirm-text" class="text-xs text-vscode-text leading-relaxed"></p>
        </div>
        <div class="px-4 py-2.5 bg-vscode-bg/60 border-t border-vscode-subtle flex items-center justify-end gap-2">
          <button id="issues-confirm-cancel" type="button" class="px-3 py-1.5 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-text">
            Mégse
          </button>
          <button id="issues-confirm-ok" type="button" class="px-3 py-1.5 rounded text-xs font-semibold bg-vscode-danger hover:bg-red-500 text-white">
            Végleges törlés
          </button>
        </div>
      </div>
    </div>

    <!-- Toast konténer -->
    <div id="issues-toast-container" class="fixed bottom-9 right-4 z-40 flex flex-col gap-2 max-w-sm pointer-events-none"></div>
  `;

  // Oldalsávba (#sidebar) gyorsmenü gomb beszúrása élő kritikus/magas hibaszámlálóval
  let sidebarBadgeEl = null;
  let sidebarShortcutBtn = null;
  const mainSidebar = document.getElementById('sidebar');
  if (mainSidebar && !document.getElementById('pocok-sidebar-issues-btn')) {
    const sidebarWrap = document.createElement('div');
    sidebarWrap.className = 'px-2 py-2 border-t border-vscode-subtle shrink-0';

    sidebarShortcutBtn = document.createElement('button');
    sidebarShortcutBtn.id = 'pocok-sidebar-issues-btn';
    sidebarShortcutBtn.type = 'button';
    sidebarShortcutBtn.className =
      'w-full px-2.5 py-2 rounded flex items-center justify-between gap-2 text-xs font-medium text-vscode-text hover:text-white hover:bg-vscode-hover border border-vscode-border/60 bg-vscode-bg/50 transition-colors';

    const leftSpan = document.createElement('span');
    leftSpan.className = 'flex items-center gap-2 truncate';
    leftSpan.innerHTML = `
      <svg class="w-3.5 h-3.5 text-vscode-accent shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    `;
    const labelNode = document.createElement('span');
    labelNode.textContent = 'Hibagyűjtő / Audit';
    leftSpan.appendChild(labelNode);

    sidebarBadgeEl = document.createElement('span');
    sidebarBadgeEl.className =
      'hidden px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-red-500/20 text-red-400 border border-red-500/40';
    sidebarBadgeEl.textContent = '0';

    sidebarShortcutBtn.appendChild(leftSpan);
    sidebarShortcutBtn.appendChild(sidebarBadgeEl);
    sidebarWrap.appendChild(sidebarShortcutBtn);

    sidebarShortcutBtn.addEventListener('click', () => {
      document.querySelector('.module-tab-btn[data-module="issues"]')?.click();
    });

    mainSidebar.insertBefore(sidebarWrap, mainSidebar.lastElementChild);
  }

  const els = {
    cardCritHigh: document.getElementById('issues-card-crit-high'),
    cardCritSub: document.getElementById('issues-card-crit-sub'),
    cardOpen: document.getElementById('issues-card-open'),
    cardProgress: document.getElementById('issues-card-progress'),
    cardResolved: document.getElementById('issues-card-resolved'),
    cardTotalSub: document.getElementById('issues-card-total-sub'),
    filterSeverity: document.getElementById('issues-filter-severity'),
    filterCategory: document.getElementById('issues-filter-category'),
    filterModule: document.getElementById('issues-filter-module'),
    filterStatus: document.getElementById('issues-filter-status'),
    filterQ: document.getElementById('issues-filter-q'),
    btnReset: document.getElementById('issues-btn-reset'),
    btnExport: document.getElementById('issues-btn-export'),
    btnNew: document.getElementById('issues-btn-new'),
    tbody: document.getElementById('issues-tbody'),
    editorModal: document.getElementById('issues-editor-modal'),
    modalHeading: document.getElementById('issues-modal-heading'),
    modalCloseX: document.getElementById('issues-modal-close-x'),
    editorForm: document.getElementById('issues-editor-form'),
    modalMetaBar: document.getElementById('issues-modal-meta-bar'),
    metaCreated: document.getElementById('issues-meta-created'),
    metaResolved: document.getElementById('issues-meta-resolved'),
    inputTitle: document.getElementById('issues-input-title'),
    inputCategory: document.getElementById('issues-input-category'),
    inputSeverity: document.getElementById('issues-input-severity'),
    inputModule: document.getElementById('issues-input-module'),
    inputStatus: document.getElementById('issues-input-status'),
    inputDescription: document.getElementById('issues-input-description'),
    inputPoc: document.getElementById('issues-input-poc'),
    btnCopyPoc: document.getElementById('issues-btn-copy-poc'),
    inputRemediation: document.getElementById('issues-input-remediation'),
    modalBtnAi: document.getElementById('issues-modal-btn-ai'),
    modalBtnDelete: document.getElementById('issues-modal-btn-delete'),
    modalBtnCancel: document.getElementById('issues-modal-btn-cancel'),
    modalBtnSave: document.getElementById('issues-modal-btn-save'),
    confirmModal: document.getElementById('issues-confirm-modal'),
    confirmText: document.getElementById('issues-confirm-text'),
    confirmCancel: document.getElementById('issues-confirm-cancel'),
    confirmOk: document.getElementById('issues-confirm-ok'),
    toastContainer: document.getElementById('issues-toast-container'),
  };

  populateSelectOptions(els.filterSeverity, SEVERITIES, 'Minden súlyosság');
  populateSelectOptions(els.filterCategory, CATEGORIES, 'Minden típus');
  populateSelectOptions(els.filterModule, MODULES, 'Minden modul');
  populateSelectOptions(els.filterStatus, STATUSES, 'Minden státusz');

  populateSelectOptions(els.inputCategory, CATEGORIES);
  populateSelectOptions(els.inputSeverity, SEVERITIES);
  populateSelectOptions(els.inputModule, MODULES);
  populateSelectOptions(els.inputStatus, STATUSES);

  const trackerState = {
    items: [],
    editingIssue: null,
    saving: false,
    searchDebounce: null,
    reqCounter: 0,
  };

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    const borderClass =
      type === 'error'
        ? 'border-vscode-danger bg-vscode-sidebar text-vscode-bright'
        : type === 'success'
        ? 'border-vscode-success bg-vscode-sidebar text-vscode-bright'
        : 'border-vscode-accent bg-vscode-sidebar text-vscode-text';

    toast.className = `pointer-events-auto px-3.5 py-2.5 rounded shadow-xl border-l-4 border ${borderClass} text-xs transition-opacity duration-200`;
    toast.textContent = String(message || '');
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('opacity-0');
      setTimeout(() => toast.remove(), 220);
    }, 3600);
  }

  async function apiRequest(url, options = {}) {
    const res = await fetch(url, options);
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
      throw new Error('Hitelesítés szükséges.');
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.detail || `HTTP hiba (${res.status})`);
    }
    return res.json();
  }

  /**
   * Hibajegy átadása a Gemini AI asszisztensnek (globális hídon vagy CustomEventen keresztül).
   */
  function sendIssueToAiAssistant(issuePayload) {
    if (typeof window.openAiWithIssueContext === 'function') {
      window.openAiWithIssueContext(issuePayload);
    } else {
      window.dispatchEvent(
        new CustomEvent('pocok:ask-ai', {
          detail: { issue: issuePayload },
        })
      );
    }
  }

  function renderSummary(summary) {
    if (!summary) return;
    els.cardCritHigh.textContent = String(summary.open_critical_high);
    els.cardCritSub.textContent = `${summary.open_critical} Critical • ${summary.open_high} High`;
    els.cardOpen.textContent = String(summary.open_total);
    els.cardProgress.textContent = String(summary.in_progress);
    els.cardResolved.textContent = String(summary.resolved_total);
    els.cardTotalSub.textContent = `Összesen: ${summary.total} bejegyzés`;

    if (sidebarBadgeEl) {
      if (summary.open_critical_high > 0) {
        sidebarBadgeEl.textContent = String(summary.open_critical_high);
        sidebarBadgeEl.classList.remove('hidden');
      } else {
        sidebarBadgeEl.classList.add('hidden');
      }
    }
  }

  /**
   * Szigorúan XSS-védett táblázatrenderelés (kizárólag DOM API + .textContent, nyers innerHTML nélkül).
   */
  function renderIssuesTable() {
    while (els.tbody.firstChild) {
      els.tbody.removeChild(els.tbody.firstChild);
    }

    if (trackerState.items.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 8;
      td.className = 'py-10 text-center text-xs text-vscode-muted';
      td.textContent = 'Nincs a szűrőknek megfelelő biztonsági vagy hibabejegyzés.';
      tr.appendChild(td);
      els.tbody.appendChild(tr);
      return;
    }

    for (const item of trackerState.items) {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-vscode-hover/80 cursor-pointer transition-colors';

      // 1. ID
      const tdId = document.createElement('td');
      tdId.className = 'py-2.5 px-3 font-mono text-vscode-muted whitespace-nowrap';
      tdId.textContent = `#${item.id}`;

      // 2. Súlyosság jelvény
      const tdSev = document.createElement('td');
      tdSev.className = 'py-2.5 px-3 whitespace-nowrap';
      const sevBadge = document.createElement('span');
      sevBadge.className = `inline-block px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${getSeverityBadgeClass(
        item.severity
      )}`;
      sevBadge.textContent = item.severity;
      tdSev.appendChild(sevBadge);

      // 3. Cím
      const tdTitle = document.createElement('td');
      tdTitle.className = 'py-2.5 px-3 max-w-xs sm:max-w-md';
      const titleDiv = document.createElement('div');
      titleDiv.className = 'font-medium text-vscode-bright truncate';
      titleDiv.textContent = item.title;
      titleDiv.title = escapeHtml(item.title);
      tdTitle.appendChild(titleDiv);

      // 4. Típus / Kategória
      const tdCat = document.createElement('td');
      tdCat.className = 'py-2.5 px-3 whitespace-nowrap';
      const catSpan = document.createElement('span');
      catSpan.className =
        item.category === 'Security'
          ? 'px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 text-[11px] font-mono'
          : 'px-2 py-0.5 rounded bg-vscode-bg text-vscode-text border border-vscode-border text-[11px] font-mono';
      catSpan.textContent = item.category;
      tdCat.appendChild(catSpan);

      // 5. Modul
      const tdMod = document.createElement('td');
      tdMod.className =
        'py-2.5 px-3 font-mono text-[11px] text-vscode-text whitespace-nowrap';
      tdMod.textContent = item.module;

      // 6. Státusz
      const tdStat = document.createElement('td');
      tdStat.className = 'py-2.5 px-3 whitespace-nowrap';
      const stVis = getStatusVisual(item.status);
      const stWrap = document.createElement('span');
      stWrap.className = `inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-medium ${stVis.pill}`;
      const stDot = document.createElement('span');
      stDot.className = `w-1.5 h-1.5 rounded-full ${stVis.dot}`;
      const stText = document.createElement('span');
      stText.textContent = item.status;
      stWrap.appendChild(stDot);
      stWrap.appendChild(stText);
      tdStat.appendChild(stWrap);

      // 7. Rögzítve
      const tdDate = document.createElement('td');
      tdDate.className =
        'py-2.5 px-3 font-mono text-[11px] text-vscode-muted whitespace-nowrap';
      tdDate.textContent = formatIsoDisplay(item.created_at);

      // 8. Műveletek: AI elemzés + Részletek + Törlés
      const tdAct = document.createElement('td');
      tdAct.className = 'py-2.5 px-3 text-right whitespace-nowrap';

      const aiBtn = document.createElement('button');
      aiBtn.type = 'button';
      aiBtn.title = 'Azonnali AI elemzés és javítási javaslat kérése';
      aiBtn.className =
        'px-2 py-1 rounded bg-purple-500/15 hover:bg-purple-600 text-[11px] font-medium text-purple-300 hover:text-white border border-purple-500/35 mr-1 transition-colors';
      aiBtn.textContent = '✦ AI elemzés';
      aiBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        sendIssueToAiAssistant(item);
      });

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className =
        'px-2 py-1 rounded bg-vscode-bg hover:bg-vscode-accent text-[11px] text-vscode-text hover:text-white border border-vscode-border mr-1 transition-colors';
      editBtn.textContent = 'Részletek';
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openEditorModal(item);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className =
        'px-2 py-1 rounded bg-vscode-danger/15 hover:bg-vscode-danger text-[11px] text-vscode-danger hover:text-white border border-vscode-danger/30 transition-colors';
      delBtn.textContent = 'Törlés';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        confirmAndDeleteIssue(item);
      });

      tdAct.appendChild(aiBtn);
      tdAct.appendChild(editBtn);
      tdAct.appendChild(delBtn);

      tr.appendChild(tdId);
      tr.appendChild(tdSev);
      tr.appendChild(tdTitle);
      tr.appendChild(tdCat);
      tr.appendChild(tdMod);
      tr.appendChild(tdStat);
      tr.appendChild(tdDate);
      tr.appendChild(tdAct);

      tr.addEventListener('click', () => openEditorModal(item));
      els.tbody.appendChild(tr);
    }
  }

  async function loadIssues() {
    const seq = ++trackerState.reqCounter;
    const params = new URLSearchParams();

    if (els.filterSeverity.value) params.set('severity', els.filterSeverity.value);
    if (els.filterCategory.value) params.set('category', els.filterCategory.value);
    if (els.filterModule.value) params.set('module', els.filterModule.value);
    if (els.filterStatus.value) params.set('status', els.filterStatus.value);
    if (els.filterQ.value.trim()) params.set('q', els.filterQ.value.trim());

    const qs = params.toString();
    const url = `/api/issues${qs ? `?${qs}` : ''}`;

    try {
      const data = await apiRequest(url);
      if (seq !== trackerState.reqCounter) return;
      trackerState.items = data.items || [];
      renderSummary(data.summary);
      renderIssuesTable();
    } catch (err) {
      if (seq !== trackerState.reqCounter) return;
      showToast(err.message, 'error');
    }
  }

  // --- Részletes Nézet / Szerkesztő Modal kezelése ---

  function openEditorModal(issue = null) {
    trackerState.editingIssue = issue;

    if (issue) {
      els.modalHeading.textContent = `#${issue.id} — Bejegyzés részletei és szerkesztése`;
      els.inputTitle.value = issue.title;
      els.inputCategory.value = issue.category;
      els.inputSeverity.value = issue.severity;
      els.inputModule.value = issue.module;
      els.inputStatus.value = issue.status;
      els.inputDescription.value = issue.description;
      els.inputPoc.value = issue.reproduction_steps || '';
      els.inputRemediation.value = issue.remediation_notes || '';

      els.metaCreated.textContent = `Rögzítve: ${formatIsoDisplay(issue.created_at)}`;
      els.metaResolved.textContent = `Lezárva (resolved_at): ${
        issue.resolved_at ? formatIsoDisplay(issue.resolved_at) : 'Nincs lezárva'
      }`;
      els.modalMetaBar.classList.remove('hidden');
      els.modalMetaBar.classList.add('flex');
      els.modalBtnDelete.classList.remove('hidden');
    } else {
      els.modalHeading.textContent = 'Új biztonsági észrevétel / hiba rögzítése';
      els.inputTitle.value = '';
      els.inputCategory.value = 'Security';
      els.inputSeverity.value = 'High';
      els.inputModule.value = 'Egyéb';
      els.inputStatus.value = 'Nyitott';
      els.inputDescription.value = '';
      els.inputPoc.value = '';
      els.inputRemediation.value = '';

      els.modalMetaBar.classList.add('hidden');
      els.modalMetaBar.classList.remove('flex');
      els.modalBtnDelete.classList.add('hidden');
    }

    els.editorModal.classList.remove('hidden');
    els.editorModal.classList.add('flex');
    setTimeout(() => els.inputTitle.focus(), 30);
  }

  function closeEditorModal() {
    trackerState.editingIssue = null;
    els.editorModal.classList.add('hidden');
    els.editorModal.classList.remove('flex');
  }

  /**
   * Kiolvassa az űrlap aktuális (akár még el nem mentett) mezőit, és átküldi az AI asszisztensnek.
   */
  function handleSolveWithAiFromModal() {
    const title = els.inputTitle.value.trim();
    const description = els.inputDescription.value.trim();
    const poc = els.inputPoc.value.trim();

    if (!title && !description && !poc) {
      showToast(
        'Adj meg legalább címet, leírást vagy PoC lépéseket az AI elemzéshez!',
        'error'
      );
      return;
    }

    const currentFormIssue = {
      id: trackerState.editingIssue ? trackerState.editingIssue.id : null,
      title: title || 'Névtelen piszkozat',
      category: els.inputCategory.value,
      severity: els.inputSeverity.value,
      module: els.inputModule.value,
      status: els.inputStatus.value,
      description: description || 'Nincs részletes leírás megadva.',
      reproduction_steps: els.inputPoc.value,
      remediation_notes: els.inputRemediation.value,
    };

    sendIssueToAiAssistant(currentFormIssue);
  }

  async function saveEditorModal() {
    if (trackerState.saving) return;

    const title = els.inputTitle.value.trim();
    const description = els.inputDescription.value.trim();
    if (!title || !description) {
      showToast('A cím és a részletes leírás megadása kötelező!', 'error');
      return;
    }

    const payload = {
      title,
      category: els.inputCategory.value,
      severity: els.inputSeverity.value,
      module: els.inputModule.value,
      status: els.inputStatus.value,
      description,
      reproduction_steps: els.inputPoc.value,
      remediation_notes: els.inputRemediation.value,
    };

    trackerState.saving = true;
    els.modalBtnSave.disabled = true;

    try {
      if (trackerState.editingIssue) {
        const id = trackerState.editingIssue.id;
        await apiRequest(`/api/issues/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...CSRF_HEADER,
          },
          body: JSON.stringify(payload),
        });
        showToast(`A(z) #${id} bejegyzés frissítve.`, 'success');
      } else {
        const created = await apiRequest('/api/issues', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...CSRF_HEADER,
          },
          body: JSON.stringify(payload),
        });
        showToast(`Új bejegyzés rögzítve (#${created.id}).`, 'success');
      }

      closeEditorModal();
      await loadIssues();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      trackerState.saving = false;
      els.modalBtnSave.disabled = false;
    }
  }

  // --- Törlés megerősítéssel ---

  function askDeleteConfirmation(issue) {
    return new Promise((resolve) => {
      els.confirmText.textContent = `Biztosan véglegesen törölni szeretnéd a(z) #${issue.id} azonosítójú bejegyzést ("${issue.title}")?`;
      els.confirmModal.classList.remove('hidden');
      els.confirmModal.classList.add('flex');

      const finish = (accepted) => {
        els.confirmModal.classList.add('hidden');
        els.confirmModal.classList.remove('flex');
        els.confirmOk.onclick = null;
        els.confirmCancel.onclick = null;
        resolve(accepted);
      };

      els.confirmCancel.onclick = () => finish(false);
      els.confirmOk.onclick = () => finish(true);
    });
  }

  async function confirmAndDeleteIssue(issue) {
    const confirmed = await askDeleteConfirmation(issue);
    if (!confirmed) return;

    try {
      const res = await apiRequest(
        `/api/issues/${encodeURIComponent(issue.id)}`,
        {
          method: 'DELETE',
          headers: { ...CSRF_HEADER },
        }
      );
      if (
        trackerState.editingIssue &&
        trackerState.editingIssue.id === issue.id
      ) {
        closeEditorModal();
      }
      showToast(res.message || 'Bejegyzés törölve.', 'success');
      await loadIssues();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // --- Markdown Export letöltés ---

  async function exportMarkdownReport() {
    try {
      const res = await fetch('/api/issues/export');
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        return;
      }
      if (!res.ok) {
        throw new Error('Nem sikerült előállítani a Markdown riportot.');
      }

      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const match = cd.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : 'pocokpanel_security_audit.md';

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

      showToast('Audit riport letöltve (.md).', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // --- Eseménykezelők ---

  [
    els.filterSeverity,
    els.filterCategory,
    els.filterModule,
    els.filterStatus,
  ].forEach((sel) => {
    sel.addEventListener('change', () => loadIssues());
  });

  els.filterQ.addEventListener('input', () => {
    if (trackerState.searchDebounce) {
      clearTimeout(trackerState.searchDebounce);
    }
    trackerState.searchDebounce = setTimeout(() => loadIssues(), 250);
  });

  els.btnReset.addEventListener('click', () => {
    els.filterSeverity.value = '';
    els.filterCategory.value = '';
    els.filterModule.value = '';
    els.filterStatus.value = '';
    els.filterQ.value = '';
    loadIssues();
  });

  els.btnExport.addEventListener('click', exportMarkdownReport);
  els.btnNew.addEventListener('click', () => openEditorModal(null));

  els.modalCloseX.addEventListener('click', closeEditorModal);
  els.modalBtnCancel.addEventListener('click', closeEditorModal);
  els.modalBtnSave.addEventListener('click', saveEditorModal);
  els.modalBtnAi.addEventListener('click', handleSolveWithAiFromModal);

  els.editorForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveEditorModal();
  });

  els.modalBtnDelete.addEventListener('click', () => {
    if (trackerState.editingIssue) {
      confirmAndDeleteIssue(trackerState.editingIssue);
    }
  });

  els.btnCopyPoc.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(els.inputPoc.value || '');
      showToast('PoC a vágólapra másolva.', 'success');
    } catch (_) {
      showToast('A másolás nem sikerült.', 'error');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!els.confirmModal.classList.contains('hidden')) {
        els.confirmCancel.click();
      } else if (!els.editorModal.classList.contains('hidden')) {
        closeEditorModal();
      }
    }
  });

  // --- Szinkronizáció, amikor az AI oldalsávból hozzáfűznek a hibajegy javítási tervéhez ---

  function handleExternalIssueUpdate(e) {
    const updatedIssue = e.detail?.issue;
    loadIssues();

    if (
      updatedIssue &&
      !els.editorModal.classList.contains('hidden') &&
      trackerState.editingIssue &&
      trackerState.editingIssue.id === updatedIssue.id
    ) {
      trackerState.editingIssue = updatedIssue;
      els.inputRemediation.value = updatedIssue.remediation_notes || '';
      els.inputRemediation.classList.add('border-vscode-success');
      setTimeout(() => {
        els.inputRemediation.classList.remove('border-vscode-success');
      }, 1500);
      showToast(
        `A(z) #${updatedIssue.id} hibajegy javítási terve frissült az AI javaslatával.`,
        'success'
      );
    }
  }

  window.addEventListener('pocok:issue-updated', handleExternalIssueUpdate);
  window.addEventListener('pocok:issues-updated', handleExternalIssueUpdate);

  // --- PocokPanel életciklus események ---

  window.addEventListener('pocok:module-activated', (e) => {
    const active = e.detail?.moduleId === 'issues';
    if (sidebarShortcutBtn) {
      if (active) {
        sidebarShortcutBtn.classList.add('border-vscode-accent', 'text-white');
      } else {
        sidebarShortcutBtn.classList.remove('border-vscode-accent', 'text-white');
      }
    }
    if (active) {
      loadIssues();
    }
  });

  window.addEventListener('pocok:server-selected', () => {
    if (trackerState.reqCounter === 0) {
      loadIssues();
    }
  });

  window.addEventListener('pocok:logged-out', () => {
    closeEditorModal();
    trackerState.items = [];
    trackerState.reqCounter = 0;
    while (els.tbody.firstChild) {
      els.tbody.removeChild(els.tbody.firstChild);
    }
    if (sidebarBadgeEl) {
      sidebarBadgeEl.classList.add('hidden');
    }
  });
}