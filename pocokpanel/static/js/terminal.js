const VSCODE_DARK_PLUS_THEME = {
  background: '#1e1e1e',
  foreground: '#cccccc',
  cursor: '#aeafad',
  cursorAccent: '#1e1e1e',
  selectionBackground: '#264f78',
  black: '#000000',
  red: '#cd3131',
  green: '#0dbc79',
  yellow: '#e5e510',
  blue: '#2472c8',
  magenta: '#bc3fbc',
  cyan: '#11a8cd',
  white: '#e5e5e5',
  brightBlack: '#666666',
  brightRed: '#f14c4c',
  brightGreen: '#23d18b',
  brightYellow: '#f5f543',
  brightBlue: '#3b8eea',
  brightMagenta: '#d670d6',
  brightCyan: '#29b8db',
  brightWhite: '#ffffff',
};

const PING_INTERVAL_MS = 15000;
const RESIZE_DEBOUNCE_MS = 60;

export function initTerminalModule(appContext) {
  const dom = {
    sessionTabs: document.getElementById('terminal-session-tabs'),
    btnNew: document.getElementById('btn-new-terminal'),
    btnReconnect: document.getElementById('btn-reconnect-terminal'),
    btnClear: document.getElementById('btn-clear-terminal'),
    stage: document.getElementById('terminal-stage'),
    emptyState: document.getElementById('terminal-empty-state'),
  };

  /** @type {Map<string, object>} */
  const sessions = new Map();
  /** @type {Map<string, number>} */
  const serverCounters = new Map();

  let activeSessionId = null;
  let resizeTimer = null;

  function emitStatusUpdate(payload) {
    window.dispatchEvent(
      new CustomEvent('pocok:status-update', { detail: payload })
    );
  }

  function hasAnyConnectedSession(serverId) {
    for (const s of sessions.values()) {
      if (s.server.id === serverId && s.status === 'connected') {
        return true;
      }
    }
    return false;
  }

  function syncActiveStatusBar() {
    const active = activeSessionId ? sessions.get(activeSessionId) : null;
    if (!active) {
      emitStatusUpdate({
        statusText: 'Készenlét',
        statusColor: 'default',
        cols: '—',
        rows: '—',
        latencyMs: null,
      });
      return;
    }

    let statusText = 'Kapcsolódva';
    let statusColor = 'green';

    if (active.status === 'connecting') {
      statusText = 'Kapcsolódás...';
      statusColor = 'yellow';
    } else if (active.status === 'disconnected') {
      statusText = 'Szétkapcsolva';
      statusColor = 'red';
    }

    emitStatusUpdate({
      statusText: `${statusText} (${active.title})`,
      statusColor,
      cols: active.term.cols,
      rows: active.term.rows,
      latencyMs: active.latencyMs,
      serverId: active.server.id,
      connected: hasAnyConnectedSession(active.server.id),
    });
  }

  function updateEmptyState() {
    if (sessions.size === 0) {
      dom.emptyState.classList.remove('hidden');
      dom.emptyState.classList.add('flex');
    } else {
      dom.emptyState.classList.add('hidden');
      dom.emptyState.classList.remove('flex');
    }
  }

  function renderSessionTabs() {
    dom.sessionTabs.innerHTML = '';

    for (const session of sessions.values()) {
      const isActive = session.id === activeSessionId;

      const tab = document.createElement('div');
      tab.className = [
        'group flex items-center gap-1.5 px-2.5 py-1 rounded text-xs cursor-pointer border transition-colors shrink-0',
        isActive
          ? 'bg-vscode-bg text-white border-vscode-border'
          : 'bg-vscode-tabinactive text-vscode-muted hover:text-vscode-text border-transparent hover:bg-vscode-hover',
      ].join(' ');

      const dot = document.createElement('span');
      const dotColor =
        session.status === 'connected'
          ? 'bg-vscode-success'
          : session.status === 'connecting'
          ? 'bg-vscode-warning animate-pulse'
          : 'bg-vscode-danger';
      dot.className = `w-2 h-2 rounded-full shrink-0 ${dotColor}`;

      const label = document.createElement('span');
      label.className = 'font-mono text-[11px] truncate max-w-[160px]';
      label.textContent = session.title;

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.title = 'Munkamenet bezárása';
      closeBtn.className =
        'ml-1 p-0.5 rounded hover:bg-vscode-active text-vscode-muted hover:text-white transition-colors';
      closeBtn.innerHTML = `
        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
          <line x1="18" y1="6" x2="6" y2="18"></line>
          <line x1="6" y1="6" x2="18" y2="18"></line>
        </svg>
      `;

      tab.addEventListener('click', () => activateSession(session.id));
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeSession(session.id);
      });

      tab.appendChild(dot);
      tab.appendChild(label);
      tab.appendChild(closeBtn);
      dom.sessionTabs.appendChild(tab);
    }
  }

  function fitSession(session) {
    if (!session || !session.wrapperEl) return;
    if (typeof appContext.isModuleActive === 'function' && !appContext.isModuleActive()) {
      return;
    }
    if (
      session.wrapperEl.classList.contains('hidden') ||
      dom.stage.clientWidth === 0 ||
      dom.stage.clientHeight === 0
    ) {
      return;
    }

    try {
      session.fitAddon.fit();
      sendResize(session);
      if (session.id === activeSessionId) {
        syncActiveStatusBar();
      }
    } catch (err) {
      console.debug('Terminál átméretezés kihagyva:', err);
    }
  }

  function sendJson(session, payload) {
    if (session.ws && session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(JSON.stringify(payload));
    }
  }

  function sendResize(session) {
    if (!session || !session.term) return;
    sendJson(session, {
      type: 'resize',
      cols: session.term.cols,
      rows: session.term.rows,
    });
  }

  function stopPingTimer(session) {
    if (session.pingTimer) {
      clearInterval(session.pingTimer);
      session.pingTimer = null;
    }
  }

  function startPingTimer(session) {
    stopPingTimer(session);
    const sendPing = () => {
      if (session.ws && session.ws.readyState === WebSocket.OPEN) {
        sendJson(session, { type: 'ping', ts: performance.now() });
      }
    };
    sendPing();
    session.pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
  }

  function teardownWebSocket(session) {
    stopPingTimer(session);
    if (session.ws) {
      session.ws.onopen = null;
      session.ws.onmessage = null;
      session.ws.onerror = null;
      session.ws.onclose = null;
      if (
        session.ws.readyState === WebSocket.OPEN ||
        session.ws.readyState === WebSocket.CONNECTING
      ) {
        try {
          session.ws.close(1000, 'Client closing');
        } catch (_) {
          // Ignorálható lezárási hiba
        }
      }
      session.ws = null;
    }
  }

  function connectSessionWebSocket(session) {
    teardownWebSocket(session);

    session.status = 'connecting';
    session.latencyMs = null;
    renderSessionTabs();
    syncActiveStatusBar();

    fitSession(session);

    const cols = Math.max(10, session.term.cols || 100);
    const rows = Math.max(5, session.term.rows || 30);
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws/ssh/${encodeURIComponent(
      session.server.id
    )}?cols=${cols}&rows=${rows}`;

    const ws = new WebSocket(wsUrl);
    session.ws = ws;

    ws.onopen = () => {
      startPingTimer(session);
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }

      if (msg.type === 'output' && typeof msg.data === 'string') {
        session.term.write(msg.data);
      } else if (msg.type === 'status') {
        if (msg.status === 'connecting') {
          session.status = 'connecting';
          session.term.writeln(`\x1b[90m⟳ ${msg.message}\x1b[0m`);
        } else if (msg.status === 'connected') {
          session.status = 'connected';
          fitSession(session);
          sendResize(session);
        } else if (msg.status === 'disconnected') {
          session.status = 'disconnected';
          session.latencyMs = null;
          stopPingTimer(session);
          session.term.writeln(
            `\r\n\x1b[33m[Kapcsolat lezárult: ${msg.message} — Nyomj Entert az újracsatlakozáshoz]\x1b[0m`
          );
        }
        renderSessionTabs();
        emitStatusUpdate({
          serverId: session.server.id,
          connected: hasAnyConnectedSession(session.server.id),
        });
        if (session.id === activeSessionId) {
          syncActiveStatusBar();
        }
      } else if (msg.type === 'error') {
        session.status = 'disconnected';
        session.latencyMs = null;
        stopPingTimer(session);
        session.term.writeln(`\r\n\x1b[31m✖ Hiba: ${msg.message}\x1b[0m`);
        renderSessionTabs();
        if (session.id === activeSessionId) {
          syncActiveStatusBar();
        }
      } else if (msg.type === 'pong' && typeof msg.ts === 'number') {
        session.latencyMs = Math.max(1, Math.round(performance.now() - msg.ts));
        if (session.id === activeSessionId) {
          syncActiveStatusBar();
        }
      }
    };

    ws.onerror = () => {
      // A részletes lezárást az onclose kezeli
    };

    ws.onclose = (event) => {
      stopPingTimer(session);

      if (event.code === 4401) {
        session.status = 'disconnected';
        renderSessionTabs();
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        return;
      }

      if (session.status !== 'disconnected') {
        session.status = 'disconnected';
        session.latencyMs = null;
        session.term.writeln(
          '\r\n\x1b[90m[WebSocket kapcsolat megszakadt. Nyomj Entert vagy kattints az Újracsatlakozás gombra.]\x1b[0m'
        );
      }

      renderSessionTabs();
      emitStatusUpdate({
        serverId: session.server.id,
        connected: hasAnyConnectedSession(session.server.id),
      });
      if (session.id === activeSessionId) {
        syncActiveStatusBar();
      }
    };
  }

  function createSession(server) {
    if (!server) return null;

    const TerminalClass = window.Terminal;
    const FitAddonClass = window.FitAddon?.FitAddon || window.FitAddon;
    const WebLinksAddonClass =
      window.WebLinksAddon?.WebLinksAddon || window.WebLinksAddon;

    if (!TerminalClass || !FitAddonClass) {
      console.error('Az xterm.js vagy a FitAddon nem töltődött be a CDN-ről.');
      return null;
    }

    const nextIndex = (serverCounters.get(server.id) || 0) + 1;
    serverCounters.set(server.id, nextIndex);

    const sessionId = `term-${server.id}-${Date.now()}-${nextIndex}`;
    const title = `${server.name} #${nextIndex}`;

    const wrapperEl = document.createElement('div');
    wrapperEl.className = 'absolute inset-0 w-full h-full hidden';
    dom.stage.appendChild(wrapperEl);

    const term = new TerminalClass({
      cursorBlink: true,
      cursorStyle: 'block',
      fontFamily: '"JetBrains Mono", Consolas, "Courier New", monospace',
      fontSize: 13,
      lineHeight: 1.2,
      scrollback: 5000,
      allowProposedApi: true,
      macOptionIsMeta: true,
      theme: VSCODE_DARK_PLUS_THEME,
    });

    const fitAddon = new FitAddonClass();
    term.loadAddon(fitAddon);

    if (WebLinksAddonClass) {
      term.loadAddon(new WebLinksAddonClass());
    }

    term.open(wrapperEl);

    const session = {
      id: sessionId,
      title,
      server: { ...server },
      term,
      fitAddon,
      wrapperEl,
      ws: null,
      status: 'connecting',
      latencyMs: null,
      pingTimer: null,
    };

    term.onData((data) => {
      if (session.status === 'connected') {
        sendJson(session, { type: 'input', data });
      } else if (
        session.status === 'disconnected' &&
        (data === '\r' || data === '\n')
      ) {
        session.term.writeln('\r\n\x1b[90m⟳ Újracsatlakozás indítása...\x1b[0m');
        connectSessionWebSocket(session);
      }
    });

    term.onResize(({ cols, rows }) => {
      if (session.status === 'connected') {
        sendJson(session, { type: 'resize', cols, rows });
      }
      if (session.id === activeSessionId) {
        syncActiveStatusBar();
      }
    });

    sessions.set(sessionId, session);
    updateEmptyState();
    activateSession(sessionId);
    connectSessionWebSocket(session);

    return session;
  }

  function activateSession(sessionId) {
    const target = sessions.get(sessionId);
    if (!target) return;

    activeSessionId = sessionId;

    for (const s of sessions.values()) {
      if (s.id === sessionId) {
        s.wrapperEl.classList.remove('hidden');
      } else {
        s.wrapperEl.classList.add('hidden');
      }
    }

    renderSessionTabs();

    requestAnimationFrame(() => {
      fitSession(target);
      if (typeof appContext.isModuleActive === 'function' && appContext.isModuleActive()) {
        target.term.focus();
      }
      syncActiveStatusBar();
    });
  }

  function closeSession(sessionId) {
    const session = sessions.get(sessionId);
    if (!session) return;

    const serverId = session.server.id;
    teardownWebSocket(session);

    try {
      session.term.dispose();
    } catch (_) {
      // Ignorálható
    }
    session.wrapperEl.remove();
    sessions.delete(sessionId);

    emitStatusUpdate({
      serverId,
      connected: hasAnyConnectedSession(serverId),
    });

    if (activeSessionId === sessionId) {
      const remainingIds = Array.from(sessions.keys());
      activeSessionId =
        remainingIds.length > 0 ? remainingIds[remainingIds.length - 1] : null;
    }

    updateEmptyState();
    renderSessionTabs();

    if (activeSessionId) {
      activateSession(activeSessionId);
    } else {
      syncActiveStatusBar();
    }
  }

  function closeAllSessions() {
    for (const id of Array.from(sessions.keys())) {
      closeSession(id);
    }
    serverCounters.clear();
  }

  function scheduleActiveFit() {
    if (resizeTimer) {
      clearTimeout(resizeTimer);
    }
    resizeTimer = setTimeout(() => {
      const active = activeSessionId ? sessions.get(activeSessionId) : null;
      if (active) {
        fitSession(active);
      }
    }, RESIZE_DEBOUNCE_MS);
  }

  // Gomb eseménykezelők
  dom.btnNew.addEventListener('click', () => {
    const server = appContext.getSelectedServer();
    if (server) {
      createSession(server);
    }
  });

  dom.btnReconnect.addEventListener('click', () => {
    const active = activeSessionId ? sessions.get(activeSessionId) : null;
    if (active) {
      active.term.writeln('\r\n\x1b[90m⟳ Manuális újracsatlakozás...\x1b[0m');
      connectSessionWebSocket(active);
      active.term.focus();
    } else {
      const server = appContext.getSelectedServer();
      if (server) {
        createSession(server);
      }
    }
  });

  dom.btnClear.addEventListener('click', () => {
    const active = activeSessionId ? sessions.get(activeSessionId) : null;
    if (active) {
      active.term.clear();
      active.term.focus();
    }
  });

  // Automatikus átméretezés figyelése (ablak, oldalsáv, fülváltás)
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => scheduleActiveFit());
    ro.observe(dom.stage);
  } else {
    window.addEventListener('resize', scheduleActiveFit);
  }

  window.addEventListener('pocok:layout-resized', scheduleActiveFit);

  // Globális alkalmazás-események
  window.addEventListener('pocok:server-selected', (e) => {
    const { server } = e.detail || {};
    if (!server) return;

    // Ha már van nyitott munkamenet ehhez a szerverhez, fókuszáljunk rá; egyébként nyissunk újat
    let matchingSession = null;
    for (const s of sessions.values()) {
      if (s.server.id === server.id) {
        matchingSession = s;
      }
    }

    if (matchingSession) {
      activateSession(matchingSession.id);
    } else {
      createSession(server);
    }
  });

  window.addEventListener('pocok:module-activated', (e) => {
    if (e.detail?.moduleId === 'terminal' && activeSessionId) {
      const active = sessions.get(activeSessionId);
      if (active) {
        requestAnimationFrame(() => {
          fitSession(active);
          active.term.focus();
        });
      }
    }
  });

  window.addEventListener('pocok:logged-out', () => {
    closeAllSessions();
  });
}