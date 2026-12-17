const POLL_INTERVAL_MS = 3000;
const WARMUP_DELAY_MS = 650;
const MAX_SPARKLINE_POINTS = 25;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytesHuman(bytes) {
  const val = Number(bytes || 0);
  if (val < 1024) return `${val} B`;
  if (val < 1024 ** 2) return `${(val / 1024).toFixed(1)} KB`;
  if (val < 1024 ** 3) return `${(val / 1024 ** 2).toFixed(1)} MB`;
  if (val < 1024 ** 4) return `${(val / 1024 ** 3).toFixed(2)} GB`;
  return `${(val / 1024 ** 4).toFixed(2)} TB`;
}

function getBarColorClass(percent) {
  if (percent >= 88) return 'bg-vscode-danger';
  if (percent >= 70) return 'bg-vscode-warning';
  return 'bg-vscode-accent';
}

function getTextColorClass(percent) {
  if (percent >= 88) return 'text-vscode-danger';
  if (percent >= 70) return 'text-vscode-warning';
  return 'text-vscode-bright';
}

function buildSparklineSvg(values, maxVal, strokeColor, fillColor) {
  const width = 220;
  const height = 42;
  if (!values || values.length < 2) {
    return `<svg viewBox="0 0 ${width} ${height}" class="w-full h-10 preserve-3d"></svg>`;
  }

  const safeMax = Math.max(1, maxVal);
  const stepX = width / (MAX_SPARKLINE_POINTS - 1);
  const startIdxOffset = MAX_SPARKLINE_POINTS - values.length;

  const points = values.map((v, idx) => {
    const x = (startIdxOffset + idx) * stepX;
    const clamped = Math.max(0, Math.min(safeMax, v));
    const y = height - 2 - (clamped / safeMax) * (height - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const firstX = (startIdxOffset * stepX).toFixed(1);
  const lastX = ((startIdxOffset + values.length - 1) * stepX).toFixed(1);
  const areaPoints = `${firstX},${height} ${points.join(' ')} ${lastX},${height}`;

  return `
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" class="w-full h-10 overflow-visible">
      <polygon points="${areaPoints}" fill="${fillColor}" />
      <polyline fill="none" stroke="${strokeColor}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${points.join(
    ' '
  )}" />
    </svg>
  `;
}

export function initStatsModule(appContext) {
  const rootSection = document.getElementById('module-view-system');
  if (!rootSection) {
    console.error('A #module-view-system konténer nem található.');
    return;
  }

  const wasHidden = rootSection.classList.contains('hidden');
  rootSection.className = `${
    wasHidden ? 'hidden' : 'flex'
  } h-full w-full flex-col overflow-y-auto bg-vscode-bg select-none`;

  rootSection.innerHTML = `
    <div class="max-w-7xl w-full mx-auto p-4 md:p-6 space-y-5">
      <!-- Felső fejléc sáv -->
      <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded bg-vscode-accent/15 border border-vscode-accent/40 flex items-center justify-center text-vscode-accent shrink-0">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="4" y="4" width="16" height="16" rx="2" />
              <rect x="9" y="9" width="6" height="6" />
              <line x1="9" y1="1" x2="9" y2="4" /><line x1="15" y1="1" x2="15" y2="4" />
              <line x1="9" y1="20" x2="9" y2="23" /><line x1="15" y1="20" x2="15" y2="23" />
            </svg>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <h2 id="stats-server-title" class="text-sm font-semibold text-vscode-bright truncate">Rendszerállapot</h2>
              <span id="stats-host-badge" class="text-[11px] font-mono text-vscode-muted bg-vscode-bg px-2 py-0.5 rounded border border-vscode-border truncate">—</span>
            </div>
            <p id="stats-kernel-label" class="text-[11px] text-vscode-muted font-mono truncate mt-0.5">Várakozás az adatokra...</p>
          </div>
        </div>

        <div class="flex items-center gap-3 shrink-0">
          <div class="flex items-center gap-1.5 text-xs text-vscode-muted font-mono">
            <span id="stats-live-dot" class="w-2 h-2 rounded-full bg-vscode-success"></span>
            <span id="stats-updated-label">Élő (3 mp)</span>
          </div>
          <button
            id="stats-btn-refresh"
            type="button"
            class="px-2.5 py-1 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-text hover:text-white flex items-center gap-1.5 transition-colors"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            <span>Frissítés</span>
          </button>
        </div>
      </div>

      <!-- Hibaüzenet sáv -->
      <div id="stats-error-banner" class="hidden bg-vscode-danger/10 border border-vscode-danger/40 text-vscode-danger rounded-md px-4 py-3 text-xs items-center justify-between gap-3">
        <span id="stats-error-text">Hiba történt a lekérdezés során.</span>
        <button id="stats-btn-retry" type="button" class="px-2.5 py-1 rounded bg-vscode-danger text-white font-medium hover:bg-red-500 shrink-0">
          Újrapróbálás
        </button>
      </div>

      <!-- Fő metrika kártyák (4 oszlop) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <!-- 1. CPU Kártya -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-vscode-muted uppercase tracking-wider">CPU Terhelés</span>
              <span id="stats-cpu-cores" class="text-[11px] font-mono bg-vscode-bg px-1.5 py-0.5 rounded border border-vscode-border text-vscode-text">— mag</span>
            </div>
            <div class="mt-2 flex items-baseline justify-between">
              <span id="stats-cpu-percent" class="text-2xl font-mono font-semibold text-vscode-bright">0.0%</span>
            </div>
            <div class="w-full h-2 bg-vscode-bg rounded-full overflow-hidden mt-2 border border-vscode-subtle">
              <div id="stats-cpu-bar" class="h-full bg-vscode-accent transition-all duration-300" style="width: 0%"></div>
            </div>
          </div>

          <div id="stats-cpu-sparkline" class="pt-1 border-t border-vscode-subtle/70"></div>
          <div id="stats-cpu-per-core" class="grid grid-cols-4 gap-1.5 pt-1"></div>
        </div>

        <!-- 2. RAM Kártya -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-vscode-muted uppercase tracking-wider">Memória (RAM)</span>
              <span id="stats-ram-percent" class="text-xs font-mono font-semibold text-vscode-bright">0.0%</span>
            </div>
            <div class="mt-2">
              <span id="stats-ram-gb" class="text-xl font-mono font-semibold text-vscode-bright">0.00 / 0.00 GB</span>
            </div>
            <div class="w-full h-2 bg-vscode-bg rounded-full overflow-hidden mt-2.5 border border-vscode-subtle">
              <div id="stats-ram-bar" class="h-full bg-vscode-accent transition-all duration-300" style="width: 0%"></div>
            </div>
          </div>

          <div class="pt-2 border-t border-vscode-subtle/70 space-y-1 text-[11px] font-mono text-vscode-muted">
            <div class="flex justify-between">
              <span>Elérhető:</span>
              <span id="stats-ram-avail" class="text-vscode-text">—</span>
            </div>
            <div class="flex justify-between">
              <span>Buffer / Cache:</span>
              <span id="stats-ram-cache" class="text-vscode-text">—</span>
            </div>
          </div>
        </div>

        <!-- 3. Swap Kártya -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-vscode-muted uppercase tracking-wider">Swap (Cserehely)</span>
              <span id="stats-swap-percent" class="text-xs font-mono font-semibold text-vscode-bright">0.0%</span>
            </div>
            <div class="mt-2">
              <span id="stats-swap-gb" class="text-xl font-mono font-semibold text-vscode-bright">0.00 / 0.00 GB</span>
            </div>
            <div class="w-full h-2 bg-vscode-bg rounded-full overflow-hidden mt-2.5 border border-vscode-subtle">
              <div id="stats-swap-bar" class="h-full bg-vscode-accent transition-all duration-300" style="width: 0%"></div>
            </div>
          </div>

          <div class="pt-2 border-t border-vscode-subtle/70 space-y-1 text-[11px] font-mono text-vscode-muted">
            <div class="flex justify-between">
              <span>Állapot:</span>
              <span id="stats-swap-state" class="text-vscode-text">—</span>
            </div>
            <div class="flex justify-between">
              <span>Szabad Swap:</span>
              <span id="stats-swap-free" class="text-vscode-text">—</span>
            </div>
          </div>
        </div>

        <!-- 4. Uptime & Load Average Kártya -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-4 flex flex-col justify-between gap-3">
          <div>
            <div class="flex items-center justify-between">
              <span class="text-xs font-medium text-vscode-muted uppercase tracking-wider">Uptime &amp; Load</span>
              <span id="stats-procs-badge" class="text-[11px] font-mono text-vscode-muted">— folyamat</span>
            </div>
            <div class="mt-2">
              <p id="stats-uptime-human" class="text-base font-semibold text-vscode-bright leading-snug">—</p>
            </div>
          </div>

          <div class="pt-2 border-t border-vscode-subtle/70">
            <div class="text-[11px] text-vscode-muted mb-1.5">Load Average (1p / 5p / 15p)</div>
            <div class="grid grid-cols-3 gap-1.5 font-mono text-center">
              <div class="bg-vscode-bg border border-vscode-border rounded py-1.5 px-1">
                <div id="stats-load-1" class="text-xs font-semibold text-vscode-bright">0.00</div>
                <div class="text-[10px] text-vscode-muted">1 perc</div>
              </div>
              <div class="bg-vscode-bg border border-vscode-border rounded py-1.5 px-1">
                <div id="stats-load-5" class="text-xs font-semibold text-vscode-bright">0.00</div>
                <div class="text-[10px] text-vscode-muted">5 perc</div>
              </div>
              <div class="bg-vscode-bg border border-vscode-border rounded py-1.5 px-1">
                <div id="stats-load-15" class="text-xs font-semibold text-vscode-bright">0.00</div>
                <div class="text-[10px] text-vscode-muted">15 perc</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Alsó szekció: Élő hálózat + Partíciók -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <!-- Hálózati forgalom kártya -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-4 flex flex-col gap-4">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-vscode-muted">Élő Hálózati Forgalom</h3>
            <span id="stats-net-totals" class="text-[11px] font-mono text-vscode-muted">Σ ↓ 0 B • ↑ 0 B</span>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="bg-vscode-bg border border-vscode-subtle rounded p-3">
              <div class="flex items-center justify-between text-[11px] text-vscode-muted">
                <span>↓ Letöltés (RX)</span>
              </div>
              <div id="stats-net-rx-rate" class="text-lg font-mono font-semibold text-vscode-success mt-1">0.0 KB/s</div>
              <div id="stats-net-rx-spark" class="mt-2"></div>
            </div>

            <div class="bg-vscode-bg border border-vscode-subtle rounded p-3">
              <div class="flex items-center justify-between text-[11px] text-vscode-muted">
                <span>↑ Feltöltés (TX)</span>
              </div>
              <div id="stats-net-tx-rate" class="text-lg font-mono font-semibold text-[#3b8eea] mt-1">0.0 KB/s</div>
              <div id="stats-net-tx-spark" class="mt-2"></div>
            </div>
          </div>

          <div>
            <div class="text-[11px] text-vscode-muted mb-1.5 font-medium">Hálózati interfészek</div>
            <div id="stats-net-ifaces" class="space-y-1 max-h-48 overflow-y-auto pr-1">
              <!-- Dinamikus interfész sorok -->
            </div>
          </div>
        </div>

        <!-- Partíciók foglaltsága kártya -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-vscode-muted">Partíciók és Lemezfoglaltság</h3>
            <span id="stats-disk-count" class="text-[11px] font-mono text-vscode-muted">0 csatolás</span>
          </div>

          <div id="stats-partitions-list" class="space-y-3 max-h-80 overflow-y-auto pr-1">
            <!-- Dinamikus partíció elemek -->
          </div>
        </div>
      </div>
    </div>
  `;

  const els = {
    serverTitle: document.getElementById('stats-server-title'),
    hostBadge: document.getElementById('stats-host-badge'),
    kernelLabel: document.getElementById('stats-kernel-label'),
    liveDot: document.getElementById('stats-live-dot'),
    updatedLabel: document.getElementById('stats-updated-label'),
    btnRefresh: document.getElementById('stats-btn-refresh'),
    errorBanner: document.getElementById('stats-error-banner'),
    errorText: document.getElementById('stats-error-text'),
    btnRetry: document.getElementById('stats-btn-retry'),
    cpuCores: document.getElementById('stats-cpu-cores'),
    cpuPercent: document.getElementById('stats-cpu-percent'),
    cpuBar: document.getElementById('stats-cpu-bar'),
    cpuSparkline: document.getElementById('stats-cpu-sparkline'),
    cpuPerCore: document.getElementById('stats-cpu-per-core'),
    ramPercent: document.getElementById('stats-ram-percent'),
    ramGb: document.getElementById('stats-ram-gb'),
    ramBar: document.getElementById('stats-ram-bar'),
    ramAvail: document.getElementById('stats-ram-avail'),
    ramCache: document.getElementById('stats-ram-cache'),
    swapPercent: document.getElementById('stats-swap-percent'),
    swapGb: document.getElementById('stats-swap-gb'),
    swapBar: document.getElementById('stats-swap-bar'),
    swapState: document.getElementById('stats-swap-state'),
    swapFree: document.getElementById('stats-swap-free'),
    procsBadge: document.getElementById('stats-procs-badge'),
    uptimeHuman: document.getElementById('stats-uptime-human'),
    load1: document.getElementById('stats-load-1'),
    load5: document.getElementById('stats-load-5'),
    load15: document.getElementById('stats-load-15'),
    netTotals: document.getElementById('stats-net-totals'),
    netRxRate: document.getElementById('stats-net-rx-rate'),
    netTxRate: document.getElementById('stats-net-tx-rate'),
    netRxSpark: document.getElementById('stats-net-rx-spark'),
    netTxSpark: document.getElementById('stats-net-tx-spark'),
    netIfaces: document.getElementById('stats-net-ifaces'),
    diskCount: document.getElementById('stats-disk-count'),
    partitionsList: document.getElementById('stats-partitions-list'),
  };

  /** @type {Map<string, { cpu: number[], rx: number[], tx: number[] }>} */
  const historyMap = new Map();

  let pollIntervalId = null;
  let warmupTimeoutId = null;
  let inFlight = false;
  let generationToken = 0;

  function getServerHistory(serverId) {
    if (!historyMap.has(serverId)) {
      historyMap.set(serverId, { cpu: [], rx: [], tx: [] });
    }
    return historyMap.get(serverId);
  }

  function pushSampleHistory(serverId, cpuPct, rxBps, txBps) {
    const hist = getServerHistory(serverId);
    hist.cpu.push(cpuPct);
    hist.rx.push(rxBps);
    hist.tx.push(txBps);
    if (hist.cpu.length > MAX_SPARKLINE_POINTS) hist.cpu.shift();
    if (hist.rx.length > MAX_SPARKLINE_POINTS) hist.rx.shift();
    if (hist.tx.length > MAX_SPARKLINE_POINTS) hist.tx.shift();
    return hist;
  }

  function renderStats(server, data) {
    els.errorBanner.classList.add('hidden');
    els.errorBanner.classList.remove('flex');

    els.serverTitle.textContent = `${server.name} — Rendszer`;
    els.hostBadge.textContent = `${data.system.hostname} (${server.host})`;
    els.kernelLabel.textContent = data.system.kernel || 'Linux';

    const nowStr = new Date().toLocaleTimeString('hu-HU');
    els.updatedLabel.textContent = `Frissítve: ${nowStr}`;
    els.liveDot.className = 'w-2 h-2 rounded-full bg-vscode-success';

    const hist = data.sample_ready
      ? pushSampleHistory(
          server.id,
          data.cpu.percent,
          data.network.rx_bytes_per_sec,
          data.network.tx_bytes_per_sec
        )
      : getServerHistory(server.id);

    // 1. CPU
    els.cpuCores.textContent = `${data.cpu.cores} mag`;
    els.cpuPercent.textContent = data.sample_ready
      ? `${data.cpu.percent.toFixed(1)}%`
      : 'Mérés...';
    els.cpuPercent.className = `text-2xl font-mono font-semibold ${getTextColorClass(
      data.cpu.percent
    )}`;
    els.cpuBar.style.width = `${data.cpu.percent}%`;
    els.cpuBar.className = `h-full transition-all duration-300 ${getBarColorClass(
      data.cpu.percent
    )}`;

    els.cpuSparkline.innerHTML = buildSparklineSvg(
      hist.cpu,
      100,
      '#007acc',
      'rgba(0, 122, 204, 0.18)'
    );

    // Magonkénti mini sávok (max 16 magig jelenítjük meg részletesen)
    const coresToShow = (data.cpu.per_core_percent || []).slice(0, 16);
    els.cpuPerCore.innerHTML = coresToShow
      .map(
        (pct, idx) => `
        <div class="bg-vscode-bg px-1.5 py-1 rounded border border-vscode-subtle/80" title="CPU${idx}: ${pct.toFixed(
          1
        )}%">
          <div class="flex justify-between text-[9px] font-mono text-vscode-muted mb-0.5">
            <span>C${idx}</span>
            <span>${Math.round(pct)}%</span>
          </div>
          <div class="w-full h-1 bg-vscode-sidebar rounded overflow-hidden">
            <div class="h-full ${getBarColorClass(pct)}" style="width: ${pct}%"></div>
          </div>
        </div>
      `
      )
      .join('');

    // 2. RAM
    els.ramPercent.textContent = `${data.ram.percent.toFixed(1)}%`;
    els.ramGb.textContent = `${data.ram.used_gb.toFixed(2)} / ${data.ram.total_gb.toFixed(
      2
    )} GB`;
    els.ramBar.style.width = `${data.ram.percent}%`;
    els.ramBar.className = `h-full transition-all duration-300 ${getBarColorClass(
      data.ram.percent
    )}`;
    els.ramAvail.textContent = formatBytesHuman(data.ram.available_bytes);
    els.ramCache.textContent = formatBytesHuman(data.ram.cached_bytes);

    // 3. Swap
    if (data.swap.total_bytes === 0) {
      els.swapPercent.textContent = '0%';
      els.swapGb.textContent = '0.00 / 0.00 GB';
      els.swapBar.style.width = '0%';
      els.swapState.textContent = 'Inaktív (nincs swap)';
      els.swapFree.textContent = '0 B';
    } else {
      els.swapPercent.textContent = `${data.swap.percent.toFixed(1)}%`;
      els.swapGb.textContent = `${formatBytesHuman(
        data.swap.used_bytes
      )} / ${formatBytesHuman(data.swap.total_bytes)}`;
      els.swapBar.style.width = `${data.swap.percent}%`;
      els.swapBar.className = `h-full transition-all duration-300 ${getBarColorClass(
        data.swap.percent
      )}`;
      els.swapState.textContent = 'Aktív';
      els.swapFree.textContent = formatBytesHuman(data.swap.free_bytes);
    }

    // 4. Uptime & Load
    els.uptimeHuman.textContent = data.system.uptime_human;
    els.procsBadge.textContent = `${data.system.running_processes}/${data.system.total_processes} folyamat`;
    els.load1.textContent = data.system.load_1.toFixed(2);
    els.load5.textContent = data.system.load_5.toFixed(2);
    els.load15.textContent = data.system.load_15.toFixed(2);

    const loadHigh = data.system.load_1 > data.cpu.cores;
    els.load1.className = `text-xs font-semibold ${
      loadHigh ? 'text-vscode-warning' : 'text-vscode-bright'
    }`;

    // 5. Hálózat
    els.netTotals.textContent = `Σ ↓ ${formatBytesHuman(
      data.network.rx_bytes_total
    )} • ↑ ${formatBytesHuman(data.network.tx_bytes_total)}`;
    els.netRxRate.textContent = data.sample_ready
      ? data.network.rx_formatted
      : 'Mérés...';
    els.netTxRate.textContent = data.sample_ready
      ? data.network.tx_formatted
      : 'Mérés...';

    const maxNetScale = Math.max(10240, ...hist.rx, ...hist.tx);
    els.netRxSpark.innerHTML = buildSparklineSvg(
      hist.rx,
      maxNetScale,
      '#23d18b',
      'rgba(35, 209, 139, 0.16)'
    );
    els.netTxSpark.innerHTML = buildSparklineSvg(
      hist.tx,
      maxNetScale,
      '#3b8eea',
      'rgba(59, 142, 234, 0.16)'
    );

    if (data.network.interfaces.length === 0) {
      els.netIfaces.innerHTML = `<div class="text-xs text-vscode-muted py-2">Nem található aktív hálózati interfész.</div>`;
    } else {
      els.netIfaces.innerHTML = data.network.interfaces
        .map(
          (ifc) => `
          <div class="px-2.5 py-1.5 rounded bg-vscode-bg border border-vscode-subtle/70 flex items-center justify-between text-xs font-mono">
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-semibold text-vscode-bright truncate">${escapeHtml(
                ifc.name
              )}</span>
              ${
                ifc.is_virtual
                  ? '<span class="text-[10px] px-1 rounded bg-vscode-sidebar text-vscode-muted border border-vscode-border">virt</span>'
                  : ''
              }
            </div>
            <div class="flex items-center gap-3 shrink-0 text-[11px]">
              <span class="text-vscode-success">↓ ${escapeHtml(ifc.rx_formatted)}</span>
              <span class="text-[#3b8eea]">↑ ${escapeHtml(ifc.tx_formatted)}</span>
            </div>
          </div>
        `
        )
        .join('');
    }

    // 6. Partíciók
    els.diskCount.textContent = `${data.partitions.length} csatolás`;
    if (data.partitions.length === 0) {
      els.partitionsList.innerHTML = `<div class="text-xs text-vscode-muted py-4 text-center">Nincs megjeleníthető partíció.</div>`;
    } else {
      els.partitionsList.innerHTML = data.partitions
        .map(
          (part) => `
          <div class="bg-vscode-bg border border-vscode-subtle/80 rounded p-3 space-y-1.5">
            <div class="flex items-center justify-between gap-2 text-xs">
              <div class="flex items-center gap-2 min-w-0">
                <span class="font-mono font-semibold text-vscode-bright truncate">${escapeHtml(
                  part.mount
                )}</span>
                <span class="text-[11px] font-mono text-vscode-muted truncate">(${escapeHtml(
                  part.filesystem
                )})</span>
              </div>
              <span class="font-mono font-semibold shrink-0 ${getTextColorClass(
                part.percent
              )}">${part.percent.toFixed(1)}%</span>
            </div>
            <div class="w-full h-2 bg-vscode-sidebar rounded-full overflow-hidden border border-vscode-subtle">
              <div class="h-full transition-all duration-300 ${getBarColorClass(
                part.percent
              )}" style="width: ${part.percent}%"></div>
            </div>
            <div class="flex items-center justify-between text-[11px] font-mono text-vscode-muted">
              <span>Használt: ${formatBytesHuman(part.used_bytes)} / ${formatBytesHuman(
            part.total_bytes
          )}</span>
              <span>Szabad: ${formatBytesHuman(part.available_bytes)}</span>
            </div>
          </div>
        `
        )
        .join('');
    }
  }

  async function fetchOnce() {
    if (!appContext.isModuleActive || !appContext.isModuleActive()) {
      stopPolling();
      return;
    }

    const server = appContext.getSelectedServer();
    if (!server || inFlight) return;

    inFlight = true;
    const myToken = generationToken;

    try {
      const res = await fetch(`/api/stats/${encodeURIComponent(server.id)}`);
      if (myToken !== generationToken) return;

      if (res.status === 401) {
        stopPolling();
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        return;
      }

      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.detail || `HTTP hiba (${res.status})`);
      }

      const data = await res.json();
      if (myToken !== generationToken) return;

      renderStats(server, data);

      // Ha a szerverhez ez volt az első bázisminta, kérjünk egy gyors második mintát a pontos CPU % és KB/s értékhez
      if (!data.sample_ready && !warmupTimeoutId && appContext.isModuleActive()) {
        warmupTimeoutId = setTimeout(() => {
          warmupTimeoutId = null;
          fetchOnce();
        }, WARMUP_DELAY_MS);
      }
    } catch (err) {
      if (myToken !== generationToken) return;
      els.liveDot.className = 'w-2 h-2 rounded-full bg-vscode-danger';
      els.errorText.textContent = err.message || 'Nem sikerült lekérni a rendszeradatokat.';
      els.errorBanner.classList.remove('hidden');
      els.errorBanner.classList.add('flex');
    } finally {
      if (myToken === generationToken) {
        inFlight = false;
      }
    }
  }

  function stopPolling() {
    generationToken += 1;
    inFlight = false;
    if (pollIntervalId !== null) {
      clearInterval(pollIntervalId);
      pollIntervalId = null;
    }
    if (warmupTimeoutId !== null) {
      clearTimeout(warmupTimeoutId);
      warmupTimeoutId = null;
    }
  }

  function startPolling() {
    stopPolling();
    if (!appContext.isModuleActive || !appContext.isModuleActive()) return;
    fetchOnce();
    pollIntervalId = setInterval(fetchOnce, POLL_INTERVAL_MS);
  }

  // Manuális gombok
  els.btnRefresh.addEventListener('click', () => {
    startPolling();
  });

  els.btnRetry.addEventListener('click', () => {
    startPolling();
  });

  // Globális események kezelése
  window.addEventListener('pocok:module-activated', (e) => {
    if (e.detail?.moduleId === 'system') {
      startPolling();
    } else {
      stopPolling();
    }
  });

  window.addEventListener('pocok:server-selected', () => {
    if (appContext.isModuleActive && appContext.isModuleActive()) {
      startPolling();
    }
  });

  window.addEventListener('pocok:logged-out', () => {
    stopPolling();
    historyMap.clear();
  });
}