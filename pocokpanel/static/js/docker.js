const ANSI_COLOR_MAP = {
  30: '#666666',
  31: '#f14c4c',
  32: '#23d18b',
  33: '#e5e510',
  34: '#3b8eea',
  35: '#d670d6',
  36: '#29b8db',
  37: '#e5e5e5',
  90: '#858585',
  91: '#ff6b6b',
  92: '#4dffb8',
  93: '#fff066',
  94: '#6bb5ff',
  95: '#f094f0',
  96: '#63e2ff',
  97: '#ffffff',
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripAnsiCodes(str) {
  return String(str ?? '').replace(
    // eslint-disable-next-line no-control-regex
    /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g,
    ''
  );
}

function renderAnsiToSafeHtml(rawText) {
  // Először teljes HTML escape (100% XSS védelem), majd az SGR színkódok átalakítása
  let safe = escapeHtml(rawText);

  // Nem-szín (kurzor, képernyőtörlés, OSC) escape szekvenciák eltávolítása
  // eslint-disable-next-line no-control-regex
  safe = safe.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[A-LN-Za-ln-z]/g, '');

  let openSpanCount = 0;
  // eslint-disable-next-line no-control-regex
  safe = safe.replace(/\x1b\[([0-9;]*)m/g, (_match, codesStr) => {
    const codes = codesStr
      ? codesStr.split(';').map((n) => parseInt(n, 10))
      : [0];

    let out = '';
    for (const code of codes) {
      if (code === 0 || Number.isNaN(code)) {
        while (openSpanCount > 0) {
          out += '</span>';
          openSpanCount -= 1;
        }
      } else if (code === 1) {
        out += '<span class="font-semibold">';
        openSpanCount += 1;
      } else if (ANSI_COLOR_MAP[code]) {
        out += `<span style="color:${ANSI_COLOR_MAP[code]}">`;
        openSpanCount += 1;
      }
    }
    return out;
  });

  while (openSpanCount > 0) {
    safe += '</span>';
    openSpanCount -= 1;
  }

  return safe;
}

function formatPortsBadges(portsRaw) {
  if (!portsRaw) {
    return '<span class="text-vscode-muted">—</span>';
  }
  const segments = portsRaw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Az IPv6 ":::" duplikátumok összevonása az olvashatóbb táblázatért
  const compact = [];
  for (const seg of segments) {
    const normalized = seg.replace(/^:::/, '0.0.0.0:');
    if (!compact.includes(normalized) && !compact.includes(seg)) {
      compact.push(seg);
    }
  }

  return compact
    .slice(0, 5)
    .map(
      (p) =>
        `<span class="inline-block font-mono text-[11px] bg-vscode-bg border border-vscode-border/80 rounded px-1.5 py-0.5 mr-1 mb-1 text-vscode-text">${escapeHtml(
          p
        )}</span>`
    )
    .join('') +
    (compact.length > 5
      ? `<span class="text-[11px] text-vscode-muted font-mono">+${
          compact.length - 5
        }</span>`
      : '');
}

function getStateVisual(state) {
  const s = String(state || '').toLowerCase();
  if (s === 'running') {
    return {
      dotClass: 'bg-vscode-success',
      pillClass:
        'bg-vscode-success/15 text-vscode-success border-vscode-success/30',
      label: 'running',
    };
  }
  if (s === 'restarting' || s === 'paused' || s === 'created') {
    return {
      dotClass: 'bg-vscode-warning',
      pillClass:
        'bg-vscode-warning/15 text-vscode-warning border-vscode-warning/30',
      label: s,
    };
  }
  return {
    dotClass: 'bg-vscode-danger',
    pillClass: 'bg-vscode-danger/15 text-vscode-danger border-vscode-danger/30',
    label: s || 'exited',
  };
}

export function initDockerModule(appContext) {
  const rootSection = document.getElementById('module-view-docker');
  if (!rootSection) {
    console.error('A #module-view-docker konténer nem található.');
    return;
  }

  const wasHidden = rootSection.classList.contains('hidden');
  rootSection.className = `${
    wasHidden ? 'hidden' : 'flex'
  } h-full w-full flex-col overflow-hidden bg-vscode-bg relative select-none`;

  rootSection.innerHTML = `
    <div class="flex-1 flex flex-col min-h-0 max-w-7xl w-full mx-auto p-4 md:p-6 gap-4">
      <!-- Felső vezérlő és összesítő sáv -->
      <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded bg-vscode-accent/15 border border-vscode-accent/40 flex items-center justify-center text-vscode-accent shrink-0">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            </svg>
          </div>
          <div class="min-w-0">
            <h2 id="docker-server-title" class="text-sm font-semibold text-vscode-bright truncate">Docker Konténerek</h2>
            <div class="flex items-center gap-2 mt-0.5 text-[11px] font-mono">
              <span id="docker-count-all" class="text-vscode-muted">Összes: 0</span>
              <span class="text-vscode-border">•</span>
              <span id="docker-count-running" class="text-vscode-success">Futó: 0</span>
              <span class="text-vscode-border">•</span>
              <span id="docker-count-stopped" class="text-vscode-danger">Leállított: 0</span>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <input
            id="docker-search-input"
            type="text"
            spellcheck="false"
            placeholder="Szűrés (név, image, port)..."
            class="px-2.5 py-1 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright placeholder-vscode-muted focus:outline-none focus:border-vscode-accent w-48 sm:w-56"
          />

          <select
            id="docker-state-filter"
            class="px-2 py-1 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-text focus:outline-none focus:border-vscode-accent"
          >
            <option value="all">Minden állapot</option>
            <option value="running">Csak futó</option>
            <option value="stopped">Csak leállított</option>
          </select>

          <button
            id="docker-btn-refresh"
            type="button"
            class="px-3 py-1 rounded text-xs font-medium bg-vscode-accent hover:bg-vscode-accentHover text-white flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            <svg id="docker-refresh-icon" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            <span>Frissítés</span>
          </button>
        </div>
      </div>

      <!-- Hiba / Figyelmeztető kártya (pl. ha nincs Docker telepítve) -->
      <div id="docker-notice-box" class="hidden bg-vscode-sidebar border border-vscode-border rounded-md p-6 text-center space-y-2 shrink-0">
        <div class="w-10 h-10 rounded-full bg-vscode-bg border border-vscode-border mx-auto flex items-center justify-center text-vscode-warning">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>
        <h3 id="docker-notice-title" class="text-sm font-semibold text-vscode-bright">Docker információ</h3>
        <p id="docker-notice-text" class="text-xs text-vscode-muted max-w-md mx-auto leading-relaxed"></p>
      </div>

      <!-- Konténer táblázat konténer -->
      <div id="docker-table-wrap" class="flex-1 min-h-0 bg-vscode-sidebar border border-vscode-subtle rounded-md overflow-auto">
        <table class="w-full text-left border-collapse">
          <thead class="sticky top-0 z-10 bg-vscode-titlebar border-b border-vscode-subtle text-[11px] uppercase tracking-wider text-vscode-muted">
            <tr>
              <th class="py-2.5 px-3 font-semibold">Állapot</th>
              <th class="py-2.5 px-3 font-semibold">Konténer / ID</th>
              <th class="py-2.5 px-3 font-semibold">Image</th>
              <th class="py-2.5 px-3 font-semibold">Portok</th>
              <th class="py-2.5 px-3 font-semibold text-right">Műveletek</th>
            </tr>
          </thead>
          <tbody id="docker-tbody" class="divide-y divide-vscode-subtle/70 text-xs">
            <!-- JS tölti be a sorokat -->
          </tbody>
        </table>
      </div>
    </div>

    <!-- SÖTÉT LOGOK MODAL ABLAK -->
    <div
      id="docker-logs-modal"
      class="hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-[1px] items-center justify-center p-3 sm:p-6"
    >
      <div class="w-full max-w-5xl h-[82vh] bg-vscode-sidebar border border-vscode-border rounded-md shadow-2xl flex flex-col overflow-hidden">
        <!-- Modal fejléc -->
        <div class="px-4 py-2.5 bg-vscode-titlebar border-b border-vscode-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            <svg class="w-4 h-4 text-vscode-accent shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="4 17 10 11 4 5" />
              <line x1="12" y1="19" x2="20" y2="19" />
            </svg>
            <h3 id="docker-logs-title" class="text-xs sm:text-sm font-semibold font-mono text-vscode-bright truncate">
              Konténer logok
            </h3>
            <span class="text-[11px] font-mono text-vscode-muted bg-vscode-bg px-1.5 py-0.5 rounded border border-vscode-border">
              utolsó 100 sor
            </span>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <button
              id="docker-logs-btn-copy"
              type="button"
              class="px-2.5 py-1 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-text hover:text-white transition-colors"
            >
              Másolás
            </button>
            <button
              id="docker-logs-btn-refresh"
              type="button"
              class="px-2.5 py-1 rounded text-xs bg-vscode-accent hover:bg-vscode-accentHover text-white font-medium flex items-center gap-1 transition-colors disabled:opacity-50"
            >
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
              <span>Frissítés</span>
            </button>
            <button
              id="docker-logs-btn-close"
              type="button"
              class="px-2.5 py-1 rounded text-xs bg-vscode-active hover:bg-vscode-danger text-vscode-text hover:text-white transition-colors"
            >
              Bezárás
            </button>
          </div>
        </div>

        <!-- Log tartalom (automatikusan alulra görgetve) -->
        <div
          id="docker-logs-scroll"
          class="flex-1 overflow-auto bg-[#181818] p-4 font-mono text-xs leading-relaxed text-vscode-text select-text"
        >
          <pre id="docker-logs-pre" class="whitespace-pre-wrap break-words"></pre>
        </div>
      </div>
    </div>

    <!-- Toast értesítések -->
    <div id="docker-toast-container" class="fixed bottom-9 right-4 z-40 flex flex-col gap-2 max-w-sm pointer-events-none"></div>
  `;

  const els = {
    serverTitle: document.getElementById('docker-server-title'),
    countAll: document.getElementById('docker-count-all'),
    countRunning: document.getElementById('docker-count-running'),
    countStopped: document.getElementById('docker-count-stopped'),
    searchInput: document.getElementById('docker-search-input'),
    stateFilter: document.getElementById('docker-state-filter'),
    btnRefresh: document.getElementById('docker-btn-refresh'),
    refreshIcon: document.getElementById('docker-refresh-icon'),
    noticeBox: document.getElementById('docker-notice-box'),
    noticeTitle: document.getElementById('docker-notice-title'),
    noticeText: document.getElementById('docker-notice-text'),
    tableWrap: document.getElementById('docker-table-wrap'),
    tbody: document.getElementById('docker-tbody'),
    logsModal: document.getElementById('docker-logs-modal'),
    logsTitle: document.getElementById('docker-logs-title'),
    logsBtnCopy: document.getElementById('docker-logs-btn-copy'),
    logsBtnRefresh: document.getElementById('docker-logs-btn-refresh'),
    logsBtnClose: document.getElementById('docker-logs-btn-close'),
    logsScroll: document.getElementById('docker-logs-scroll'),
    logsPre: document.getElementById('docker-logs-pre'),
    toastContainer: document.getElementById('docker-toast-container'),
  };

  const dockerState = {
    loadedServerId: null,
    containers: [],
    loadingList: false,
    pendingActions: new Set(), // containerName -> folyamatban lévő start/stop/restart
    requestSeq: 0,
    needsReload: true,
    activeLogTarget: null, // { serverId, serverName, containerName }
    rawActiveLogs: '',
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
    toast.textContent = message;
    els.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('opacity-0');
      setTimeout(() => toast.remove(), 220);
    }, 3800);
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, options);
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
      throw new Error('A munkamenet lejárt.');
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || `HTTP hiba (${res.status})`);
    }
    return res.json();
  }

  function updateCounters(list) {
    const total = list.length;
    const running = list.filter((c) => c.state === 'running').length;
    const stopped = total - running;
    els.countAll.textContent = `Összes: ${total}`;
    els.countRunning.textContent = `Futó: ${running}`;
    els.countStopped.textContent = `Leállított: ${stopped}`;
  }

  function renderContainersTable() {
    const query = els.searchInput.value.trim().toLowerCase();
    const stateMode = els.stateFilter.value;

    const filtered = dockerState.containers.filter((c) => {
      if (stateMode === 'running' && c.state !== 'running') return false;
      if (stateMode === 'stopped' && c.state === 'running') return false;
      if (!query) return true;
      return (
        c.name.toLowerCase().includes(query) ||
        c.id.toLowerCase().includes(query) ||
        c.image.toLowerCase().includes(query) ||
        c.ports.toLowerCase().includes(query)
      );
    });

    els.tbody.innerHTML = '';

    if (filtered.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td colspan="5" class="py-10 text-center text-xs text-vscode-muted">
          ${
            dockerState.containers.length === 0
              ? 'Nincs egyetlen Docker konténer sem ezen a szerveren.'
              : 'Nincs a szűrésnek megfelelő konténer.'
          }
        </td>
      `;
      els.tbody.appendChild(tr);
      return;
    }

    for (const item of filtered) {
      const vis = getStateVisual(item.state);
      const isBusy = dockerState.pendingActions.has(item.name);
      const isRunning = item.state === 'running';

      const tr = document.createElement('tr');
      tr.className = 'hover:bg-vscode-hover/70 transition-colors';

      tr.innerHTML = `
        <td class="py-2.5 px-3 align-middle whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono font-medium ${
            vis.pillClass
          }">
            <span class="w-1.5 h-1.5 rounded-full ${vis.dotClass}"></span>
            <span>${escapeHtml(vis.label)}</span>
          </div>
          <div class="text-[11px] text-vscode-muted mt-1">${escapeHtml(
            item.status
          )}</div>
        </td>

        <td class="py-2.5 px-3 align-middle">
          <div class="font-semibold text-vscode-bright font-mono">${escapeHtml(
            item.name
          )}</div>
          <div class="text-[11px] text-vscode-muted font-mono mt-0.5">${escapeHtml(
            item.id
          )}</div>
        </td>

        <td class="py-2.5 px-3 align-middle font-mono text-[11px] text-vscode-text">
          <span class="bg-vscode-bg px-2 py-0.5 rounded border border-vscode-subtle">${escapeHtml(
            item.image
          )}</span>
        </td>

        <td class="py-2.5 px-3 align-middle max-w-xs">
          ${formatPortsBadges(item.ports)}
        </td>

        <td class="py-2.5 px-3 align-middle text-right whitespace-nowrap">
          <div class="inline-flex items-center justify-end gap-1">
            <button
              type="button"
              data-action="start"
              ${isBusy || isRunning ? 'disabled' : ''}
              title="Konténer indítása"
              class="px-2 py-1 rounded text-[11px] font-medium bg-vscode-success/15 hover:bg-vscode-success/30 text-vscode-success border border-vscode-success/30 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              Start
            </button>

            <button
              type="button"
              data-action="stop"
              ${isBusy || !isRunning ? 'disabled' : ''}
              title="Konténer leállítása"
              class="px-2 py-1 rounded text-[11px] font-medium bg-vscode-danger/15 hover:bg-vscode-danger/30 text-vscode-danger border border-vscode-danger/30 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              Stop
            </button>

            <button
              type="button"
              data-action="restart"
              ${isBusy ? 'disabled' : ''}
              title="Konténer újraindítása"
              class="px-2 py-1 rounded text-[11px] font-medium bg-vscode-active hover:bg-vscode-hover text-vscode-bright border border-vscode-border disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              ${isBusy ? 'Folyamatban...' : 'Restart'}
            </button>

            <button
              type="button"
              data-action="logs"
              title="Utolsó 100 sor log megtekintése"
              class="px-2.5 py-1 rounded text-[11px] font-medium bg-vscode-bg hover:bg-vscode-accent text-vscode-text hover:text-white border border-vscode-border transition-colors"
            >
              Logok
            </button>
          </div>
        </td>
      `;

      tr.querySelector('[data-action="start"]').addEventListener('click', () =>
        runContainerAction('start', item.name)
      );
      tr.querySelector('[data-action="stop"]').addEventListener('click', () =>
        runContainerAction('stop', item.name)
      );
      tr.querySelector('[data-action="restart"]').addEventListener('click', () =>
        runContainerAction('restart', item.name)
      );
      tr.querySelector('[data-action="logs"]').addEventListener('click', () =>
        openLogsModal(item.name)
      );

      els.tbody.appendChild(tr);
    }
  }

  async function loadContainers() {
    const server = appContext.getSelectedServer();
    if (!server) return;

    const seq = ++dockerState.requestSeq;
    dockerState.loadingList = true;
    els.btnRefresh.disabled = true;
    els.refreshIcon.classList.add('animate-spin');
    els.serverTitle.textContent = `${server.name} — Docker Konténerek`;

    if (dockerState.loadedServerId !== server.id) {
      els.tbody.innerHTML = `
        <tr>
          <td colspan="5" class="py-10 text-center text-xs text-vscode-muted">
            Konténerek lekérdezése (${escapeHtml(server.name)})...
          </td>
        </tr>
      `;
    }

    try {
      const data = await apiFetch(
        `/api/docker/containers?server_id=${encodeURIComponent(server.id)}`
      );
      if (seq !== dockerState.requestSeq) return;

      dockerState.loadedServerId = server.id;
      dockerState.needsReload = false;

      if (!data.docker_installed || !data.docker_running) {
        dockerState.containers = [];
        updateCounters([]);
        els.tableWrap.classList.add('hidden');
        els.noticeBox.classList.remove('hidden');
        els.noticeTitle.textContent = !data.docker_installed
          ? 'A Docker nincs telepítve'
          : data.permission_denied
          ? 'Docker jogosultsági hiba'
          : 'A Docker démon nem fut';
        els.noticeText.textContent =
          data.notice || 'A Docker szolgáltatás nem érhető el ezen a szerveren.';
        return;
      }

      els.noticeBox.classList.add('hidden');
      els.tableWrap.classList.remove('hidden');

      dockerState.containers = data.containers || [];
      updateCounters(dockerState.containers);
      renderContainersTable();
    } catch (err) {
      if (seq !== dockerState.requestSeq) return;
      els.tableWrap.classList.add('hidden');
      els.noticeBox.classList.remove('hidden');
      els.noticeTitle.textContent = 'Nem sikerült lekérdezni a Docker állapotát';
      els.noticeText.textContent = err.message;
      showToast(err.message, 'error');
    } finally {
      if (seq === dockerState.requestSeq) {
        dockerState.loadingList = false;
        els.btnRefresh.disabled = false;
        els.refreshIcon.classList.remove('animate-spin');
      }
    }
  }

  async function runContainerAction(action, containerName) {
    const server = appContext.getSelectedServer();
    if (!server) return;

    dockerState.pendingActions.add(containerName);
    renderContainersTable();

    try {
      const res = await apiFetch(`/api/docker/${encodeURIComponent(action)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          server_id: server.id,
          container: containerName,
        }),
      });
      showToast(res.message || 'Sikeres Docker művelet.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      dockerState.pendingActions.delete(containerName);
      await loadContainers();
    }
  }

  // --- Logok Modal kezelés ---

  function scrollLogsToBottom() {
    requestAnimationFrame(() => {
      els.logsScroll.scrollTop = els.logsScroll.scrollHeight;
    });
  }

  async function fetchActiveLogs() {
    const target = dockerState.activeLogTarget;
    if (!target) return;

    els.logsBtnRefresh.disabled = true;
    els.logsPre.innerHTML =
      '<span class="text-vscode-muted">Logok betöltése...</span>';

    try {
      const data = await apiFetch(
        `/api/docker/logs?server_id=${encodeURIComponent(
          target.serverId
        )}&container=${encodeURIComponent(target.containerName)}&tail=100`
      );

      // Ha időközben bezárták vagy másik konténerre nyitották meg, ne írjuk felül
      if (
        !dockerState.activeLogTarget ||
        dockerState.activeLogTarget.containerName !== target.containerName ||
        dockerState.activeLogTarget.serverId !== target.serverId
      ) {
        return;
      }

      dockerState.rawActiveLogs = stripAnsiCodes(data.logs || '');

      if (!data.logs || !data.logs.trim()) {
        els.logsPre.innerHTML =
          '<span class="text-vscode-muted">[A konténer még nem írt naplókimenetet.]</span>';
      } else {
        els.logsPre.innerHTML = renderAnsiToSafeHtml(data.logs);
      }

      scrollLogsToBottom();
    } catch (err) {
      els.logsPre.innerHTML = `<span class="text-vscode-danger">${escapeHtml(
        err.message
      )}</span>`;
    } finally {
      els.logsBtnRefresh.disabled = false;
    }
  }

  function openLogsModal(containerName) {
    const server = appContext.getSelectedServer();
    if (!server) return;

    dockerState.activeLogTarget = {
      serverId: server.id,
      serverName: server.name,
      containerName,
    };
    dockerState.rawActiveLogs = '';

    els.logsTitle.textContent = `${server.name} / ${containerName}`;
    els.logsModal.classList.remove('hidden');
    els.logsModal.classList.add('flex');

    fetchActiveLogs();
  }

  function closeLogsModal() {
    dockerState.activeLogTarget = null;
    dockerState.rawActiveLogs = '';
    els.logsModal.classList.add('hidden');
    els.logsModal.classList.remove('flex');
    els.logsPre.innerHTML = '';
  }

  // --- Eseménykezelők ---

  els.btnRefresh.addEventListener('click', () => loadContainers());
  els.searchInput.addEventListener('input', () => renderContainersTable());
  els.stateFilter.addEventListener('change', () => renderContainersTable());

  els.logsBtnRefresh.addEventListener('click', () => fetchActiveLogs());
  els.logsBtnClose.addEventListener('click', () => closeLogsModal());

  els.logsBtnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(dockerState.rawActiveLogs || '');
      showToast('Logok a vágólapra másolva.', 'success');
    } catch (_) {
      showToast('A másolás nem sikerült a böngészőben.', 'error');
    }
  });

  els.logsModal.addEventListener('click', (e) => {
    if (e.target === els.logsModal) {
      closeLogsModal();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dockerState.activeLogTarget) {
      closeLogsModal();
    }
  });

  // Globális PocokPanel események
  window.addEventListener('pocok:module-activated', (e) => {
    if (e.detail?.moduleId !== 'docker') return;
    const server = appContext.getSelectedServer();
    if (
      server &&
      (dockerState.needsReload || dockerState.loadedServerId !== server.id)
    ) {
      loadContainers();
    }
  });

  window.addEventListener('pocok:server-selected', (e) => {
    const server = e.detail?.server;
    if (!server) return;

    if (appContext.isModuleActive && appContext.isModuleActive()) {
      loadContainers();
    } else {
      dockerState.needsReload = true;
    }
  });

  window.addEventListener('pocok:logged-out', () => {
    closeLogsModal();
    dockerState.loadedServerId = null;
    dockerState.containers = [];
    dockerState.pendingActions.clear();
    dockerState.needsReload = true;
    els.tbody.innerHTML = '';
  });
}