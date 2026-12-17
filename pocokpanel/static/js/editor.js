const MONACO_VERSION = '0.45.0';
const MONACO_BASE_URL = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min`;

const SUPPORTED_LANGUAGES = [
  { id: 'plaintext', label: 'Plain Text' },
  { id: 'python', label: 'Python' },
  { id: 'shell', label: 'Bash / Shell' },
  { id: 'json', label: 'JSON' },
  { id: 'yaml', label: 'YAML' },
  { id: 'dockerfile', label: 'Dockerfile' },
  { id: 'html', label: 'HTML' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'css', label: 'CSS' },
  { id: 'scss', label: 'SCSS' },
  { id: 'ini', label: 'INI / Conf' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'xml', label: 'XML' },
  { id: 'sql', label: 'SQL' },
];

let monacoLoadPromise = null;

function ensureMonacoLoaded() {
  if (window.monaco && window.monaco.editor) {
    return Promise.resolve(window.monaco);
  }
  if (monacoLoadPromise) {
    return monacoLoadPromise;
  }

  monacoLoadPromise = new Promise((resolve, reject) => {
    window.MonacoEnvironment = {
      getWorkerUrl(_workerId, _label) {
        const workerSource = `
          self.MonacoEnvironment = { baseUrl: '${MONACO_BASE_URL}/' };
          importScripts('${MONACO_BASE_URL}/vs/base/worker/workerMain.js');
        `;
        return URL.createObjectURL(
          new Blob([workerSource], { type: 'text/javascript' })
        );
      },
    };

    const onLoaderReady = () => {
      if (!window.require || typeof window.require.config !== 'function') {
        reject(new Error('A Monaco AMD betöltő nem érhető el.'));
        return;
      }
      window.require.config({ paths: { vs: `${MONACO_BASE_URL}/vs` } });
      window.require(
        ['vs/editor/editor.main'],
        () => resolve(window.monaco),
        (err) => reject(err)
      );
    };

    const existingScript = document.getElementById('monaco-amd-loader');
    if (existingScript) {
      onLoaderReady();
      return;
    }

    const script = document.createElement('script');
    script.id = 'monaco-amd-loader';
    script.src = `${MONACO_BASE_URL}/vs/loader.js`;
    script.async = true;
    script.onload = onLoaderReady;
    script.onerror = () => {
      monacoLoadPromise = null;
      reject(new Error('Nem sikerült letölteni a Monaco Editor fájljait a CDN-ről.'));
    };
    document.body.appendChild(script);
  });

  return monacoLoadPromise;
}

function joinPosix(dir, name) {
  const cleanName = String(name || '').replace(/^\/+/, '');
  if (!dir || dir === '/') {
    return `/${cleanName}`;
  }
  return `${dir.replace(/\/+$/, '')}/${cleanName}`;
}

function basenamePosix(path) {
  if (!path || path === '/') return '/';
  const clean = path.replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? clean : clean.slice(idx + 1);
}

function formatBytes(bytes) {
  const val = Number(bytes || 0);
  if (val < 1024) return `${val} B`;
  if (val < 1024 * 1024) return `${(val / 1024).toFixed(1)} KB`;
  if (val < 1024 * 1024 * 1024) return `${(val / (1024 * 1024)).toFixed(1)} MB`;
  return `${(val / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function detectLanguage(filename, content = '') {
  const lower = String(filename || '').toLowerCase();

  if (
    lower === 'dockerfile' ||
    lower === 'containerfile' ||
    lower.startsWith('dockerfile.') ||
    lower.endsWith('.dockerfile')
  ) {
    return 'dockerfile';
  }

  if (
    lower === '.bashrc' ||
    lower === '.bash_profile' ||
    lower === '.bash_aliases' ||
    lower === '.profile' ||
    lower === '.zshrc' ||
    lower === '.env' ||
    lower.startsWith('.env.')
  ) {
    return 'shell';
  }

  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx !== -1 ? lower.slice(dotIdx + 1) : '';

  const extMap = {
    py: 'python',
    pyw: 'python',
    pyi: 'python',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    json: 'json',
    jsonc: 'json',
    webmanifest: 'json',
    yml: 'yaml',
    yaml: 'yaml',
    html: 'html',
    htm: 'html',
    xhtml: 'html',
    j2: 'html',
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    css: 'css',
    scss: 'scss',
    md: 'markdown',
    markdown: 'markdown',
    xml: 'xml',
    svg: 'xml',
    sql: 'sql',
    ini: 'ini',
    conf: 'ini',
    cfg: 'ini',
    service: 'ini',
    timer: 'ini',
    socket: 'ini',
    toml: 'ini',
    properties: 'ini',
  };

  if (ext && extMap[ext]) {
    return extMap[ext];
  }

  // Shebang ellenőrzés kiterjesztés nélküli Linux szkriptekhez
  const firstLine = String(content || '').split('\n', 1)[0] || '';
  if (firstLine.startsWith('#!')) {
    if (firstLine.includes('python')) return 'python';
    if (
      firstLine.includes('bash') ||
      firstLine.includes('/sh') ||
      firstLine.includes(' env sh') ||
      firstLine.includes('zsh')
    ) {
      return 'shell';
    }
    if (firstLine.includes('node') || firstLine.includes('deno')) {
      return 'javascript';
    }
  }

  return 'plaintext';
}

function getFileVisualMeta(entry) {
  if (entry.type === 'dir') {
    return { colorClass: 'text-[#dcb67a]', badge: 'DIR' };
  }
  const lang = detectLanguage(entry.name);
  switch (lang) {
    case 'python':
      return { colorClass: 'text-[#4B8BBE]', badge: 'PY' };
    case 'shell':
      return { colorClass: 'text-[#4EAA25]', badge: 'SH' };
    case 'json':
      return { colorClass: 'text-[#cbcb41]', badge: '{ }' };
    case 'yaml':
      return { colorClass: 'text-[#cc6699]', badge: 'YML' };
    case 'dockerfile':
      return { colorClass: 'text-[#38bdf8]', badge: 'DOC' };
    case 'html':
      return { colorClass: 'text-[#e34c26]', badge: '<>' };
    case 'javascript':
    case 'typescript':
      return { colorClass: 'text-[#f1e05a]', badge: 'JS' };
    case 'css':
    case 'scss':
      return { colorClass: 'text-[#563d7c]', badge: 'CSS' };
    case 'ini':
      return { colorClass: 'text-[#a0a0a0]', badge: 'CFG' };
    case 'markdown':
      return { colorClass: 'text-[#519aba]', badge: 'MD' };
    default:
      return { colorClass: 'text-vscode-muted', badge: 'TXT' };
  }
}

export function initEditorModule(appContext) {
  const rootSection = document.getElementById('module-view-editor-sftp');
  if (!rootSection) {
    console.error('A #module-view-editor-sftp konténer nem található.');
    return;
  }

  // A helykitöltő osztályok átalakítása teljes munkaterületté
  const wasHidden = rootSection.classList.contains('hidden');
  rootSection.className = `${
    wasHidden ? 'hidden' : 'flex'
  } h-full w-full flex-col overflow-hidden relative select-none`;

  rootSection.innerHTML = `
    <div class="flex-1 flex min-h-0 overflow-hidden">
      <!-- BAL OLDALI SFTP FÁJLBÖNGÉSZŐ -->
      <div id="sftp-left-pane" style="width: 330px;" class="bg-vscode-sidebar border-r border-vscode-subtle flex flex-col shrink-0 min-w-[230px] max-w-[620px]">
        <!-- Műveleti gombsor -->
        <div class="px-2 py-1.5 border-b border-vscode-subtle flex items-center justify-between gap-1 flex-wrap bg-vscode-sidebar">
          <div class="flex items-center gap-0.5">
            <button id="sftp-btn-up" type="button" title="Szülőmappa (..)" class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white disabled:opacity-35 transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 19V5" /><polyline points="5 12 12 5 19 12" />
              </svg>
            </button>
            <button id="sftp-btn-home" type="button" title="Saját (Home) könyvtár" class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
            </button>
            <button id="sftp-btn-refresh" type="button" title="Könyvtár frissítése" class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
            </button>
          </div>

          <div class="flex items-center gap-0.5">
            <button id="sftp-btn-upload" type="button" title="Fájl(ok) feltöltése" class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </button>
            <input id="sftp-upload-input" type="file" multiple class="hidden" />

            <button id="sftp-btn-download" type="button" title="Kijelölt fájl letöltése" disabled class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white disabled:opacity-35 transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>

            <button id="sftp-btn-new-file" type="button" title="Új szöveges fájl létrehozása" class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="12" y1="18" x2="12" y2="12" />
                <line x1="9" y1="15" x2="15" y2="15" />
              </svg>
            </button>

            <button id="sftp-btn-new-dir" type="button" title="Új mappa létrehozása" class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                <line x1="12" y1="11" x2="12" y2="17" />
                <line x1="9" y1="14" x2="15" y2="14" />
              </svg>
            </button>

            <button id="sftp-btn-rename" type="button" title="Kijelölt elem átnevezése" disabled class="p-1.5 rounded hover:bg-vscode-active text-vscode-text hover:text-white disabled:opacity-35 transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
              </svg>
            </button>

            <button id="sftp-btn-delete" type="button" title="Kijelölt elem törlése" disabled class="p-1.5 rounded hover:bg-vscode-active text-vscode-danger hover:text-red-400 disabled:opacity-35 transition-colors">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6" /><path d="M14 11v6" />
              </svg>
            </button>
          </div>
        </div>

        <!-- Útvonal-sáv -->
        <form id="sftp-path-form" class="px-2 py-1.5 border-b border-vscode-subtle flex items-center gap-1 bg-vscode-bg/40">
          <input
            id="sftp-path-input"
            type="text"
            spellcheck="false"
            placeholder="/home/..."
            class="flex-1 min-w-0 px-2 py-1 rounded bg-vscode-bg border border-vscode-border text-xs font-mono text-vscode-bright focus:outline-none focus:border-vscode-accent"
          />
          <button
            type="submit"
            title="Ugrás az útvonalra"
            class="px-2 py-1 rounded bg-vscode-active hover:bg-vscode-accent text-vscode-text hover:text-white text-xs font-mono transition-colors"
          >
            →
          </button>
        </form>

        <!-- Feltöltési állapotcsík -->
        <div id="sftp-upload-status" class="hidden px-3 py-1.5 bg-vscode-accent/20 border-b border-vscode-accent/40 text-[11px] text-vscode-bright items-center gap-2">
          <span class="w-2 h-2 rounded-full bg-vscode-accent animate-ping"></span>
          <span id="sftp-upload-status-text">Feltöltés folyamatban...</span>
        </div>

        <!-- Fájlfa lista (Drag & Drop célterület) -->
        <div id="sftp-list-container" class="flex-1 overflow-y-auto px-1 py-1 relative">
          <div id="sftp-drop-overlay" class="hidden absolute inset-1 z-20 rounded border-2 border-dashed border-vscode-accent bg-vscode-accent/15 items-center justify-center text-xs font-medium text-white pointer-events-none">
            Engedd el a fájlokat az SFTP feltöltéshez
          </div>
          <div id="sftp-entries" class="space-y-0.5"></div>
        </div>

        <!-- SFTP alsó infósáv -->
        <div class="h-6 px-2.5 border-t border-vscode-subtle text-[11px] text-vscode-muted flex items-center justify-between shrink-0">
          <span id="sftp-summary-label" class="truncate">0 elem</span>
          <span class="text-[10px] opacity-80">Dupla katt: megnyitás</span>
        </div>
      </div>

      <!-- ÁTMÉRETEZŐ ELVÁLASZTÓ -->
      <div id="sftp-resizer" class="w-1 bg-vscode-subtle hover:bg-vscode-accent cursor-col-resize shrink-0 transition-colors"></div>

      <!-- JOBB OLDALI MONACO EDITOR MUNKATERÜLET -->
      <div class="flex-1 flex flex-col min-w-0 bg-vscode-bg">
        <!-- Megnyitott fájlok fülsora + Mentés gomb -->
        <div class="h-8 bg-vscode-sidebar border-b border-vscode-subtle flex items-center justify-between px-2 gap-2 shrink-0">
          <div id="editor-tabs-container" class="flex items-center gap-1 overflow-x-auto py-1 flex-1 min-w-0">
            <!-- Dinamikus fájlfülek -->
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <button
              id="editor-btn-reload"
              type="button"
              disabled
              title="Aktív fájl újratöltése a szerverről"
              class="px-2 py-1 rounded text-xs flex items-center gap-1 hover:bg-vscode-active text-vscode-text hover:text-white disabled:opacity-35 transition-colors"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2" />
              </svg>
              <span class="hidden lg:inline">Újratöltés</span>
            </button>

            <button
              id="editor-btn-save"
              type="button"
              disabled
              title="Fájl mentése SFTP-n (Ctrl+S)"
              class="px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 bg-vscode-accent hover:bg-vscode-accentHover text-white disabled:opacity-35 transition-colors"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                <polyline points="17 21 17 13 7 13 7 21" />
                <polyline points="7 3 7 8 15 8" />
              </svg>
              <span>Mentés</span>
              <span class="text-[10px] opacity-80 font-mono hidden sm:inline">Ctrl+S</span>
            </button>
          </div>
        </div>

        <!-- Monaco Editor konténer -->
        <div class="flex-1 relative min-h-0 overflow-hidden">
          <div id="editor-empty-state" class="absolute inset-0 z-10 flex flex-col items-center justify-center text-vscode-muted gap-3 p-6 text-center bg-vscode-bg">
            <div class="w-12 h-12 rounded-lg bg-vscode-sidebar border border-vscode-border flex items-center justify-center text-vscode-accent">
              <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
            </div>
            <div>
              <p class="text-sm font-medium text-vscode-text">Nincs megnyitott szöveges fájl</p>
              <p class="text-xs text-vscode-muted mt-1 max-w-sm">
                Kattints duplán egy fájlra a bal oldali SFTP fájllistában a megnyitáshoz, vagy hozz létre új fájlt az eszköztárral.
              </p>
            </div>
          </div>

          <div id="editor-loading-overlay" class="hidden absolute inset-0 z-20 bg-vscode-bg/85 items-center justify-center gap-2 text-xs text-vscode-text">
            <span class="w-2.5 h-2.5 rounded-full bg-vscode-accent animate-ping"></span>
            <span id="editor-loading-text">Monaco Editor betöltése...</span>
          </div>

          <div id="monaco-mount" class="w-full h-full"></div>
        </div>

        <!-- Szerkesztő belső állapotsáv -->
        <div class="h-6 bg-vscode-sidebar border-t border-vscode-subtle px-3 flex items-center justify-between text-[11px] text-vscode-muted font-mono shrink-0 gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span id="editor-footer-path" class="truncate text-vscode-text">Nincs aktív fájl</span>
            <span id="editor-footer-dirty" class="hidden text-vscode-warning font-sans font-medium shrink-0">● Nem mentett</span>
          </div>

          <div class="flex items-center gap-3 shrink-0">
            <span id="editor-footer-cursor" class="hidden sm:inline">Sor 1, Oszl 1</span>
            <span id="editor-footer-meta" class="hidden md:inline">—</span>
            <select
              id="editor-language-select"
              disabled
              title="Szintaxiskiemelés nyelve"
              class="bg-vscode-bg border border-vscode-border rounded px-1.5 py-0.5 text-[11px] text-vscode-text focus:outline-none focus:border-vscode-accent disabled:opacity-40"
            >
              ${SUPPORTED_LANGUAGES.map(
                (lang) => `<option value="${lang.id}">${lang.label}</option>`
              ).join('')}
            </select>
          </div>
        </div>
      </div>
    </div>

    <!-- Rejtett letöltő iframe (streamelt letöltéshez oldalelhagyás nélkül) -->
    <iframe id="sftp-download-frame" title="SFTP letöltő" class="hidden"></iframe>

    <!-- Toast értesítések helye -->
    <div id="sftp-toast-container" class="fixed bottom-9 right-4 z-40 flex flex-col gap-2 max-w-sm pointer-events-none"></div>

    <!-- Egyedi VS Code Dark+ Modális dialógus -->
    <div id="sftp-modal-backdrop" class="hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-[1px] items-center justify-center p-4">
      <div class="w-full max-w-md bg-vscode-sidebar border border-vscode-border rounded-md shadow-2xl overflow-hidden">
        <div class="px-4 py-3 border-b border-vscode-subtle">
          <h3 id="sftp-modal-title" class="text-sm font-semibold text-vscode-bright">Művelet</h3>
        </div>
        <div class="p-4 space-y-3">
          <p id="sftp-modal-message" class="text-xs text-vscode-text leading-relaxed"></p>
          <input
            id="sftp-modal-input"
            type="text"
            spellcheck="false"
            class="hidden w-full px-3 py-1.5 rounded bg-vscode-bg border border-vscode-border text-vscode-bright text-xs font-mono focus:outline-none focus:border-vscode-accent"
          />
        </div>
        <div class="px-4 py-2.5 bg-vscode-bg/50 border-t border-vscode-subtle flex items-center justify-end gap-2">
          <button id="sftp-modal-cancel" type="button" class="px-3 py-1.5 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-text transition-colors">
            Mégse
          </button>
          <button id="sftp-modal-extra" type="button" class="hidden px-3 py-1.5 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-danger transition-colors">
            Elvetés
          </button>
          <button id="sftp-modal-confirm" type="button" class="px-3 py-1.5 rounded text-xs font-medium bg-vscode-accent hover:bg-vscode-accentHover text-white transition-colors">
            Rendben
          </button>
        </div>
      </div>
    </div>
  `;

  const els = {
    leftPane: document.getElementById('sftp-left-pane'),
    resizer: document.getElementById('sftp-resizer'),
    btnUp: document.getElementById('sftp-btn-up'),
    btnHome: document.getElementById('sftp-btn-home'),
    btnRefresh: document.getElementById('sftp-btn-refresh'),
    btnUpload: document.getElementById('sftp-btn-upload'),
    uploadInput: document.getElementById('sftp-upload-input'),
    btnDownload: document.getElementById('sftp-btn-download'),
    btnNewFile: document.getElementById('sftp-btn-new-file'),
    btnNewDir: document.getElementById('sftp-btn-new-dir'),
    btnRename: document.getElementById('sftp-btn-rename'),
    btnDelete: document.getElementById('sftp-btn-delete'),
    pathForm: document.getElementById('sftp-path-form'),
    pathInput: document.getElementById('sftp-path-input'),
    uploadStatus: document.getElementById('sftp-upload-status'),
    uploadStatusText: document.getElementById('sftp-upload-status-text'),
    listContainer: document.getElementById('sftp-list-container'),
    dropOverlay: document.getElementById('sftp-drop-overlay'),
    entries: document.getElementById('sftp-entries'),
    summaryLabel: document.getElementById('sftp-summary-label'),
    tabsContainer: document.getElementById('editor-tabs-container'),
    btnReload: document.getElementById('editor-btn-reload'),
    btnSave: document.getElementById('editor-btn-save'),
    emptyState: document.getElementById('editor-empty-state'),
    loadingOverlay: document.getElementById('editor-loading-overlay'),
    loadingText: document.getElementById('editor-loading-text'),
    monacoMount: document.getElementById('monaco-mount'),
    footerPath: document.getElementById('editor-footer-path'),
    footerDirty: document.getElementById('editor-footer-dirty'),
    footerCursor: document.getElementById('editor-footer-cursor'),
    footerMeta: document.getElementById('editor-footer-meta'),
    langSelect: document.getElementById('editor-language-select'),
    downloadFrame: document.getElementById('sftp-download-frame'),
    toastContainer: document.getElementById('sftp-toast-container'),
    modalBackdrop: document.getElementById('sftp-modal-backdrop'),
    modalTitle: document.getElementById('sftp-modal-title'),
    modalMessage: document.getElementById('sftp-modal-message'),
    modalInput: document.getElementById('sftp-modal-input'),
    modalCancel: document.getElementById('sftp-modal-cancel'),
    modalExtra: document.getElementById('sftp-modal-extra'),
    modalConfirm: document.getElementById('sftp-modal-confirm'),
  };

  const sftpState = {
    currentServer: null,
    currentPath: '',
    parentPath: null,
    homePath: '',
    items: [],
    selectedPath: null,
    serverLastPaths: new Map(),
    listRequestId: 0,
    pendingReloadOnActivate: true,
  };

  /** @type {Map<string, object>} */
  const openTabs = new Map();
  let activeTabId = null;
  let monacoEditor = null;

  // --- Toast értesítések ---

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    const borderClass =
      type === 'error'
        ? 'border-vscode-danger bg-vscode-sidebar text-vscode-bright'
        : type === 'success'
        ? 'border-vscode-success bg-vscode-sidebar text-vscode-bright'
        : 'border-vscode-accent bg-vscode-sidebar text-vscode-text';

    toast.className = `pointer-events-auto px-3.5 py-2.5 rounded shadow-xl border-l-4 border ${borderClass} text-xs flex items-start justify-between gap-3 transition-opacity duration-200`;
    toast.innerHTML = `<span class="leading-snug">${escapeHtml(message)}</span>`;
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('opacity-0');
      setTimeout(() => toast.remove(), 220);
    }, 4000);
  }

  // --- Modális dialógusok (prompt & confirm) ---

  function openModal({
    title,
    message,
    inputMode = false,
    defaultValue = '',
    confirmText = 'Rendben',
    danger = false,
    extraText = '',
  }) {
    return new Promise((resolve) => {
      els.modalTitle.textContent = title;
      els.modalMessage.textContent = message;

      if (inputMode) {
        els.modalInput.classList.remove('hidden');
        els.modalInput.value = defaultValue;
      } else {
        els.modalInput.classList.add('hidden');
        els.modalInput.value = '';
      }

      if (extraText) {
        els.modalExtra.textContent = extraText;
        els.modalExtra.classList.remove('hidden');
      } else {
        els.modalExtra.classList.add('hidden');
      }

      els.modalConfirm.textContent = confirmText;
      els.modalConfirm.className = danger
        ? 'px-3 py-1.5 rounded text-xs font-medium bg-vscode-danger hover:bg-red-500 text-white transition-colors'
        : 'px-3 py-1.5 rounded text-xs font-medium bg-vscode-accent hover:bg-vscode-accentHover text-white transition-colors';

      els.modalBackdrop.classList.remove('hidden');
      els.modalBackdrop.classList.add('flex');

      const cleanup = (result) => {
        els.modalBackdrop.classList.add('hidden');
        els.modalBackdrop.classList.remove('flex');
        els.modalConfirm.onclick = null;
        els.modalCancel.onclick = null;
        els.modalExtra.onclick = null;
        els.modalInput.onkeydown = null;
        window.removeEventListener('keydown', escHandler);
        resolve(result);
      };

      const escHandler = (e) => {
        if (e.key === 'Escape') {
          cleanup({ action: 'cancel', value: null });
        }
      };
      window.addEventListener('keydown', escHandler);

      els.modalCancel.onclick = () => cleanup({ action: 'cancel', value: null });
      els.modalExtra.onclick = () => cleanup({ action: 'extra', value: null });
      els.modalConfirm.onclick = () =>
        cleanup({
          action: 'confirm',
          value: inputMode ? els.modalInput.value.trim() : true,
        });

      if (inputMode) {
        els.modalInput.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            els.modalConfirm.click();
          }
        };
        setTimeout(() => {
          els.modalInput.focus();
          els.modalInput.select();
        }, 30);
      } else {
        setTimeout(() => els.modalConfirm.focus(), 30);
      }
    });
  }

  // --- API hívás segédfüggvény ---

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, options);
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
      throw new Error('A munkamenet lejárt.');
    }
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.detail || `HTTP hiba (${res.status})`);
    }
    return res.json();
  }

  // --- SFTP Fájlkezelő logika ---

  function getSelectedItem() {
    if (!sftpState.selectedPath) return null;
    return sftpState.items.find((i) => i.path === sftpState.selectedPath) || null;
  }

  function syncSftpToolbarButtons() {
    const selected = getSelectedItem();
    els.btnUp.disabled = !sftpState.parentPath;
    els.btnDownload.disabled = !selected || selected.type !== 'file';
    els.btnRename.disabled = !selected;
    els.btnDelete.disabled = !selected;
  }

  function renderSftpEntries() {
    els.entries.innerHTML = '';
    syncSftpToolbarButtons();

    const dirCount = sftpState.items.filter((i) => i.type === 'dir').length;
    const fileCount = sftpState.items.length - dirCount;
    els.summaryLabel.textContent = `${dirCount} mappa, ${fileCount} fájl`;

    // Szülőmappa ".." sor
    if (sftpState.parentPath) {
      const upRow = document.createElement('div');
      upRow.className =
        'px-2 py-1.5 rounded flex items-center gap-2 text-xs text-vscode-muted hover:text-white hover:bg-vscode-hover cursor-pointer';
      upRow.innerHTML = `
        <svg class="w-4 h-4 text-[#dcb67a] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 19V5" /><polyline points="5 12 12 5 19 12" />
        </svg>
        <span class="font-mono font-medium">..</span>
        <span class="text-[11px] opacity-60 ml-auto">Szülőmappa</span>
      `;
      upRow.addEventListener('dblclick', () => loadDirectory(sftpState.parentPath));
      upRow.addEventListener('click', () => loadDirectory(sftpState.parentPath));
      els.entries.appendChild(upRow);
    }

    if (sftpState.items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'py-8 text-center text-xs text-vscode-muted';
      empty.textContent = 'Ez a mappa üres.';
      els.entries.appendChild(empty);
      return;
    }

    for (const item of sftpState.items) {
      const isSelected = item.path === sftpState.selectedPath;
      const meta = getFileVisualMeta(item);

      const row = document.createElement('div');
      row.className = [
        'group px-2 py-1.5 rounded flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors',
        isSelected
          ? 'bg-vscode-active text-white'
          : 'text-vscode-text hover:bg-vscode-hover',
      ].join(' ');
      row.title = `${item.path}\nJogosultság: ${item.permissions} (${item.permissions_octal})\nMéret: ${formatBytes(item.size)}`;

      const iconHtml =
        item.type === 'dir'
          ? `<svg class="w-4 h-4 ${meta.colorClass} shrink-0" viewBox="0 0 24 24" fill="currentColor">
               <path d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
             </svg>`
          : `<span class="w-5 text-[10px] font-mono font-bold ${meta.colorClass} shrink-0 text-center">${escapeHtml(
              meta.badge
            )}</span>`;

      const symlinkBadge = item.is_symlink
        ? `<span class="text-[10px] font-mono ${
            item.broken_symlink ? 'text-vscode-danger' : 'text-vscode-accent'
          }" title="${
            item.broken_symlink ? 'Törött szimbolikus link' : 'Szimbolikus link'
          }">↪</span>`
        : '';

      const rightMetaText =
        item.type === 'dir' ? item.permissions_octal : formatBytes(item.size);

      row.innerHTML = `
        <div class="flex items-center gap-2 min-w-0 flex-1">
          ${iconHtml}
          <span class="truncate ${
            item.broken_symlink ? 'line-through text-vscode-danger' : ''
          }">${escapeHtml(item.name)}</span>
          ${symlinkBadge}
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-[10px] font-mono text-vscode-muted group-hover:hidden">${escapeHtml(
            rightMetaText
          )}</span>
          <button
            type="button"
            data-quick-open="true"
            title="${item.type === 'dir' ? 'Belépés a mappába' : 'Megnyitás a szerkesztőben'}"
            class="hidden group-hover:inline-flex px-1.5 py-0.5 rounded bg-vscode-sidebar hover:bg-vscode-accent text-[10px] text-vscode-text hover:text-white transition-colors"
          >
            ${item.type === 'dir' ? 'Belépés' : 'Szerkeszt'}
          </button>
        </div>
      `;

      row.addEventListener('click', () => {
        sftpState.selectedPath = item.path;
        renderSftpEntries();
      });

      row.addEventListener('dblclick', () => {
        if (item.type === 'dir') {
          loadDirectory(item.path);
        } else {
          openFileInEditor(item.path);
        }
      });

      const quickBtn = row.querySelector('[data-quick-open="true"]');
      if (quickBtn) {
        quickBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          sftpState.selectedPath = item.path;
          if (item.type === 'dir') {
            loadDirectory(item.path);
          } else {
            openFileInEditor(item.path);
          }
        });
      }

      els.entries.appendChild(row);
    }
  }

  async function loadDirectory(targetPath = null) {
    const server = appContext.getSelectedServer();
    if (!server) return;

    sftpState.currentServer = server;
    const reqId = ++sftpState.listRequestId;

    els.entries.innerHTML = `
      <div class="py-8 flex items-center justify-center gap-2 text-xs text-vscode-muted">
        <span class="w-2 h-2 rounded-full bg-vscode-accent animate-ping"></span>
        <span>Könyvtár betöltése...</span>
      </div>
    `;

    const query =
      targetPath && targetPath.trim()
        ? `?path=${encodeURIComponent(targetPath.trim())}`
        : '';

    try {
      const data = await apiFetch(
        `/api/sftp/${encodeURIComponent(server.id)}/list${query}`
      );
      if (reqId !== sftpState.listRequestId) return;

      sftpState.currentPath = data.path;
      sftpState.parentPath = data.parent_path;
      sftpState.homePath = data.home_path;
      sftpState.items = data.items || [];
      sftpState.serverLastPaths.set(server.id, data.path);

      if (!sftpState.items.some((i) => i.path === sftpState.selectedPath)) {
        sftpState.selectedPath = null;
      }

      els.pathInput.value = data.path;
      sftpState.pendingReloadOnActivate = false;
      renderSftpEntries();
    } catch (err) {
      if (reqId !== sftpState.listRequestId) return;
      els.entries.innerHTML = `
        <div class="p-4 text-xs text-vscode-danger text-center space-y-2">
          <p>${escapeHtml(err.message)}</p>
          <button id="sftp-retry-btn" type="button" class="px-2.5 py-1 rounded bg-vscode-active text-vscode-text hover:text-white">
            Újrapróbálás
          </button>
        </div>
      `;
      const retryBtn = document.getElementById('sftp-retry-btn');
      if (retryBtn) {
        retryBtn.onclick = () => loadDirectory(null);
      }
      showToast(err.message, 'error');
    }
  }

  // --- Monaco Editor inicializálás és fülkezelés ---

  async function getOrCreateMonacoInstance() {
    if (monacoEditor) {
      return monacoEditor;
    }

    els.loadingText.textContent = 'Monaco Editor betöltése...';
    els.loadingOverlay.classList.remove('hidden');
    els.loadingOverlay.classList.add('flex');

    try {
      const monaco = await ensureMonacoLoaded();
      if (!monacoEditor) {
        monacoEditor = monaco.editor.create(els.monacoMount, {
          theme: 'vs-dark',
          automaticLayout: true,
          fontSize: 13,
          fontFamily: '"JetBrains Mono", Consolas, "Courier New", monospace',
          minimap: { enabled: true },
          scrollBeyondLastLine: false,
          wordWrap: 'off',
          tabSize: 2,
          insertSpaces: true,
          renderWhitespace: 'selection',
          smoothScrolling: true,
        });

        // Ctrl+S / Cmd+S parancs regisztrálása a Monaco példányon belül
        monacoEditor.addCommand(
          monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
          () => {
            saveActiveTab();
          }
        );

        monacoEditor.onDidChangeCursorPosition((e) => {
          els.footerCursor.textContent = `Sor ${e.position.lineNumber}, Oszl ${e.position.column}`;
        });
      }
      return monacoEditor;
    } finally {
      els.loadingOverlay.classList.add('hidden');
      els.loadingOverlay.classList.remove('flex');
    }
  }

  function hasMultipleServersInTabs() {
    const serverIds = new Set();
    for (const tab of openTabs.values()) {
      serverIds.add(tab.serverId);
    }
    return serverIds.size > 1;
  }

  function syncEditorChrome() {
    const activeTab = activeTabId ? openTabs.get(activeTabId) : null;

    if (!activeTab) {
      els.emptyState.classList.remove('hidden');
      els.btnSave.disabled = true;
      els.btnReload.disabled = true;
      els.langSelect.disabled = true;
      els.footerPath.textContent = 'Nincs aktív fájl';
      els.footerDirty.classList.add('hidden');
      els.footerMeta.textContent = '—';
      return;
    }

    els.emptyState.classList.add('hidden');
    els.btnSave.disabled = activeTab.saving;
    els.btnReload.disabled = activeTab.saving;
    els.langSelect.disabled = false;
    els.langSelect.value = activeTab.language;

    els.footerPath.textContent = `${activeTab.serverName}:${activeTab.path}`;
    els.footerMeta.textContent = `${activeTab.permissions} • ${formatBytes(
      activeTab.size
    )}`;

    if (activeTab.dirty) {
      els.footerDirty.classList.remove('hidden');
    } else {
      els.footerDirty.classList.add('hidden');
    }
  }

  function renderEditorTabs() {
    els.tabsContainer.innerHTML = '';
    const showServerPrefix = hasMultipleServersInTabs();

    for (const tab of openTabs.values()) {
      const isActive = tab.id === activeTabId;

      const tabEl = document.createElement('div');
      tabEl.title = `${tab.serverName}:${tab.path}`;
      tabEl.className = [
        'group flex items-center gap-1.5 px-2.5 py-1 rounded text-xs cursor-pointer border transition-colors shrink-0',
        isActive
          ? 'bg-vscode-bg text-white border-vscode-border border-t-2 border-t-vscode-accent'
          : 'bg-vscode-tabinactive text-vscode-muted hover:text-vscode-text border-transparent hover:bg-vscode-hover',
      ].join(' ');

      const displayTitle = showServerPrefix
        ? `[${tab.serverName}] ${tab.name}`
        : tab.name;

      const labelSpan = document.createElement('span');
      labelSpan.className = 'font-mono text-[11px] truncate max-w-[200px]';
      labelSpan.textContent = displayTitle;

      const dirtyIndicator = document.createElement('span');
      dirtyIndicator.className = tab.dirty
        ? 'w-2 h-2 rounded-full bg-vscode-warning shrink-0'
        : 'hidden';
      dirtyIndicator.title = 'Nem mentett módosítások';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.title = 'Fül bezárása';
      closeBtn.className =
        'ml-0.5 p-0.5 rounded hover:bg-vscode-active text-vscode-muted hover:text-white transition-colors';
      closeBtn.innerHTML = `
        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      `;

      tabEl.addEventListener('click', () => activateTab(tab.id));
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        requestCloseTab(tab.id);
      });

      tabEl.appendChild(labelSpan);
      tabEl.appendChild(dirtyIndicator);
      tabEl.appendChild(closeBtn);
      els.tabsContainer.appendChild(tabEl);
    }

    syncEditorChrome();
  }

  function activateTab(tabId) {
    const nextTab = openTabs.get(tabId);
    if (!nextTab || !monacoEditor) return;

    if (activeTabId && activeTabId !== tabId) {
      const prevTab = openTabs.get(activeTabId);
      if (prevTab) {
        prevTab.viewState = monacoEditor.saveViewState();
      }
    }

    activeTabId = tabId;
    monacoEditor.setModel(nextTab.model);
    if (nextTab.viewState) {
      monacoEditor.restoreViewState(nextTab.viewState);
    }
    monacoEditor.focus();
    monacoEditor.layout();

    renderEditorTabs();
  }

  async function openFileInEditor(remotePath, forceReload = false) {
    const server = appContext.getSelectedServer();
    if (!server) return;

    const tabId = `${server.id}:${remotePath}`;
    if (openTabs.has(tabId) && !forceReload) {
      await getOrCreateMonacoInstance();
      activateTab(tabId);
      return;
    }

    let editor;
    try {
      editor = await getOrCreateMonacoInstance();
    } catch (err) {
      showToast(err.message, 'error');
      return;
    }

    els.loadingText.textContent = `Fájl megnyitása: ${basenamePosix(remotePath)}...`;
    els.loadingOverlay.classList.remove('hidden');
    els.loadingOverlay.classList.add('flex');

    try {
      const data = await apiFetch(
        `/api/sftp/${encodeURIComponent(server.id)}/file?path=${encodeURIComponent(
          remotePath
        )}`
      );

      const canonicalTabId = `${server.id}:${data.path}`;
      const lang = detectLanguage(data.name, data.content);

      if (openTabs.has(canonicalTabId)) {
        const existing = openTabs.get(canonicalTabId);
        existing.originalContent = data.content;
        existing.model.setValue(data.content);
        existing.dirty = false;
        existing.size = data.size;
        existing.permissions = data.permissions;
        existing.language = lang;
        window.monaco.editor.setModelLanguage(existing.model, lang);
        activateTab(canonicalTabId);
        return;
      }

      const model = window.monaco.editor.createModel(data.content, lang);
      const tabObj = {
        id: canonicalTabId,
        serverId: server.id,
        serverName: server.name,
        path: data.path,
        name: data.name,
        language: lang,
        permissions: data.permissions,
        size: data.size,
        originalContent: data.content,
        dirty: false,
        saving: false,
        model,
        viewState: null,
      };

      model.onDidChangeContent(() => {
        const isDirty = model.getValue() !== tabObj.originalContent;
        if (tabObj.dirty !== isDirty) {
          tabObj.dirty = isDirty;
          renderEditorTabs();
        }
      });

      openTabs.set(canonicalTabId, tabObj);
      activateTab(canonicalTabId);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      els.loadingOverlay.classList.add('hidden');
      els.loadingOverlay.classList.remove('flex');
    }
  }

  async function saveTab(tab) {
    if (!tab || tab.saving) return false;

    tab.saving = true;
    syncEditorChrome();

    const currentContent = tab.model.getValue();

    try {
      const res = await apiFetch(
        `/api/sftp/${encodeURIComponent(tab.serverId)}/file`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            path: tab.path,
            content: currentContent,
          }),
        }
      );

      tab.originalContent = currentContent;
      tab.dirty = false;
      tab.size = res.size;
      showToast(res.message || 'Fájl mentve.', 'success');

      // Ha ugyanannak a szervernek a mappáját nézzük, frissítsük a fájlméretet a listában
      const activeSrv = appContext.getSelectedServer();
      if (
        activeSrv &&
        activeSrv.id === tab.serverId &&
        tab.path.startsWith(`${sftpState.currentPath === '/' ? '' : sftpState.currentPath}/`)
      ) {
        loadDirectory(sftpState.currentPath);
      }
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    } finally {
      tab.saving = false;
      renderEditorTabs();
    }
  }

  async function saveActiveTab() {
    const activeTab = activeTabId ? openTabs.get(activeTabId) : null;
    if (!activeTab) return;
    await saveTab(activeTab);
  }

  function forceDisposeTab(tabId) {
    const tab = openTabs.get(tabId);
    if (!tab) return;

    if (monacoEditor && monacoEditor.getModel() === tab.model) {
      monacoEditor.setModel(null);
    }
    try {
      tab.model.dispose();
    } catch (_) {
      // Ignorálható
    }
    openTabs.delete(tabId);

    if (activeTabId === tabId) {
      const remaining = Array.from(openTabs.keys());
      activeTabId = remaining.length > 0 ? remaining[remaining.length - 1] : null;
      if (activeTabId) {
        activateTab(activeTabId);
      }
    }
    renderEditorTabs();
  }

  async function requestCloseTab(tabId) {
    const tab = openTabs.get(tabId);
    if (!tab) return;

    if (!tab.dirty) {
      forceDisposeTab(tabId);
      return;
    }

    const decision = await openModal({
      title: 'Nem mentett módosítások',
      message: `A(z) "${tab.name}" fájlban nem mentett módosítások vannak. Mit szeretnél tenni bezárás előtt?`,
      confirmText: 'Mentés és bezárás',
      extraText: 'Elvetés',
    });

    if (decision.action === 'confirm') {
      const saved = await saveTab(tab);
      if (saved) {
        forceDisposeTab(tabId);
      }
    } else if (decision.action === 'extra') {
      forceDisposeTab(tabId);
    }
  }

  // --- SFTP Fájlműveletek (Feltöltés, Letöltés, Új fájl, Új mappa, Átnevezés, Törlés) ---

  async function uploadFiles(fileList) {
    const server = appContext.getSelectedServer();
    if (!server || !fileList || fileList.length === 0) return;

    const targetDir = sftpState.currentPath || '.';
    const formData = new FormData();
    formData.append('directory', targetDir);
    for (const f of fileList) {
      formData.append('files', f);
    }

    els.uploadStatusText.textContent = `${fileList.length} fájl feltöltése...`;
    els.uploadStatus.classList.remove('hidden');
    els.uploadStatus.classList.add('flex');

    try {
      const res = await apiFetch(
        `/api/sftp/${encodeURIComponent(server.id)}/upload`,
        {
          method: 'POST',
          body: formData,
        }
      );
      showToast(res.message || 'Feltöltés kész.', 'success');
      await loadDirectory(sftpState.currentPath);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      els.uploadStatus.classList.add('hidden');
      els.uploadStatus.classList.remove('flex');
      els.uploadInput.value = '';
    }
  }

  function downloadSelectedFile() {
    const server = appContext.getSelectedServer();
    const item = getSelectedItem();
    if (!server || !item || item.type !== 'file') return;

    const url = `/api/sftp/${encodeURIComponent(
      server.id
    )}/download?path=${encodeURIComponent(item.path)}&_t=${Date.now()}`;

    els.downloadFrame.onload = () => {
      try {
        const raw = els.downloadFrame.contentDocument?.body?.textContent?.trim();
        if (raw && raw.startsWith('{')) {
          const parsed = JSON.parse(raw);
          if (parsed.detail) {
            showToast(parsed.detail, 'error');
          }
        }
      } catch (_) {
        // Sikeres bináris streamnél nem fut JSON hibaágra
      }
    };
    els.downloadFrame.src = url;
  }

  async function handleNewFile() {
    const server = appContext.getSelectedServer();
    if (!server || !sftpState.currentPath) return;

    const modal = await openModal({
      title: 'Új szöveges fájl létrehozása',
      message: `Mappa: ${sftpState.currentPath}`,
      inputMode: true,
      defaultValue: 'uj_fajl.txt',
      confirmText: 'Létrehozás',
    });

    if (modal.action !== 'confirm' || !modal.value) return;
    if (modal.value.includes('/')) {
      showToast('A fájlnév nem tartalmazhat "/" karaktert.', 'error');
      return;
    }

    if (sftpState.items.some((i) => i.name === modal.value)) {
      showToast('Ezen a néven már létezik fájl vagy mappa.', 'error');
      return;
    }

    const newFilePath = joinPosix(sftpState.currentPath, modal.value);

    try {
      await apiFetch(`/api/sftp/${encodeURIComponent(server.id)}/file`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: newFilePath, content: '' }),
      });
      sftpState.selectedPath = newFilePath;
      await loadDirectory(sftpState.currentPath);
      await openFileInEditor(newFilePath);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleNewDir() {
    const server = appContext.getSelectedServer();
    if (!server || !sftpState.currentPath) return;

    const modal = await openModal({
      title: 'Új mappa létrehozása',
      message: `Szülőmappa: ${sftpState.currentPath}`,
      inputMode: true,
      defaultValue: 'uj-mappa',
      confirmText: 'Létrehozás',
    });

    if (modal.action !== 'confirm' || !modal.value) return;

    const newDirPath = joinPosix(sftpState.currentPath, modal.value);

    try {
      const res = await apiFetch(
        `/api/sftp/${encodeURIComponent(server.id)}/mkdir`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: newDirPath, parents: false }),
        }
      );
      showToast(res.message, 'success');
      sftpState.selectedPath = res.path;
      await loadDirectory(sftpState.currentPath);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleRename() {
    const server = appContext.getSelectedServer();
    const item = getSelectedItem();
    if (!server || !item) return;

    const modal = await openModal({
      title: 'Elem átnevezése',
      message: `Jelenlegi név: ${item.name}`,
      inputMode: true,
      defaultValue: item.name,
      confirmText: 'Átnevezés',
    });

    if (modal.action !== 'confirm' || !modal.value || modal.value === item.name) {
      return;
    }

    try {
      const res = await apiFetch(
        `/api/sftp/${encodeURIComponent(server.id)}/rename`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            old_path: item.path,
            new_path: modal.value,
          }),
        }
      );

      // Ha a fájl (vagy mappabeli fájl) nyitva volt egy fülön, frissítsük az útvonalát
      for (const [oldTabId, tab] of Array.from(openTabs.entries())) {
        if (tab.serverId !== server.id) continue;
        if (tab.path === item.path) {
          openTabs.delete(oldTabId);
          tab.path = res.path;
          tab.name = basenamePosix(res.path);
          tab.id = `${server.id}:${res.path}`;
          tab.language = detectLanguage(tab.name, tab.model.getValue());
          if (window.monaco) {
            window.monaco.editor.setModelLanguage(tab.model, tab.language);
          }
          openTabs.set(tab.id, tab);
          if (activeTabId === oldTabId) activeTabId = tab.id;
        } else if (tab.path.startsWith(`${item.path}/`)) {
          const suffix = tab.path.slice(item.path.length);
          const updatedPath = `${res.path}${suffix}`;
          openTabs.delete(oldTabId);
          tab.path = updatedPath;
          tab.id = `${server.id}:${updatedPath}`;
          openTabs.set(tab.id, tab);
          if (activeTabId === oldTabId) activeTabId = tab.id;
        }
      }

      renderEditorTabs();
      sftpState.selectedPath = res.path;
      showToast(res.message, 'success');
      await loadDirectory(sftpState.currentPath);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleDelete() {
    const server = appContext.getSelectedServer();
    const item = getSelectedItem();
    if (!server || !item) return;

    const typeLabel = item.type === 'dir' ? 'mappát (és teljes tartalmát)' : 'fájlt';
    const modal = await openModal({
      title: 'Törlés megerősítése',
      message: `Biztosan véglegesen törölni szeretnéd a következő ${typeLabel}: "${item.name}"?`,
      confirmText: 'Törlés',
      danger: true,
    });

    if (modal.action !== 'confirm') return;

    try {
      const res = await apiFetch(
        `/api/sftp/${encodeURIComponent(
          server.id
        )}/item?path=${encodeURIComponent(item.path)}&recursive=true`,
        { method: 'DELETE' }
      );

      // Törölt fájlok nyitott szerkesztőfüleinek bezárása
      for (const [tabId, tab] of Array.from(openTabs.entries())) {
        if (
          tab.serverId === server.id &&
          (tab.path === item.path || tab.path.startsWith(`${item.path}/`))
        ) {
          forceDisposeTab(tabId);
        }
      }

      sftpState.selectedPath = null;
      showToast(res.message, 'success');
      await loadDirectory(sftpState.currentPath);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // --- Eseménykezelők regisztrálása ---

  els.btnUp.addEventListener('click', () => {
    if (sftpState.parentPath) {
      loadDirectory(sftpState.parentPath);
    }
  });

  els.btnHome.addEventListener('click', () => {
    loadDirectory(sftpState.homePath || '~');
  });

  els.btnRefresh.addEventListener('click', () => {
    loadDirectory(sftpState.currentPath || null);
  });

  els.pathForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loadDirectory(els.pathInput.value);
  });

  els.btnUpload.addEventListener('click', () => els.uploadInput.click());
  els.uploadInput.addEventListener('change', () => {
    if (els.uploadInput.files?.length) {
      uploadFiles(els.uploadInput.files);
    }
  });

  els.btnDownload.addEventListener('click', downloadSelectedFile);
  els.btnNewFile.addEventListener('click', handleNewFile);
  els.btnNewDir.addEventListener('click', handleNewDir);
  els.btnRename.addEventListener('click', handleRename);
  els.btnDelete.addEventListener('click', handleDelete);

  els.btnSave.addEventListener('click', saveActiveTab);

  els.btnReload.addEventListener('click', async () => {
    const activeTab = activeTabId ? openTabs.get(activeTabId) : null;
    if (!activeTab) return;

    if (activeTab.dirty) {
      const confirmReload = await openModal({
        title: 'Újratöltés megerősítése',
        message: 'A nem mentett módosítások el fognak veszni. Biztosan újratöltöd a fájlt a szerverről?',
        confirmText: 'Újratöltés',
        danger: true,
      });
      if (confirmReload.action !== 'confirm') return;
    }

    await openFileInEditor(activeTab.path, true);
  });

  els.langSelect.addEventListener('change', () => {
    const activeTab = activeTabId ? openTabs.get(activeTabId) : null;
    if (!activeTab || !window.monaco) return;
    activeTab.language = els.langSelect.value;
    window.monaco.editor.setModelLanguage(activeTab.model, activeTab.language);
  });

  // Drag & Drop fájlfeltöltés a fájllistára
  let dragDepth = 0;
  els.listContainer.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth += 1;
    els.dropOverlay.classList.remove('hidden');
    els.dropOverlay.classList.add('flex');
  });

  els.listContainer.addEventListener('dragover', (e) => {
    e.preventDefault();
  });

  els.listContainer.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      els.dropOverlay.classList.add('hidden');
      els.dropOverlay.classList.remove('flex');
    }
  });

  els.listContainer.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.classList.add('hidden');
    els.dropOverlay.classList.remove('flex');
    if (e.dataTransfer?.files?.length) {
      uploadFiles(e.dataTransfer.files);
    }
  });

  // Bal oldali SFTP sáv szélességének átméretezése
  els.resizer.addEventListener('mousedown', (startEvt) => {
    startEvt.preventDefault();
    const startX = startEvt.clientX;
    const startWidth = els.leftPane.getBoundingClientRect().width;

    const onMouseMove = (moveEvt) => {
      const nextWidth = Math.min(
        620,
        Math.max(230, startWidth + (moveEvt.clientX - startX))
      );
      els.leftPane.style.width = `${nextWidth}px`;
      if (monacoEditor) monacoEditor.layout();
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (monacoEditor) monacoEditor.layout();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  });

  // Globális Ctrl+S elkapása akkor is, ha a fókusz az SFTP fán vagy a füleken van
  window.addEventListener('keydown', (e) => {
    if (!appContext.isModuleActive || !appContext.isModuleActive()) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      saveActiveTab();
    }
  });

  // Nem mentett módosítás figyelmeztetés böngészőfül bezárásakor
  window.addEventListener('beforeunload', (e) => {
    for (const tab of openTabs.values()) {
      if (tab.dirty) {
        e.preventDefault();
        e.returnValue = '';
        return;
      }
    }
  });

  // --- Alkalmazásszintű események (szerverváltás, modulváltás, kilépés) ---

  window.addEventListener('pocok:server-selected', (e) => {
    const server = e.detail?.server;
    if (!server) return;

    const rememberedPath = sftpState.serverLastPaths.get(server.id) || null;
    if (appContext.isModuleActive && appContext.isModuleActive()) {
      loadDirectory(rememberedPath);
    } else {
      sftpState.currentServer = server;
      sftpState.pendingReloadOnActivate = true;
    }
  });

  window.addEventListener('pocok:module-activated', (e) => {
    if (e.detail?.moduleId !== 'editor-sftp') return;

    getOrCreateMonacoInstance().then((editor) => {
      requestAnimationFrame(() => editor.layout());
    }).catch((err) => showToast(err.message, 'error'));

    const server = appContext.getSelectedServer();
    if (
      server &&
      (sftpState.pendingReloadOnActivate ||
        !sftpState.currentServer ||
        sftpState.currentServer.id !== server.id)
    ) {
      const rememberedPath = sftpState.serverLastPaths.get(server.id) || null;
      loadDirectory(rememberedPath);
    }
  });

  window.addEventListener('pocok:layout-resized', () => {
    if (monacoEditor && appContext.isModuleActive && appContext.isModuleActive()) {
      requestAnimationFrame(() => monacoEditor.layout());
    }
  });

  window.addEventListener('pocok:logged-out', () => {
    for (const tabId of Array.from(openTabs.keys())) {
      forceDisposeTab(tabId);
    }
    sftpState.items = [];
    sftpState.currentPath = '';
    sftpState.parentPath = null;
    sftpState.selectedPath = null;
    sftpState.serverLastPaths.clear();
    sftpState.pendingReloadOnActivate = true;
    els.entries.innerHTML = '';
    els.pathInput.value = '';
  });
}