function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInterfaceStateBadge(state) {
  const s = String(state || '').toUpperCase();
  if (s === 'UP') {
    return {
      dot: 'bg-vscode-success',
      cls: 'bg-vscode-success/15 text-vscode-success border-vscode-success/30',
      label: 'UP',
    };
  }
  if (s === 'UNKNOWN') {
    return {
      dot: 'bg-[#3b8eea]',
      cls: 'bg-[#3b8eea]/15 text-[#3b8eea] border-[#3b8eea]/30',
      label: 'UNKNOWN',
    };
  }
  return {
    dot: 'bg-vscode-muted',
    cls: 'bg-vscode-bg text-vscode-muted border-vscode-border',
    label: s || 'DOWN',
  };
}

export function initNetworkModule(appContext) {
  const rootSection = document.getElementById('module-view-network');
  if (!rootSection) {
    console.error('A #module-view-network konténer nem található.');
    return;
  }

  const wasHidden = rootSection.classList.contains('hidden');
  rootSection.className = `${
    wasHidden ? 'hidden' : 'flex'
  } h-full w-full flex-col overflow-y-auto bg-vscode-bg relative select-none`;

  rootSection.innerHTML = `
    <div class="max-w-7xl w-full mx-auto p-4 md:p-6 space-y-5">
      <!-- Felső fejléc -->
      <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded bg-vscode-accent/15 border border-vscode-accent/40 flex items-center justify-center text-vscode-accent shrink-0">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
          </div>
          <div class="min-w-0">
            <h2 id="net-server-title" class="text-sm font-semibold text-vscode-bright truncate">Hálózat és Tűzfal</h2>
            <div class="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] font-mono">
              <span id="net-summary-ifaces" class="text-vscode-muted">Interfészek: 0</span>
              <span class="text-vscode-border">•</span>
              <span id="net-summary-ufw" class="text-vscode-muted">UFW: —</span>
              <span class="text-vscode-border">•</span>
              <span id="net-summary-tc" class="text-vscode-muted">Aktív tc limit: 0</span>
            </div>
          </div>
        </div>

        <button
          id="net-btn-refresh"
          type="button"
          class="px-3 py-1 rounded text-xs font-medium bg-vscode-accent hover:bg-vscode-accentHover text-white flex items-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <svg id="net-refresh-icon" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="23 4 23 10 17 10" />
            <polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          <span>Frissítés</span>
        </button>
      </div>

      <!-- a) BLOKK: INTERFÉSZEK ÉS IP-CÍMEK TÁBLÁZAT -->
      <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md overflow-hidden">
        <div class="px-4 py-2.5 bg-vscode-titlebar border-b border-vscode-subtle flex items-center justify-between">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-vscode-bright">
            1. Hálózati interfészek és IP-címek
          </h3>
          <span class="text-[11px] font-mono text-vscode-muted">ip -br a • tc qdisc</span>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead class="bg-vscode-bg/50 border-b border-vscode-subtle text-[11px] uppercase tracking-wider text-vscode-muted">
              <tr>
                <th class="py-2 px-4 font-semibold">Interfész</th>
                <th class="py-2 px-4 font-semibold">Állapot</th>
                <th class="py-2 px-4 font-semibold">IP-címek (IPv4 / IPv6)</th>
                <th class="py-2 px-4 font-semibold text-right">Sávszélesség / Qdisc</th>
              </tr>
            </thead>
            <tbody id="net-ifaces-tbody" class="divide-y divide-vscode-subtle/70 text-xs">
              <tr>
                <td colspan="4" class="py-6 text-center text-vscode-muted">Adatok betöltése...</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- ALSÓ KÉTOSZLOPOS RÉSZ: b) UFW TŰZFAL + c) SÁVSZÉLESSÉG-KORLÁTOZÁS -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">

        <!-- b) BLOKK: UFW TŰZFAL -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md flex flex-col overflow-hidden">
          <div class="px-4 py-2.5 bg-vscode-titlebar border-b border-vscode-subtle flex items-center justify-between gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-vscode-bright">
              2. UFW Tűzfal szabályok
            </h3>
            <span id="net-ufw-badge" class="text-[11px] font-mono px-2 py-0.5 rounded border border-vscode-border bg-vscode-bg text-vscode-muted">
              Ellenőrzés...
            </span>
          </div>

          <div class="p-4 space-y-4 flex-1 flex flex-col">
            <!-- Új port engedélyezése űrlap -->
            <form id="net-ufw-form" class="bg-vscode-bg border border-vscode-subtle rounded p-3 space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-medium text-vscode-bright">Új port engedélyezése (ALLOW)</span>
                <span class="text-[10px] font-mono text-vscode-muted">22 &amp; 41641 védett</span>
              </div>
              <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  id="net-ufw-port"
                  type="number"
                  min="1"
                  max="65535"
                  required
                  placeholder="Port (1-65535, pl. 443)"
                  class="flex-1 min-w-[130px] px-2.5 py-1.5 rounded bg-vscode-sidebar border border-vscode-border text-xs font-mono text-vscode-bright focus:outline-none focus:border-vscode-accent"
                />
                <select
                  id="net-ufw-proto"
                  class="px-2.5 py-1.5 rounded bg-vscode-sidebar border border-vscode-border text-xs font-mono text-vscode-bright focus:outline-none focus:border-vscode-accent"
                >
                  <option value="tcp">TCP</option>
                  <option value="udp">UDP</option>
                </select>
                <button
                  id="net-ufw-submit"
                  type="submit"
                  class="px-3 py-1.5 rounded text-xs font-medium bg-vscode-accent hover:bg-vscode-accentHover text-white transition-colors shrink-0 disabled:opacity-40"
                >
                  Engedélyezés
                </button>
              </div>
            </form>

            <!-- UFW figyelmeztetés (ha inaktív / nincs telepítve / sudo kell) -->
            <div id="net-ufw-notice" class="hidden rounded border border-vscode-border bg-vscode-bg px-3.5 py-3 text-xs text-vscode-muted leading-relaxed"></div>

            <!-- Aktív UFW szabályok listája -->
            <div id="net-ufw-list-wrap" class="flex-1 min-h-[180px] max-h-80 overflow-y-auto border border-vscode-subtle rounded bg-vscode-bg/60">
              <table class="w-full text-left border-collapse text-xs">
                <thead class="sticky top-0 bg-vscode-sidebar border-b border-vscode-subtle text-[10px] uppercase tracking-wider text-vscode-muted">
                  <tr>
                    <th class="py-2 px-3 font-semibold w-12">#</th>
                    <th class="py-2 px-3 font-semibold">Cél (To)</th>
                    <th class="py-2 px-3 font-semibold">Művelet</th>
                    <th class="py-2 px-3 font-semibold">Forrás</th>
                    <th class="py-2 px-3 font-semibold text-right">Kezelés</th>
                  </tr>
                </thead>
                <tbody id="net-ufw-tbody" class="divide-y divide-vscode-subtle/60 font-mono text-[11px]"></tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- c) BLOKK: SÁVSZÉLESSÉG-KORLÁTOZÁS (TC) -->
        <div class="bg-vscode-sidebar border border-vscode-subtle rounded-md flex flex-col overflow-hidden">
          <div class="px-4 py-2.5 bg-vscode-titlebar border-b border-vscode-subtle flex items-center justify-between gap-2">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-vscode-bright">
              3. Sávszélesség-korlátozás (tc)
            </h3>
            <span class="text-[11px] font-mono text-vscode-muted">tbf • burst 32kbit</span>
          </div>

          <div class="p-4 space-y-4 flex-1 flex flex-col justify-between">
            <div class="space-y-4">
              <form id="net-tc-form" class="bg-vscode-bg border border-vscode-subtle rounded p-3.5 space-y-3">
                <div>
                  <label for="net-tc-iface" class="block text-xs text-vscode-text mb-1">
                    Hálózati interfész kiválasztása
                  </label>
                  <select
                    id="net-tc-iface"
                    required
                    class="w-full px-2.5 py-1.5 rounded bg-vscode-sidebar border border-vscode-border text-xs font-mono text-vscode-bright focus:outline-none focus:border-vscode-accent"
                  >
                    <option value="">Betöltés...</option>
                  </select>
                </div>

                <div>
                  <div class="flex items-center justify-between mb-1">
                    <label for="net-tc-rate" class="text-xs text-vscode-text">
                      Kimenő sávszélesség limit (Mbit/s)
                    </label>
                    <div class="flex items-center gap-1">
                      <button type="button" data-preset-mbit="10" class="px-1.5 py-0.5 rounded bg-vscode-sidebar hover:bg-vscode-active border border-vscode-border text-[10px] font-mono text-vscode-muted hover:text-white">10M</button>
                      <button type="button" data-preset-mbit="50" class="px-1.5 py-0.5 rounded bg-vscode-sidebar hover:bg-vscode-active border border-vscode-border text-[10px] font-mono text-vscode-muted hover:text-white">50M</button>
                      <button type="button" data-preset-mbit="100" class="px-1.5 py-0.5 rounded bg-vscode-sidebar hover:bg-vscode-active border border-vscode-border text-[10px] font-mono text-vscode-muted hover:text-white">100M</button>
                      <button type="button" data-preset-mbit="500" class="px-1.5 py-0.5 rounded bg-vscode-sidebar hover:bg-vscode-active border border-vscode-border text-[10px] font-mono text-vscode-muted hover:text-white">500M</button>
                    </div>
                  </div>
                  <div class="flex items-center gap-2">
                    <input
                      id="net-tc-rate"
                      type="number"
                      min="1"
                      max="40000"
                      required
                      placeholder="pl. 50"
                      class="flex-1 px-2.5 py-1.5 rounded bg-vscode-sidebar border border-vscode-border text-xs font-mono text-vscode-bright focus:outline-none focus:border-vscode-accent"
                    />
                    <span class="text-xs font-mono text-vscode-muted shrink-0">Mbit/s</span>
                  </div>
                </div>

                <button
                  id="net-tc-apply-btn"
                  type="submit"
                  class="w-full py-2 px-4 rounded text-xs font-semibold bg-vscode-accent hover:bg-vscode-accentHover text-white transition-colors disabled:opacity-40"
                >
                  Korlátozás alkalmazása
                </button>
              </form>

              <!-- Jelenleg aktív tc korlátozások áttekintése -->
              <div class="space-y-1.5">
                <div class="text-[11px] font-medium text-vscode-muted uppercase tracking-wider">
                  Jelenleg aktív tc korlátozások
                </div>
                <div id="net-tc-active-list" class="space-y-1.5"></div>
              </div>
            </div>

            <!-- Piros, kiemelt Összes korlátozás törlése gomb -->
            <div class="pt-3 border-t border-vscode-subtle">
              <button
                id="net-tc-clear-all-btn"
                type="button"
                class="w-full py-2.5 px-4 rounded text-xs font-semibold bg-vscode-danger hover:bg-red-500 text-white shadow-md flex items-center justify-center gap-2 transition-colors disabled:opacity-40"
              >
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                </svg>
                <span>Összes korlátozás törlése</span>
              </button>
            </div>
          </div>
        </div>

      </div>
    </div>

    <!-- Megerősítő Modal (UFW szabály vagy tc törléséhez) -->
    <div id="net-confirm-modal" class="hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-[1px] items-center justify-center p-4">
      <div class="w-full max-w-md bg-vscode-sidebar border border-vscode-border rounded-md shadow-2xl overflow-hidden">
        <div class="px-4 py-3 border-b border-vscode-subtle">
          <h3 id="net-confirm-title" class="text-sm font-semibold text-vscode-bright">Megerősítés</h3>
        </div>
        <div class="p-4">
          <p id="net-confirm-message" class="text-xs text-vscode-text leading-relaxed"></p>
        </div>
        <div class="px-4 py-2.5 bg-vscode-bg/50 border-t border-vscode-subtle flex items-center justify-end gap-2">
          <button id="net-confirm-cancel" type="button" class="px-3 py-1.5 rounded text-xs bg-vscode-active hover:bg-vscode-hover text-vscode-text transition-colors">
            Mégse
          </button>
          <button id="net-confirm-ok" type="button" class="px-3 py-1.5 rounded text-xs font-semibold bg-vscode-danger hover:bg-red-500 text-white transition-colors">
            Végrehajtás
          </button>
        </div>
      </div>
    </div>

    <!-- Toast értesítések -->
    <div id="net-toast-container" class="fixed bottom-9 right-4 z-40 flex flex-col gap-2 max-w-sm pointer-events-none"></div>
  `;

  const els = {
    serverTitle: document.getElementById('net-server-title'),
    summaryIfaces: document.getElementById('net-summary-ifaces'),
    summaryUfw: document.getElementById('net-summary-ufw'),
    summaryTc: document.getElementById('net-summary-tc'),
    btnRefresh: document.getElementById('net-btn-refresh'),
    refreshIcon: document.getElementById('net-refresh-icon'),
    ifacesTbody: document.getElementById('net-ifaces-tbody'),
    ufwBadge: document.getElementById('net-ufw-badge'),
    ufwForm: document.getElementById('net-ufw-form'),
    ufwPort: document.getElementById('net-ufw-port'),
    ufwProto: document.getElementById('net-ufw-proto'),
    ufwSubmit: document.getElementById('net-ufw-submit'),
    ufwNotice: document.getElementById('net-ufw-notice'),
    ufwListWrap: document.getElementById('net-ufw-list-wrap'),
    ufwTbody: document.getElementById('net-ufw-tbody'),
    tcForm: document.getElementById('net-tc-form'),
    tcIface: document.getElementById('net-tc-iface'),
    tcRate: document.getElementById('net-tc-rate'),
    tcApplyBtn: document.getElementById('net-tc-apply-btn'),
    tcActiveList: document.getElementById('net-tc-active-list'),
    tcClearAllBtn: document.getElementById('net-tc-clear-all-btn'),
    confirmModal: document.getElementById('net-confirm-modal'),
    confirmTitle: document.getElementById('net-confirm-title'),
    confirmMessage: document.getElementById('net-confirm-message'),
    confirmCancel: document.getElementById('net-confirm-cancel'),
    confirmOk: document.getElementById('net-confirm-ok'),
    toastContainer: document.getElementById('net-toast-container'),
  };

  const netState = {
    loadedServerId: null,
    needsReload: true,
    requestSeq: 0,
    busy: false,
    overview: null,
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
    }, 4000);
  }

  function askConfirm(title, message, confirmLabel = 'Törlés') {
    return new Promise((resolve) => {
      els.confirmTitle.textContent = title;
      els.confirmMessage.textContent = message;
      els.confirmOk.textContent = confirmLabel;

      els.confirmModal.classList.remove('hidden');
      els.confirmModal.classList.add('flex');

      const close = (confirmed) => {
        els.confirmModal.classList.add('hidden');
        els.confirmModal.classList.remove('flex');
        els.confirmOk.onclick = null;
        els.confirmCancel.onclick = null;
        window.removeEventListener('keydown', onKey);
        resolve(confirmed);
      };

      const onKey = (e) => {
        if (e.key === 'Escape') close(false);
      };
      window.addEventListener('keydown', onKey);

      els.confirmCancel.onclick = () => close(false);
      els.confirmOk.onclick = () => close(true);
    });
  }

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

  function renderInterfacesBlock(interfaces) {
    els.ifacesTbody.innerHTML = '';

    if (!interfaces || interfaces.length === 0) {
      els.ifacesTbody.innerHTML = `
        <tr>
          <td colspan="4" class="py-6 text-center text-vscode-muted">Nem található hálózati interfész.</td>
        </tr>
      `;
      return;
    }

    for (const ifc of interfaces) {
      const badge = getInterfaceStateBadge(ifc.state);
      const addrHtml =
        ifc.addresses && ifc.addresses.length > 0
          ? ifc.addresses
              .map(
                (a) =>
                  `<span class="inline-block font-mono text-[11px] bg-vscode-bg border border-vscode-border/80 rounded px-1.5 py-0.5 mr-1 mb-1 text-vscode-bright">${escapeHtml(
                    a
                  )}</span>`
              )
              .join('')
          : '<span class="text-vscode-muted font-mono">—</span>';

      const tcHtml = ifc.tc_limited
        ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-vscode-warning/15 text-vscode-warning border border-vscode-warning/30 font-mono text-[11px]">
             <span>Korlát: ${escapeHtml(ifc.tc_rate || ifc.tc_qdisc)}</span>
           </span>`
        : `<span class="text-[11px] font-mono text-vscode-muted">${escapeHtml(
            ifc.tc_qdisc || 'alapértelmezett'
          )}</span>`;

      const tr = document.createElement('tr');
      tr.className = 'hover:bg-vscode-hover/60 transition-colors';
      tr.innerHTML = `
        <td class="py-2.5 px-4 font-mono font-semibold text-vscode-bright whitespace-nowrap">
          ${escapeHtml(ifc.display_name)}
        </td>
        <td class="py-2.5 px-4 whitespace-nowrap">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${
            badge.cls
          }">
            <span class="w-1.5 h-1.5 rounded-full ${badge.dot}"></span>
            <span>${escapeHtml(badge.label)}</span>
          </span>
        </td>
        <td class="py-2.5 px-4">${addrHtml}</td>
        <td class="py-2.5 px-4 text-right whitespace-nowrap">${tcHtml}</td>
      `;
      els.ifacesTbody.appendChild(tr);
    }
  }

  function renderUfwBlock(ufw) {
    const canModify = ufw.installed && !ufw.sudo_required;
    els.ufwPort.disabled = !canModify || netState.busy;
    els.ufwProto.disabled = !canModify || netState.busy;
    els.ufwSubmit.disabled = !canModify || netState.busy;

    if (!ufw.installed) {
      els.ufwBadge.textContent = 'Nincs telepítve';
      els.ufwBadge.className =
        'text-[11px] font-mono px-2 py-0.5 rounded border border-vscode-border bg-vscode-bg text-vscode-muted';
    } else if (ufw.sudo_required) {
      els.ufwBadge.textContent = 'Sudo szükséges';
      els.ufwBadge.className =
        'text-[11px] font-mono px-2 py-0.5 rounded border border-vscode-warning/40 bg-vscode-warning/15 text-vscode-warning';
    } else if (ufw.active) {
      els.ufwBadge.textContent = 'Aktív';
      els.ufwBadge.className =
        'text-[11px] font-mono px-2 py-0.5 rounded border border-vscode-success/40 bg-vscode-success/15 text-vscode-success';
    } else {
      els.ufwBadge.textContent = 'Inaktív';
      els.ufwBadge.className =
        'text-[11px] font-mono px-2 py-0.5 rounded border border-vscode-warning/40 bg-vscode-warning/15 text-vscode-warning';
    }

    if (ufw.notice) {
      els.ufwNotice.textContent = ufw.notice;
      els.ufwNotice.classList.remove('hidden');
    } else {
      els.ufwNotice.classList.add('hidden');
    }

    els.ufwTbody.innerHTML = '';
    if (!ufw.rules || ufw.rules.length === 0) {
      els.ufwTbody.innerHTML = `
        <tr>
          <td colspan="5" class="py-8 text-center text-xs font-sans text-vscode-muted">
            ${
              ufw.active
                ? 'Nincs megjeleníthető UFW szabály.'
                : 'Nincsenek aktív szabályok.'
            }
          </td>
        </tr>
      `;
      return;
    }

    for (const rule of ufw.rules) {
      const tr = document.createElement('tr');
      tr.className = 'hover:bg-vscode-hover/60 transition-colors';

      const actionColor = rule.action.includes('ALLOW')
        ? 'text-vscode-success'
        : rule.action.includes('DENY') || rule.action.includes('REJECT')
        ? 'text-vscode-danger'
        : 'text-vscode-warning';

      const actionBtnHtml = rule.protected
        ? `<span
             title="A 22-es (SSH) és 41641-es (Tailscale) port szabályai biztonsági okból nem törölhetők."
             class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-vscode-sidebar border border-vscode-border text-[10px] text-vscode-muted cursor-not-allowed"
           >
             🔒 Védett
           </span>`
        : `<button
             type="button"
             data-del-rule="${rule.number}"
             ${netState.busy ? 'disabled' : ''}
             class="px-2 py-0.5 rounded bg-vscode-danger/15 hover:bg-vscode-danger text-vscode-danger hover:text-white border border-vscode-danger/30 text-[10px] font-sans font-medium transition-colors disabled:opacity-40"
           >
             Törlés
           </button>`;

      tr.innerHTML = `
        <td class="py-2 px-3 text-vscode-muted">[${rule.number}]</td>
        <td class="py-2 px-3 font-semibold text-vscode-bright">${escapeHtml(
          rule.to
        )}</td>
        <td class="py-2 px-3 ${actionColor}">${escapeHtml(rule.action)}</td>
        <td class="py-2 px-3 text-vscode-muted">${escapeHtml(rule.from_src)}</td>
        <td class="py-2 px-3 text-right whitespace-nowrap">${actionBtnHtml}</td>
      `;

      const delBtn = tr.querySelector('[data-del-rule]');
      if (delBtn) {
        delBtn.addEventListener('click', () => handleDeleteUfwRule(rule));
      }

      els.ufwTbody.appendChild(tr);
    }
  }

  function renderTcBlock(interfaces, tcRules) {
    const previousSelection = els.tcIface.value;
    const selectableIfaces = (interfaces || []).filter((i) => i.name !== 'lo');

    els.tcIface.innerHTML = '';
    if (selectableIfaces.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Nincs elérhető interfész';
      els.tcIface.appendChild(opt);
      els.tcApplyBtn.disabled = true;
    } else {
      els.tcApplyBtn.disabled = netState.busy;
      for (const ifc of selectableIfaces) {
        const opt = document.createElement('option');
        opt.value = ifc.name;
        const primaryIp =
          (ifc.addresses || []).find((a) => !a.includes(':')) ||
          (ifc.addresses || [])[0] ||
          ifc.state;
        const limitSuffix = ifc.tc_limited
          ? ` [Korlát: ${ifc.tc_rate || ifc.tc_qdisc}]`
          : '';
        opt.textContent = `${ifc.name} (${primaryIp})${limitSuffix}`;
        els.tcIface.appendChild(opt);
      }

      if (selectableIfaces.some((i) => i.name === previousSelection)) {
        els.tcIface.value = previousSelection;
      } else {
        const preferred =
          selectableIfaces.find(
            (i) => i.state === 'UP' && !i.name.startsWith('veth') && !i.name.startsWith('docker')
          ) || selectableIfaces[0];
        if (preferred) {
          els.tcIface.value = preferred.name;
        }
      }
    }

    const activeLimited = (tcRules || []).filter(
      (r) => r.is_limited && r.interface !== 'lo'
    );

    if (activeLimited.length === 0) {
      els.tcActiveList.innerHTML = `
        <div class="px-3 py-2 rounded bg-vscode-bg border border-vscode-subtle/80 text-xs text-vscode-muted">
          Nincs aktív sávszélesség-korlátozás egyik interfészen sem.
        </div>
      `;
    } else {
      els.tcActiveList.innerHTML = activeLimited
        .map(
          (r) => `
          <div class="px-3 py-2 rounded bg-vscode-bg border border-vscode-warning/40 flex items-center justify-between gap-2 text-xs font-mono">
            <div>
              <span class="font-semibold text-vscode-bright">${escapeHtml(
                r.interface
              )}</span>
              <span class="text-vscode-warning ml-2">${escapeHtml(
                r.rate || r.qdisc
              )}</span>
              <span class="text-[10px] text-vscode-muted ml-1">(${escapeHtml(
                r.qdisc
              )})</span>
            </div>
            <button
              type="button"
              data-clear-iface="${escapeHtml(r.interface)}"
              class="px-2 py-0.5 rounded bg-vscode-sidebar hover:bg-vscode-danger text-[10px] font-sans text-vscode-text hover:text-white border border-vscode-border transition-colors"
            >
              Feloldás
            </button>
          </div>
        `
        )
        .join('');

      els.tcActiveList.querySelectorAll('[data-clear-iface]').forEach((btn) => {
        btn.addEventListener('click', () =>
          handleClearSingleTc(btn.getAttribute('data-clear-iface'))
        );
      });
    }
  }

  function renderAll(server, data) {
    els.serverTitle.textContent = `${server.name} — Hálózat és Tűzfal`;

    const activeLimitsCount = (data.tc_rules || []).filter(
      (r) => r.is_limited && r.interface !== 'lo'
    ).length;

    els.summaryIfaces.textContent = `Interfészek: ${data.interfaces.length}`;
    els.summaryUfw.textContent = !data.ufw.installed
      ? 'UFW: nincs'
      : data.ufw.active
      ? `UFW: aktív (${data.ufw.rules.length} szabály)`
      : 'UFW: inaktív';
    els.summaryTc.textContent = `Aktív tc limit: ${activeLimitsCount}`;

    renderInterfacesBlock(data.interfaces);
    renderUfwBlock(data.ufw);
    renderTcBlock(data.interfaces, data.tc_rules);
  }

  async function loadNetworkOverview() {
    const server = appContext.getSelectedServer();
    if (!server) return;

    const seq = ++netState.requestSeq;
    els.btnRefresh.disabled = true;
    els.refreshIcon.classList.add('animate-spin');

    try {
      const data = await apiFetch(
        `/api/network/overview?server_id=${encodeURIComponent(server.id)}`
      );
      if (seq !== netState.requestSeq) return;

      netState.loadedServerId = server.id;
      netState.needsReload = false;
      netState.overview = data;
      renderAll(server, data);
    } catch (err) {
      if (seq !== netState.requestSeq) return;
      showToast(err.message, 'error');
    } finally {
      if (seq === netState.requestSeq) {
        els.btnRefresh.disabled = false;
        els.refreshIcon.classList.remove('animate-spin');
      }
    }
  }

  // --- Műveletkezelők ---

  async function handleAllowUfwPort(e) {
    e.preventDefault();
    const server = appContext.getSelectedServer();
    if (!server || netState.busy) return;

    const portVal = parseInt(els.ufwPort.value, 10);
    const protoVal = els.ufwProto.value;

    if (Number.isNaN(portVal) || portVal < 1 || portVal > 65535) {
      showToast('A portszámnak 1 és 65535 közé kell esnie.', 'error');
      return;
    }

    netState.busy = true;
    els.ufwSubmit.disabled = true;

    try {
      const res = await apiFetch('/api/network/ufw/allow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          server_id: server.id,
          port: portVal,
          protocol: protoVal,
        }),
      });
      els.ufwPort.value = '';
      showToast(res.message, 'success');
      await loadNetworkOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      netState.busy = false;
      els.ufwSubmit.disabled = false;
    }
  }

  async function handleDeleteUfwRule(rule) {
    const server = appContext.getSelectedServer();
    if (!server || netState.busy || rule.protected) return;

    const confirmed = await askConfirm(
      'UFW tűzfalszabály törlése',
      `Biztosan törölni szeretnéd a(z) #${rule.number} sorszámú szabályt (${rule.to} — ${rule.action})?`,
      'Szabály törlése'
    );
    if (!confirmed) return;

    netState.busy = true;
    try {
      const res = await apiFetch(
        `/api/network/ufw/rule?server_id=${encodeURIComponent(
          server.id
        )}&rule_number=${encodeURIComponent(rule.number)}`,
        { method: 'DELETE' }
      );
      showToast(res.message, 'success');
      await loadNetworkOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      netState.busy = false;
    }
  }

  async function handleApplyTcLimit(e) {
    e.preventDefault();
    const server = appContext.getSelectedServer();
    if (!server || netState.busy) return;

    const iface = els.tcIface.value;
    const rateMbit = parseInt(els.tcRate.value, 10);

    if (!iface) {
      showToast('Válassz ki egy hálózati interfészt!', 'error');
      return;
    }
    if (Number.isNaN(rateMbit) || rateMbit < 1 || rateMbit > 40000) {
      showToast('Adj meg érvényes sávszélesség értéket (1 - 40000 Mbit/s)!', 'error');
      return;
    }

    netState.busy = true;
    els.tcApplyBtn.disabled = true;

    try {
      const res = await apiFetch('/api/network/tc/limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          server_id: server.id,
          interface: iface,
          rate_mbit: rateMbit,
        }),
      });
      showToast(res.message, 'success');
      await loadNetworkOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      netState.busy = false;
      els.tcApplyBtn.disabled = false;
    }
  }

  async function handleClearSingleTc(ifaceName) {
    const server = appContext.getSelectedServer();
    if (!server || !ifaceName || netState.busy) return;

    netState.busy = true;
    try {
      const res = await apiFetch('/api/network/tc/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          server_id: server.id,
          interface: ifaceName,
        }),
      });
      showToast(res.message, 'success');
      await loadNetworkOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      netState.busy = false;
    }
  }

  async function handleClearAllTc() {
    const server = appContext.getSelectedServer();
    if (!server || netState.busy) return;

    const confirmed = await askConfirm(
      'Összes sávszélesség-korlátozás törlése',
      `Biztosan törölni szeretnéd az összes aktív tc sávszélesség-korlátozást a(z) "${server.name}" szerveren?`,
      'Összes törlése'
    );
    if (!confirmed) return;

    netState.busy = true;
    els.tcClearAllBtn.disabled = true;

    try {
      const res = await apiFetch('/api/network/tc/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          server_id: server.id,
          interface: null,
        }),
      });
      showToast(res.message, 'success');
      await loadNetworkOverview();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      netState.busy = false;
      els.tcClearAllBtn.disabled = false;
    }
  }

  // --- Eseménykezelők ---

  els.btnRefresh.addEventListener('click', () => loadNetworkOverview());
  els.ufwForm.addEventListener('submit', handleAllowUfwPort);
  els.tcForm.addEventListener('submit', handleApplyTcLimit);
  els.tcClearAllBtn.addEventListener('click', handleClearAllTc);

  rootSection.querySelectorAll('[data-preset-mbit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.tcRate.value = btn.getAttribute('data-preset-mbit');
      els.tcRate.focus();
    });
  });

  // Globális PocokPanel események
  window.addEventListener('pocok:module-activated', (e) => {
    if (e.detail?.moduleId !== 'network') return;
    const server = appContext.getSelectedServer();
    if (
      server &&
      (netState.needsReload || netState.loadedServerId !== server.id)
    ) {
      loadNetworkOverview();
    }
  });

  window.addEventListener('pocok:server-selected', (e) => {
    const server = e.detail?.server;
    if (!server) return;
    if (appContext.isModuleActive && appContext.isModuleActive()) {
      loadNetworkOverview();
    } else {
      netState.needsReload = true;
    }
  });

  window.addEventListener('pocok:logged-out', () => {
    netState.loadedServerId = null;
    netState.overview = null;
    netState.needsReload = true;
    els.ifacesTbody.innerHTML = '';
    els.ufwTbody.innerHTML = '';
  });
}