const ISSUE_ANALYSIS_PROMPT =
  'Elemezd a csatolt hibajegyet, és adj konkrét, lépésről lépésre követhető javítási tervet, biztonságos kódrészleteket (bash/Python/JS), valamint egy ellenőrző parancsot az újrateszteléshez!';

const CSRF_HEADER = { 'X-Requested-With': 'PocokPanel' };
const MAX_REMEDIATION_CHARS = 50000;
const MAX_BACKEND_CONTEXT_CHARS = 15000;
const STORAGE_KEY_MODEL = 'pocok_ai_selected_model';
const SYSTEM_PROMPT_OVERHEAD_CHARS = 750;

const FALLBACK_MODELS = [
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    price_label: 'Free tier | ~$0.075 / 1M in, ~$0.30 / 1M out (tájékoztató)',
    description: 'Gyors log- és hibajegy-elemzéshez, minimális késleltetéssel',
    input_price_per_m: 0.075,
    output_price_per_m: 0.3,
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    price_label: 'Free tier | ~$0.15 / 1M in, ~$0.60 / 1M out (tájékoztató)',
    description: 'Általános kódoláshoz, hibakereséshez és napi DevOps feladatokhoz',
    input_price_per_m: 0.15,
    output_price_per_m: 0.6,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    price_label: 'Fizetős / Korlátozott | ~$1.25 / 1M in, ~$5.00 / 1M out (tájékoztató)',
    description: 'Mély biztonsági audithoz, architektúrához és összetett refaktoráláshoz',
    input_price_per_m: 1.25,
    output_price_per_m: 5.0,
  },
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeGetStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}

function safeSetStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (_) {
    // Privát böngészési mód esetén ignorálható
  }
}

function formatCompactOptionPrice(modelInfo) {
  const inPrice = Number(modelInfo.input_price_per_m || 0);
  if (inPrice <= 0) return 'Egyedi';
  return `~$${inPrice}/1M`;
}

function calculateUsageEstimate(inputChars, outputChars, modelInfo) {
  const inTokens = Math.max(1, Math.ceil(inputChars / 4));
  const outTokens = Math.max(1, Math.ceil(outputChars / 4));
  const totalTokens = inTokens + outTokens;

  const inRate = Number(modelInfo?.input_price_per_m ?? 0.15);
  const outRate = Number(modelInfo?.output_price_per_m ?? 0.6);
  const costUsd = (inTokens / 1_000_000) * inRate + (outTokens / 1_000_000) * outRate;

  let costStr;
  if (costUsd < 0.00005) {
    costStr = '<$0.0001';
  } else if (costUsd < 0.01) {
    costStr = `~$${costUsd.toFixed(4)}`;
  } else {
    costStr = `~$${costUsd.toFixed(3)}`;
  }

  const hasFreeTier = String(modelInfo?.price_label || '')
    .toLowerCase()
    .includes('free');

  const summaryText = hasFreeTier
    ? `~${totalTokens.toLocaleString('hu-HU')} token • becsült költség: ${costStr} (Free tier keretben)`
    : `~${totalTokens.toLocaleString('hu-HU')} token • becsült költség: ${costStr}`;

  const tooltipText = `Becsült bemenet: ~${inTokens.toLocaleString(
    'hu-HU'
  )} token, kimenet: ~${outTokens.toLocaleString(
    'hu-HU'
  )} token (karakterszám alapján számolva, tájékoztató adat).`;

  return { summaryText, tooltipText };
}

/**
 * Transzparens Proxy a globális xterm.js Terminal konstruktorra,
 * hogy a terminal.js módosítása nélkül is elérjük az aktív xterm példány
 * pufferét (olvasáshoz) és paste() metódusát (beillesztéshez).
 */
function installXtermInstanceTracker() {
  if (!window.Terminal || window.Terminal.__pocokAiTracked) {
    return;
  }
  const OriginalTerminal = window.Terminal;
  const TrackedTerminal = new Proxy(OriginalTerminal, {
    construct(Target, args, newTarget) {
      const instance = Reflect.construct(Target, args, newTarget);
      const originalOpen = instance.open.bind(instance);
      instance.open = function (parentEl) {
        const result = originalOpen(parentEl);
        if (parentEl) {
          parentEl.__pocokTerm = instance;
        }
        return result;
      };
      return instance;
    },
  });
  TrackedTerminal.__pocokAiTracked = true;
  window.Terminal = TrackedTerminal;
}

function getActiveXterm() {
  const stage = document.getElementById('terminal-stage');
  if (!stage) return null;
  for (const child of stage.children) {
    if (
      child.id !== 'terminal-empty-state' &&
      !child.classList.contains('hidden') &&
      child.__pocokTerm
    ) {
      return child.__pocokTerm;
    }
  }
  return null;
}

function getActiveTerminalTitle() {
  const tabsWrap = document.getElementById('terminal-session-tabs');
  if (!tabsWrap) return 'aktív terminál';
  const activeTab = tabsWrap.querySelector('.bg-vscode-bg');
  return activeTab?.textContent?.trim() || 'aktív terminál';
}

function readXtermLastLines(term, lineCount = 50) {
  const buf = term?.buffer?.active;
  if (!buf) return '';

  let lastNonEmpty = buf.length - 1;
  while (lastNonEmpty >= 0) {
    const line = buf.getLine(lastNonEmpty);
    const text = line ? line.translateToString(true) : '';
    if (text.trim().length > 0) break;
    lastNonEmpty -= 1;
  }
  if (lastNonEmpty < 0) return '';

  const start = Math.max(0, lastNonEmpty - lineCount + 1);
  const collected = [];
  for (let i = start; i <= lastNonEmpty; i++) {
    const line = buf.getLine(i);
    collected.push(line ? line.translateToString(true) : '');
  }
  return collected.join('\n');
}

function formatInlineMarkdown(escapedLine) {
  return escapedLine
    .replace(
      /`([^`]+)`/g,
      '<code class="px-1 py-0.5 rounded bg-vscode-bg border border-vscode-border/70 font-mono text-[11px] text-[#ce9178]">$1</code>'
    )
    .replace(
      /\*\*([^*]+)\*\*/g,
      '<strong class="font-semibold text-vscode-bright">$1</strong>'
    )
    .replace(/\*([^*]+)\*/g, '<em class="italic">$1</em>');
}

function renderProseBlock(rawSegment) {
  const lines = rawSegment.split('\n');
  const htmlParts = [];
  let inList = false;

  for (const rawLine of lines) {
    const escaped = escapeHtml(rawLine);
    const trimmed = escaped.trim();

    if (!trimmed) {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      continue;
    }

    if (trimmed.startsWith('### ')) {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      htmlParts.push(
        `<h4 class="text-xs font-semibold text-vscode-bright mt-2.5 mb-1">${formatInlineMarkdown(
          trimmed.slice(4)
        )}</h4>`
      );
    } else if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      const headingText = trimmed.replace(/^#+\s+/, '');
      htmlParts.push(
        `<h3 class="text-xs font-bold text-vscode-bright mt-3 mb-1">${formatInlineMarkdown(
          headingText
        )}</h3>`
      );
    } else if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul class="list-disc pl-4 space-y-1 my-1.5">');
        inList = true;
      }
      const itemText = trimmed.replace(/^([-*]|\d+\.)\s+/, '');
      htmlParts.push(
        `<li class="leading-relaxed">${formatInlineMarkdown(itemText)}</li>`
      );
    } else {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
      htmlParts.push(
        `<p class="leading-relaxed my-1.5">${formatInlineMarkdown(escaped)}</p>`
      );
    }
  }

  if (inList) {
    htmlParts.push('</ul>');
  }

  return htmlParts.join('');
}

/**
 * XSS-biztos Markdown és kódblokk renderelő.
 */
function renderMarkdownMessage(markdownText, snippetStore) {
  const fenceRegex = /```([a-zA-Z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let html = '';
  let match;

  while ((match = fenceRegex.exec(markdownText)) !== null) {
    if (match.index > lastIndex) {
      html += renderProseBlock(markdownText.slice(lastIndex, match.index));
    }

    const langRaw = (match[1] || '').trim().toLowerCase();
    const codeRaw = match[2].replace(/\r?\n$/, '');
    const isBash = ['bash', 'sh', 'shell', 'zsh'].includes(langRaw);
    const displayLang = langRaw || 'text';

    const snippetId = `snip-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 9)}`;
    snippetStore.set(snippetId, codeRaw);

    const pasteBtnHtml = isBash
      ? `<button
           type="button"
           data-paste-terminal="${snippetId}"
           title="Parancs átküldése az aktív terminálba (Enter nélkül)"
           class="px-2 py-0.5 rounded bg-vscode-accent hover:bg-vscode-accentHover text-white text-[10px] font-sans font-medium flex items-center gap-1 transition-colors"
         >
           <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
             <polyline points="4 17 10 11 4 5" />
             <line x1="12" y1="19" x2="20" y2="19" />
           </svg>
           <span>Beillesztés a terminálba</span>
         </button>`
      : '';

    html += `
      <div class="my-2.5 rounded border border-vscode-border bg-[#161616] overflow-hidden">
        <div class="px-2.5 py-1.5 bg-vscode-titlebar border-b border-vscode-subtle flex items-center justify-between gap-2">
          <span class="text-[10px] font-mono uppercase tracking-wider text-vscode-muted">${escapeHtml(
            displayLang
          )}</span>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              data-copy-code="${snippetId}"
              class="px-2 py-0.5 rounded bg-vscode-active hover:bg-vscode-hover text-vscode-text hover:text-white text-[10px] font-sans transition-colors"
            >
              Másolás
            </button>
            ${pasteBtnHtml}
          </div>
        </div>
        <pre class="p-2.5 overflow-x-auto font-mono text-[11px] leading-relaxed text-[#d4d4d4] select-text"><code>${escapeHtml(
          codeRaw
        )}</code></pre>
      </div>
    `;

    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < markdownText.length) {
    html += renderProseBlock(markdownText.slice(lastIndex));
  }

  return html;
}

function prepareSafeCommandForTerminal(rawCode, hasBracketedPaste) {
  const cleaned = String(rawCode || '').replace(/[\r\n]+$/g, '').trim();
  if (!cleaned) return '';

  const lines = cleaned.split(/\r?\n/);

  if (lines.length === 1) {
    return lines[0].replace(/^\$\s+/, '');
  }

  if (hasBracketedPaste) {
    return lines.join('\n');
  }

  const executableLines = lines
    .map((l) => l.trim().replace(/^\$\s+/, ''))
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  return executableLines.join(' && ');
}

function buildStructuredIssueContext(issueData) {
  const hasId = typeof issueData.id === 'number' && issueData.id > 0;
  const idPrefix = hasId ? `Hibajegy #${issueData.id}` : 'Hibajegy (piszkozat)';
  const titleStr = String(issueData.title || 'Névtelen bejegyzés').trim();
  const sevStr = String(issueData.severity || 'Info').trim();

  const rawLabel = `${idPrefix}: ${titleStr} [${sevStr}]`;
  const safeLabel =
    rawLabel.length > 280 ? `${rawLabel.slice(0, 277)}...` : rawLabel;

  const contentLines = [
    `=== BIZTONSÁGI / HIBAJEGY ADATLAP ===`,
    `Azonosító: ${hasId ? `#${issueData.id}` : 'Új (még nem mentett piszkozat)'}`,
    `Cím: ${titleStr}`,
    `Típus (Kategória): ${issueData.category || 'Egyéb'}`,
    `Súlyosság: ${sevStr}`,
    `Érintett modul: ${issueData.module || 'Egyéb'}`,
    `Jelenlegi státusz: ${issueData.status || 'Nyitott'}`,
    '',
    `--- RÉSZLETES LEÍRÁS ---`,
    String(issueData.description || 'Nincs megadva.').trim(),
    '',
    `--- REPRODUKÁLÁSI LÉPÉSEK ÉS PROOF OF CONCEPT (PoC) ---`,
    String(issueData.reproduction_steps || '').trim() || 'Nincs megadva.',
    '',
    `--- JELENLEGI JAVÍTÁSI TERV / PATCH JEGYZET ---`,
    String(issueData.remediation_notes || '').trim() || 'Még nincs kitöltve.',
  ];

  return {
    type: 'custom',
    label: safeLabel,
    content: contentLines.join('\n'),
  };
}

export function initAiModule(appContext) {
  installXtermInstanceTracker();

  const mainEl = document.querySelector('main');
  const workspaceRow = mainEl?.parentElement;
  const aiTabBtn = document.querySelector('[data-module="ai"]');

  if (!workspaceRow || !mainEl) {
    console.error('A fő munkaterület konténer nem található az AI panelhez.');
    return;
  }

  const legacyPlaceholder = document.getElementById('module-view-ai');
  if (legacyPlaceholder) {
    legacyPlaceholder.classList.add('hidden');
  }

  const drawer = document.createElement('aside');
  drawer.id = 'ai-side-drawer';
  drawer.style.width = '435px';
  drawer.className =
    'hidden h-full bg-vscode-sidebar border-l border-vscode-subtle shrink-0 flex-row min-w-[320px] max-w-[720px] relative select-none';

  drawer.innerHTML = `
    <!-- Bal szélén húzható átméretező sáv -->
    <div id="ai-drawer-resizer" class="w-1 h-full bg-vscode-subtle hover:bg-vscode-accent cursor-col-resize shrink-0 transition-colors"></div>

    <!-- Panel tartalom -->
    <div class="flex-1 flex flex-col min-w-0 h-full">
      <!-- Fejléc modellválasztóval -->
      <div class="h-9 px-2.5 bg-vscode-titlebar border-b border-vscode-subtle flex items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-1.5 shrink-0">
          <svg class="w-4 h-4 text-vscode-accent shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2Z" />
          </svg>
          <span class="text-xs font-semibold text-vscode-bright">Pocok AI</span>
        </div>

        <div class="flex items-center gap-1 min-w-0 flex-1 justify-end">
          <select
            id="ai-model-select"
            aria-label="Gemini modell kiválasztása"
            class="min-w-0 max-w-[235px] px-2 py-0.5 rounded bg-vscode-bg border border-vscode-border text-[11px] font-mono text-vscode-bright focus:outline-none focus:border-vscode-accent truncate cursor-pointer"
          ></select>

          <button
            id="ai-btn-clear"
            type="button"
            title="Beszélgetés törlése"
            class="p-1 rounded hover:bg-vscode-active text-vscode-muted hover:text-white transition-colors shrink-0"
          >
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            </svg>
          </button>
          <button
            id="ai-btn-close"
            type="button"
            title="AI panel összecsukása"
            class="p-1 rounded hover:bg-vscode-active text-vscode-muted hover:text-white transition-colors shrink-0"
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      <!-- Kiválasztott modell ajánlása és díjszabási sávja -->
      <div id="ai-model-meta-bar" class="px-3 py-1.5 bg-vscode-sidebar border-b border-vscode-subtle text-[10px] space-y-0.5 shrink-0">
        <div id="ai-model-desc" class="text-vscode-text font-medium truncate"></div>
        <div id="ai-model-price" class="font-mono text-vscode-muted truncate"></div>
      </div>

      <!-- API kulcs hiányzó figyelmeztetés -->
      <div id="ai-config-warning" class="hidden px-3 py-2 bg-vscode-warning/15 border-b border-vscode-warning/40 text-[11px] text-vscode-warning leading-snug">
        A backend <code>.env</code> fájljában nincs beállítva a <code>GEMINI_API_KEY</code>!
      </div>

      <!-- Üzenetfolyam -->
      <div id="ai-messages-list" class="flex-1 overflow-y-auto p-3 space-y-3 bg-vscode-bg/60">
        <!-- Üdvözlő állapot -->
        <div id="ai-welcome-state" class="py-6 px-2 text-center space-y-3">
          <div class="w-10 h-10 rounded-lg bg-vscode-sidebar border border-vscode-border mx-auto flex items-center justify-center text-vscode-accent">
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5L12 2Z" />
            </svg>
          </div>
          <div>
            <p class="text-xs font-semibold text-vscode-bright">Linux / DevOps / Security AI</p>
            <p class="text-[11px] text-vscode-muted mt-1 leading-relaxed">
              Válassz a feladatnak megfelelő Gemini modellt fent, csatolj fájlt, terminál kimenetet, Docker logot vagy küldj át egy hibajegyet az Audit fülről!
            </p>
          </div>
          <div class="flex flex-col gap-1.5 pt-2 text-left">
            <button type="button" data-quick-prompt="Elemezd a csatolt kimenetet, és mondd meg, mi okozza a hibát!" class="px-3 py-2 rounded bg-vscode-sidebar hover:bg-vscode-hover border border-vscode-subtle text-[11px] text-vscode-text transition-colors">
              → Elemezd a csatolt kimenetet / hibaüzenetet
            </button>
            <button type="button" data-quick-prompt="Milyen parancsokkal ellenőrizhetem a szerver biztonsági állapotát és a nyitott portokat?" class="px-3 py-2 rounded bg-vscode-sidebar hover:bg-vscode-hover border border-vscode-subtle text-[11px] text-vscode-text transition-colors">
              → Szerver biztonsági és port ellenőrzés
            </button>
            <button type="button" data-quick-prompt="Mutasd meg, mely folyamatok foglalják legtöbb CPU-t és memóriát jelenleg!" class="px-3 py-2 rounded bg-vscode-sidebar hover:bg-vscode-hover border border-vscode-subtle text-[11px] text-vscode-text transition-colors">
              → Legtöbb erőforrást használó folyamatok keresése
            </button>
          </div>
        </div>
      </div>

      <!-- Kontextus csatolók és beviteli sáv -->
      <div class="p-2.5 bg-vscode-sidebar border-t border-vscode-subtle space-y-2 shrink-0">
        <!-- Csatolt kontextus előnézeti címke -->
        <div id="ai-attached-chip" class="hidden px-2.5 py-1.5 rounded bg-vscode-accent/15 border border-vscode-accent/40 text-[11px] items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="text-vscode-accent shrink-0">📎</span>
            <span id="ai-attached-label" class="font-mono text-vscode-bright truncate"></span>
          </div>
          <button id="ai-attached-remove" type="button" title="Csatolás eltávolítása" class="text-vscode-muted hover:text-white px-1">
            ✕
          </button>
        </div>

        <!-- Egykattintásos kontextus-csatoló gombok -->
        <div class="flex flex-wrap items-center gap-1">
          <button
            id="ai-ctx-file"
            type="button"
            title="A Monaco Editorban jelenleg nyitott fájl csatolása"
            class="px-2 py-1 rounded bg-vscode-bg hover:bg-vscode-hover border border-vscode-border text-[11px] text-vscode-text hover:text-white flex items-center gap-1 transition-colors"
          >
            <svg class="w-3 h-3 text-vscode-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            <span>Aktív fájl csatolása</span>
          </button>

          <button
            id="ai-ctx-terminal"
            type="button"
            title="Az aktív terminál utolsó ~50 sorának csatolása"
            class="px-2 py-1 rounded bg-vscode-bg hover:bg-vscode-hover border border-vscode-border text-[11px] text-vscode-text hover:text-white flex items-center gap-1 transition-colors"
          >
            <svg class="w-3 h-3 text-vscode-success" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="4 17 10 11 4 5" />
              <line x1="12" y1="19" x2="20" y2="19" />
            </svg>
            <span>Terminál kimenet</span>
          </button>

          <button
            id="ai-ctx-docker"
            type="button"
            title="A megnyitott vagy legutóbbi Docker konténer log csatolása"
            class="px-2 py-1 rounded bg-vscode-bg hover:bg-vscode-hover border border-vscode-border text-[11px] text-vscode-text hover:text-white flex items-center gap-1 transition-colors"
          >
            <svg class="w-3 h-3 text-[#38bdf8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
            </svg>
            <span>Docker log</span>
          </button>
        </div>

        <!-- Chat űrlap -->
        <form id="ai-chat-form" class="flex items-end gap-1.5">
          <textarea
            id="ai-chat-input"
            rows="2"
            placeholder="Kérdezz a szerverről... (Enter: küldés, Shift+Enter: új sor)"
            class="flex-1 px-2.5 py-2 rounded bg-vscode-bg border border-vscode-border text-xs text-vscode-bright placeholder-vscode-muted focus:outline-none focus:border-vscode-accent resize-none leading-relaxed"
          ></textarea>
          <button
            id="ai-chat-submit"
            type="submit"
            title="Üzenet küldése"
            class="h-9 px-3 rounded bg-vscode-accent hover:bg-vscode-accentHover text-white text-xs font-semibold flex items-center justify-center transition-colors disabled:opacity-40 shrink-0"
          >
            Küldés
          </button>
        </form>
      </div>

      <!-- Panelen belüli mini értesítés -->
      <div id="ai-toast" class="hidden absolute bottom-28 left-3 right-3 z-30 px-3 py-2 rounded shadow-lg border text-xs bg-vscode-titlebar"></div>
    </div>
  `;

  workspaceRow.appendChild(drawer);

  const els = {
    resizer: document.getElementById('ai-drawer-resizer'),
    modelSelect: document.getElementById('ai-model-select'),
    modelDesc: document.getElementById('ai-model-desc'),
    modelPrice: document.getElementById('ai-model-price'),
    btnClear: document.getElementById('ai-btn-clear'),
    btnClose: document.getElementById('ai-btn-close'),
    configWarning: document.getElementById('ai-config-warning'),
    messagesList: document.getElementById('ai-messages-list'),
    welcomeState: document.getElementById('ai-welcome-state'),
    attachedChip: document.getElementById('ai-attached-chip'),
    attachedLabel: document.getElementById('ai-attached-label'),
    attachedRemove: document.getElementById('ai-attached-remove'),
    btnCtxFile: document.getElementById('ai-ctx-file'),
    btnCtxTerminal: document.getElementById('ai-ctx-terminal'),
    btnCtxDocker: document.getElementById('ai-ctx-docker'),
    chatForm: document.getElementById('ai-chat-form'),
    chatInput: document.getElementById('ai-chat-input'),
    chatSubmit: document.getElementById('ai-chat-submit'),
    toast: document.getElementById('ai-toast'),
  };

  const aiState = {
    isOpen: false,
    sending: false,
    statusChecked: false,
    apiConfigured: true,
    defaultModelId: 'gemini-2.5-flash',
    modelsMap: new Map(), // modelId -> AiModelInfo
    history: [], // [{ role: 'user' | 'model', content: string }]
    attachedContext: null, // { type, label, content, relatedIssueId?: number | null }
    lastDockerLog: null, // { title, content }
    codeSnippets: new Map(),
    toastTimer: null,
  };

  // --- Modellválasztó lista és díjszabási sáv kezelése ---

  function syncModelMetaDisplay() {
    const selectedId = els.modelSelect.value;
    const info = aiState.modelsMap.get(selectedId);
    if (!info) return;

    els.modelDesc.textContent = info.description;
    els.modelDesc.title = info.description;
    els.modelPrice.textContent = info.price_label;
    els.modelPrice.title = info.price_label;
    els.modelSelect.title = `${info.label}\nAjánlás: ${info.description}\nDíjszabás: ${info.price_label}`;
  }

  function populateModelSelector(modelsList, defaultModelId) {
    aiState.modelsMap.clear();
    while (els.modelSelect.firstChild) {
      els.modelSelect.removeChild(els.modelSelect.firstChild);
    }

    for (const m of modelsList) {
      aiState.modelsMap.set(m.id, m);
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.label} — ${formatCompactOptionPrice(m)}`;
      opt.title = `${m.description} (${m.price_label})`;
      els.modelSelect.appendChild(opt);
    }

    aiState.defaultModelId = defaultModelId || modelsList[0]?.id || 'gemini-2.5-flash';
    const storedModel = safeGetStorage(STORAGE_KEY_MODEL);

    if (storedModel && aiState.modelsMap.has(storedModel)) {
      els.modelSelect.value = storedModel;
    } else if (aiState.modelsMap.has(aiState.defaultModelId)) {
      els.modelSelect.value = aiState.defaultModelId;
      safeSetStorage(STORAGE_KEY_MODEL, aiState.defaultModelId);
    } else if (modelsList.length > 0) {
      els.modelSelect.value = modelsList[0].id;
    }

    syncModelMetaDisplay();
  }

  // Kezdeti feltöltés a helyi definíciókból (majd a /api/ai/status pontosítja)
  populateModelSelector(FALLBACK_MODELS, 'gemini-2.5-flash');

  els.modelSelect.addEventListener('change', () => {
    safeSetStorage(STORAGE_KEY_MODEL, els.modelSelect.value);
    syncModelMetaDisplay();
  });

  // --- Docker log figyelő ---
  function attachDockerLogObserver() {
    const logsPre = document.getElementById('docker-logs-pre');
    if (!logsPre) return;

    const observer = new MutationObserver(() => {
      const text = (logsPre.innerText || logsPre.textContent || '').trim();
      if (
        !text ||
        text === 'Logok betöltése...' ||
        text.includes('[A konténer még nem írt naplókimenetet.]')
      ) {
        return;
      }
      const title =
        document.getElementById('docker-logs-title')?.textContent?.trim() ||
        'Docker konténer';
      aiState.lastDockerLog = { title, content: text };
    });

    observer.observe(logsPre, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }
  attachDockerLogObserver();

  function showMiniToast(msg, isError = false) {
    if (aiState.toastTimer) clearTimeout(aiState.toastTimer);
    els.toast.textContent = String(msg || '');
    els.toast.className = `absolute bottom-28 left-4 right-4 z-30 px-3 py-2 rounded shadow-xl border text-xs ${
      isError
        ? 'bg-vscode-sidebar border-vscode-danger text-vscode-danger'
        : 'bg-vscode-sidebar border-vscode-accent text-vscode-bright'
    }`;
    els.toast.classList.remove('hidden');
    aiState.toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 3400);
  }

  function syncAiTabButtonHighlight() {
    if (!aiTabBtn) return;
    if (aiState.isOpen) {
      aiTabBtn.classList.remove(
        'bg-vscode-tabinactive',
        'text-vscode-muted',
        'border-t-transparent'
      );
      aiTabBtn.classList.add(
        'bg-vscode-active',
        'text-white',
        'border-t-vscode-accent'
      );
    } else {
      aiTabBtn.classList.remove(
        'bg-vscode-active',
        'text-white',
        'border-t-vscode-accent',
        'bg-vscode-bg'
      );
      aiTabBtn.classList.add(
        'bg-vscode-tabinactive',
        'text-vscode-muted',
        'border-t-transparent'
      );
    }
  }

  async function checkAiBackendStatus() {
    if (aiState.statusChecked) {
      return aiState.apiConfigured;
    }
    try {
      const res = await fetch('/api/ai/status');
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        return false;
      }
      if (!res.ok) return aiState.apiConfigured;

      const data = await res.json();
      aiState.statusChecked = true;
      aiState.apiConfigured = Boolean(data.configured);

      if (Array.isArray(data.available_models) && data.available_models.length > 0) {
        populateModelSelector(
          data.available_models,
          data.default_model || data.model
        );
      }

      if (!aiState.apiConfigured) {
        els.configWarning.classList.remove('hidden');
      } else {
        els.configWarning.classList.add('hidden');
      }
      return aiState.apiConfigured;
    } catch (_) {
      return aiState.apiConfigured;
    }
  }

  function toggleDrawer(forceState = null) {
    const nextState = forceState !== null ? forceState : !aiState.isOpen;
    aiState.isOpen = nextState;

    if (aiState.isOpen) {
      drawer.classList.remove('hidden');
      drawer.classList.add('flex');
      checkAiBackendStatus();
      setTimeout(() => els.chatInput.focus(), 40);
    } else {
      drawer.classList.add('hidden');
      drawer.classList.remove('flex');
    }

    syncAiTabButtonHighlight();
    window.dispatchEvent(new CustomEvent('pocok:layout-resized'));
  }

  // --- Kontextus csatoló funkciók ---

  function setAttachedContext(ctx) {
    aiState.attachedContext = ctx;
    if (!ctx) {
      els.attachedChip.classList.add('hidden');
      els.attachedChip.classList.remove('flex');
      els.attachedLabel.textContent = '';
      return;
    }

    const len = ctx.content.length;
    const sizeNote =
      len > MAX_BACKEND_CONTEXT_CHARS
        ? '15k kar.-ra vágva'
        : `${len.toLocaleString('hu-HU')} kar.`;
    els.attachedLabel.textContent = `${ctx.label} (${sizeNote})`;
    els.attachedChip.classList.remove('hidden');
    els.attachedChip.classList.add('flex');
    els.chatInput.focus();
  }

  els.btnCtxFile.addEventListener('click', () => {
    const editors = window.monaco?.editor?.getEditors?.() || [];
    const activeModel = editors[0]?.getModel?.();
    const pathText =
      document.getElementById('editor-footer-path')?.textContent?.trim() || '';

    if (!activeModel || !pathText || pathText === 'Nincs aktív fájl') {
      showMiniToast('Nincs megnyitott fájl a Szerkesztő & SFTP fülön.', true);
      return;
    }

    const content = activeModel.getValue();
    setAttachedContext({
      type: 'file',
      label: pathText,
      content,
    });
    showMiniToast(`Fájl csatolva: ${pathText}`);
  });

  els.btnCtxTerminal.addEventListener('click', () => {
    const term = getActiveXterm();
    if (!term) {
      showMiniToast('Nincs aktív SSH terminál munkamenet.', true);
      return;
    }

    const output = readXtermLastLines(term, 50);
    if (!output.trim()) {
      showMiniToast('Az aktív terminál puffere jelenleg üres.', true);
      return;
    }

    const title = getActiveTerminalTitle();
    setAttachedContext({
      type: 'terminal',
      label: `${title} (utolsó ~50 sor)`,
      content: output,
    });
    showMiniToast(`Terminál kimenet csatolva (${title}).`);
  });

  els.btnCtxDocker.addEventListener('click', () => {
    const logsModal = document.getElementById('docker-logs-modal');
    const logsPre = document.getElementById('docker-logs-pre');
    if (logsModal && !logsModal.classList.contains('hidden') && logsPre) {
      const liveText = (logsPre.innerText || logsPre.textContent || '').trim();
      const title =
        document.getElementById('docker-logs-title')?.textContent?.trim() ||
        'Docker konténer';
      if (liveText && liveText !== 'Logok betöltése...') {
        aiState.lastDockerLog = { title, content: liveText };
      }
    }

    if (!aiState.lastDockerLog || !aiState.lastDockerLog.content) {
      showMiniToast(
        'Még nincs megnyitott Docker log. Nyisd meg egy konténer logját a Docker fülön!',
        true
      );
      return;
    }

    setAttachedContext({
      type: 'docker_log',
      label: `Docker: ${aiState.lastDockerLog.title}`,
      content: aiState.lastDockerLog.content,
    });
    showMiniToast(`Docker log csatolva (${aiState.lastDockerLog.title}).`);
  });

  els.attachedRemove.addEventListener('click', () => setAttachedContext(null));

  // --- AI javaslat hozzáfűzése a hibajegy remediation_notes mezőjéhez ---

  async function appendReplyToIssueRemediation(issueId, replyMarkdown, btnEl) {
    btnEl.disabled = true;
    const originalText = btnEl.textContent;
    btnEl.textContent = 'Mentés a hibajegybe...';

    try {
      const listRes = await fetch('/api/issues');
      if (listRes.status === 401) {
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        throw new Error('Hitelesítés szükséges.');
      }
      if (!listRes.ok) {
        throw new Error('Nem sikerült lekérni a hibajegy aktuális állapotát.');
      }

      const listData = await listRes.json();
      const targetIssue = (listData.items || []).find((i) => i.id === issueId);
      if (!targetIssue) {
        throw new Error(`A(z) #${issueId} hibajegy már nem található az adatbázisban.`);
      }

      const existingNotes = String(targetIssue.remediation_notes || '').trim();
      const timestamp = new Date().toLocaleString('hu-HU');
      const headerLine = `=== [Gemini AI Javítási Terv — ${timestamp}] ===`;
      let combinedNotes = existingNotes
        ? `${existingNotes}\n\n${headerLine}\n${replyMarkdown}`
        : `${headerLine}\n${replyMarkdown}`;

      if (combinedNotes.length > MAX_REMEDIATION_CHARS) {
        combinedNotes = combinedNotes.slice(0, MAX_REMEDIATION_CHARS);
      }

      const patchRes = await fetch(
        `/api/issues/${encodeURIComponent(issueId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...CSRF_HEADER,
          },
          body: JSON.stringify({
            remediation_notes: combinedNotes,
          }),
        }
      );

      if (patchRes.status === 401) {
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        throw new Error('Hitelesítés szükséges.');
      }
      if (!patchRes.ok) {
        const errPayload = await patchRes.json().catch(() => ({}));
        throw new Error(errPayload.detail || 'A hibajegy frissítése sikertelen.');
      }

      const updatedIssue = await patchRes.json();

      btnEl.textContent = `✓ Hozzáfűzve a(z) #${issueId} hibajegyhez`;
      btnEl.className =
        'w-full px-2.5 py-1.5 rounded bg-vscode-success/20 text-vscode-success border border-vscode-success/40 text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-default';

      showMiniToast(`Javítási terv elmentve a(z) #${issueId} hibajegyhez!`);

      window.dispatchEvent(
        new CustomEvent('pocok:issue-updated', {
          detail: { issue: updatedIssue },
        })
      );
    } catch (err) {
      btnEl.disabled = false;
      btnEl.textContent = originalText;
      showMiniToast(err.message, true);
    }
  }

  // --- Üzenetek megjelenítése és kódblokk gombok ---

  function scrollChatToBottom() {
    requestAnimationFrame(() => {
      els.messagesList.scrollTop = els.messagesList.scrollHeight;
    });
  }

  function appendUserBubble(text, attachedLabel = '') {
    els.welcomeState.classList.add('hidden');

    const wrap = document.createElement('div');
    wrap.className = 'flex flex-col items-end gap-1';

    const attachHtml = attachedLabel
      ? `<span class="text-[10px] font-mono text-vscode-accent bg-vscode-accent/10 border border-vscode-accent/30 rounded px-2 py-0.5 max-w-full truncate">
           📎 ${escapeHtml(attachedLabel)}
         </span>`
      : '';

    wrap.innerHTML = `
      ${attachHtml}
      <div class="max-w-[90%] rounded-md px-3 py-2 bg-vscode-accent/20 border border-vscode-accent/40 text-xs text-vscode-bright whitespace-pre-wrap break-words select-text leading-relaxed">${escapeHtml(
        text
      )}</div>
    `;

    els.messagesList.appendChild(wrap);
    scrollChatToBottom();
  }

  function appendLoadingBubble(modelLabel) {
    const el = document.createElement('div');
    el.className =
      'rounded-md px-3 py-2.5 bg-vscode-sidebar border border-vscode-subtle text-xs text-vscode-muted flex items-center gap-2';

    const dot = document.createElement('span');
    dot.className = 'w-2 h-2 rounded-full bg-vscode-accent animate-ping shrink-0';

    const txt = document.createElement('span');
    txt.textContent = `${modelLabel} elemzi a kérést...`;

    el.appendChild(dot);
    el.appendChild(txt);
    els.messagesList.appendChild(el);
    scrollChatToBottom();
    return el;
  }

  function appendModelBubble(markdownReply, options = {}) {
    const {
      wasTruncated = false,
      relatedIssueId = null,
      usedModelId = null,
      inputCharsEstimate = 0,
    } = options;

    els.welcomeState.classList.add('hidden');

    const card = document.createElement('div');
    card.className =
      'rounded-md px-3 py-2.5 bg-vscode-sidebar border border-vscode-subtle text-xs text-vscode-text select-text overflow-hidden';

    const truncNotice = wasTruncated
      ? '<div class="mb-2 text-[10px] font-mono text-vscode-warning">ℹ A csatolt kontextus 15 000 karakterre lett rövidítve.</div>'
      : '';

    const bodyDiv = document.createElement('div');
    bodyDiv.innerHTML =
      truncNotice + renderMarkdownMessage(markdownReply, aiState.codeSnippets);
    card.appendChild(bodyDiv);

    // Másolás gombok bekötése
    bodyDiv.querySelectorAll('[data-copy-code]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-copy-code');
        const raw = aiState.codeSnippets.get(id) || '';
        try {
          await navigator.clipboard.writeText(raw);
          const orig = btn.textContent;
          btn.textContent = 'Másolva!';
          setTimeout(() => {
            btn.textContent = orig;
          }, 1400);
        } catch (_) {
          showMiniToast('Vágólapra másolás sikertelen.', true);
        }
      });
    });

    // "Beillesztés a terminálba" gombok bekötése (\r NÉLKÜL!)
    bodyDiv.querySelectorAll('[data-paste-terminal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-paste-terminal');
        const rawCode = aiState.codeSnippets.get(id) || '';

        const term = getActiveXterm();
        if (!term) {
          showMiniToast(
            'Nincs nyitott SSH terminál! Válassz szervert a Terminál fülön.',
            true
          );
          return;
        }

        const hasBracketed = Boolean(term.modes?.bracketedPasteMode);
        const safeCmd = prepareSafeCommandForTerminal(rawCode, hasBracketed);
        if (!safeCmd) return;

        if (
          typeof appContext.getActiveModule === 'function' &&
          appContext.getActiveModule() !== 'terminal'
        ) {
          document.querySelector('[data-module="terminal"]')?.click();
        }

        term.paste(safeCmd);
        requestAnimationFrame(() => term.focus());
        showMiniToast(
          'Parancs beillesztve a terminálba (nyomj Entert a futtatáshoz).'
        );
      });
    });

    // Ha mentett hibajegy elemzésére érkezett válasz, hozzáfűző gomb megjelenítése (XSS-biztos DOM API)
    if (typeof relatedIssueId === 'number' && relatedIssueId > 0) {
      const actionWrap = document.createElement('div');
      actionWrap.className = 'mt-3 pt-2.5 border-t border-vscode-subtle';

      const appendBtn = document.createElement('button');
      appendBtn.type = 'button';
      appendBtn.className =
        'w-full px-2.5 py-1.5 rounded bg-vscode-accent/15 hover:bg-vscode-accent text-[#4fc1ff] hover:text-white border border-vscode-accent/40 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors';
      appendBtn.textContent = `⊕ Hozzáfűzés a(z) #${relatedIssueId} hibajegy javítási tervéhez`;

      appendBtn.addEventListener('click', () => {
        appendReplyToIssueRemediation(relatedIssueId, markdownReply, appendBtn);
      });

      actionWrap.appendChild(appendBtn);
      card.appendChild(actionWrap);
    }

    // Diszkrét modellnév + becsült token és költség lábléc (XSS-biztos DOM API)
    if (usedModelId) {
      const modelInfo = aiState.modelsMap.get(usedModelId);
      const usage = calculateUsageEstimate(
        inputCharsEstimate,
        markdownReply.length,
        modelInfo
      );

      const metaFooter = document.createElement('div');
      metaFooter.className =
        'mt-2.5 pt-2 border-t border-vscode-subtle/60 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono text-vscode-muted';
      metaFooter.title = usage.tooltipText;

      const modelTag = document.createElement('span');
      modelTag.className = 'text-vscode-text font-medium';
      modelTag.textContent = modelInfo ? modelInfo.label : usedModelId;

      const costTag = document.createElement('span');
      costTag.textContent = usage.summaryText;

      metaFooter.appendChild(modelTag);
      metaFooter.appendChild(costTag);
      card.appendChild(metaFooter);
    }

    els.messagesList.appendChild(card);
    scrollChatToBottom();
  }

  // --- Chat küldés ---

  async function sendChatMessage(rawText) {
    const message = String(rawText || '').trim();
    if (!message || aiState.sending) return;

    const server = appContext.getSelectedServer();
    const kernelText =
      document.getElementById('stats-kernel-label')?.textContent?.trim() || '';
    const serverSystem =
      kernelText && !kernelText.startsWith('Várakozás') ? kernelText : '';

    const selectedModelId = els.modelSelect.value || aiState.defaultModelId;
    const selectedModelObj = aiState.modelsMap.get(selectedModelId);

    const relatedIssueId =
      typeof aiState.attachedContext?.relatedIssueId === 'number'
        ? aiState.attachedContext.relatedIssueId
        : null;

    const contextToSend = aiState.attachedContext
      ? {
          type: aiState.attachedContext.type,
          label: aiState.attachedContext.label,
          content: aiState.attachedContext.content,
        }
      : null;

    // Bemeneti karakterszám becslése (system prompt + előzmények + max 15k kontextus + üzenet)
    const historyChars = aiState.history.reduce(
      (sum, item) => sum + (item.content?.length || 0),
      0
    );
    const contextChars = contextToSend
      ? Math.min(MAX_BACKEND_CONTEXT_CHARS, contextToSend.content.length)
      : 0;
    const totalInputChars =
      SYSTEM_PROMPT_OVERHEAD_CHARS +
      historyChars +
      contextChars +
      message.length;

    els.chatInput.value = '';
    setAttachedContext(null);

    appendUserBubble(message, contextToSend ? contextToSend.label : '');
    const loaderEl = appendLoadingBubble(
      selectedModelObj ? selectedModelObj.label : selectedModelId
    );

    aiState.sending = true;
    els.chatSubmit.disabled = true;

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          model: selectedModelId,
          history: aiState.history,
          server_id: server?.id || null,
          server_name: server?.name || null,
          server_system: serverSystem || null,
          context: contextToSend,
        }),
      });

      if (res.status === 401) {
        loaderEl.remove();
        window.dispatchEvent(new CustomEvent('pocok:unauthorized'));
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `HTTP hiba (${res.status})`);
      }

      loaderEl.remove();
      appendModelBubble(data.reply, {
        wasTruncated: Boolean(data.context_truncated),
        relatedIssueId,
        usedModelId: data.model || selectedModelId,
        inputCharsEstimate: totalInputChars,
      });

      aiState.history.push({ role: 'user', content: message });
      aiState.history.push({ role: 'model', content: data.reply });
      if (aiState.history.length > 24) {
        aiState.history = aiState.history.slice(-24);
      }
    } catch (err) {
      loaderEl.remove();
      showMiniToast(err.message, true);
      appendModelBubble(`**Hiba történt:** ${err.message}`);
    } finally {
      aiState.sending = false;
      els.chatSubmit.disabled = false;
      els.chatInput.focus();
    }
  }

  // --- KOMMUNIKÁCIÓS HÍD A HIBAGYŰJTŐ (ISSUES) MODULHOZ ---

  async function openAiWithIssueContext(issueData) {
    if (!issueData || typeof issueData !== 'object') return;

    if (!aiState.isOpen) {
      toggleDrawer(true);
    }

    const structuredCtx = buildStructuredIssueContext(issueData);
    setAttachedContext({
      ...structuredCtx,
      relatedIssueId:
        typeof issueData.id === 'number' && issueData.id > 0
          ? issueData.id
          : null,
    });

    els.chatInput.value = ISSUE_ANALYSIS_PROMPT;

    const isConfigured = await checkAiBackendStatus();
    if (!isConfigured) {
      els.configWarning.classList.remove('hidden');
      showMiniToast(
        'A GEMINI_API_KEY nincs beállítva a .env fájlban! A kontextus és a prompt előkészítve.',
        true
      );
      return;
    }

    if (aiState.sending) {
      showMiniToast(
        'Egy AI válasz generálása még folyamatban van. A hibajegy előkészítve a küldéshez!',
        false
      );
      return;
    }

    await sendChatMessage(els.chatInput.value);
  }

  window.openAiWithIssueContext = openAiWithIssueContext;

  window.addEventListener('pocok:ask-ai', (e) => {
    if (e.detail?.issue) {
      openAiWithIssueContext(e.detail.issue);
    }
  });

  // --- Általános eseménykezelők ---

  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChatMessage(els.chatInput.value);
  });

  els.chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage(els.chatInput.value);
    }
  });

  els.btnClose.addEventListener('click', () => toggleDrawer(false));

  els.btnClear.addEventListener('click', () => {
    aiState.history = [];
    aiState.codeSnippets.clear();
    setAttachedContext(null);
    Array.from(els.messagesList.children).forEach((child) => {
      if (child.id !== 'ai-welcome-state') {
        child.remove();
      }
    });
    els.welcomeState.classList.remove('hidden');
  });

  drawer.querySelectorAll('[data-quick-prompt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.chatInput.value = btn.getAttribute('data-quick-prompt') || '';
      els.chatInput.focus();
    });
  });

  els.resizer.addEventListener('mousedown', (startEvt) => {
    startEvt.preventDefault();
    const startX = startEvt.clientX;
    const startWidth = drawer.getBoundingClientRect().width;

    const onMove = (moveEvt) => {
      const delta = startX - moveEvt.clientX;
      const nextWidth = Math.min(720, Math.max(320, startWidth + delta));
      drawer.style.width = `${nextWidth}px`;
      window.dispatchEvent(new CustomEvent('pocok:layout-resized'));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.dispatchEvent(new CustomEvent('pocok:layout-resized'));
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  });

  if (aiTabBtn) {
    aiTabBtn.addEventListener(
      'click',
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleDrawer();
      },
      true
    );
  }

  window.addEventListener('pocok:toggle-ai', () => toggleDrawer());

  window.addEventListener('pocok:module-activated', () => {
    syncAiTabButtonHighlight();
  });

  window.addEventListener('pocok:logged-out', () => {
    toggleDrawer(false);
    els.btnClear.click();
    aiState.lastDockerLog = null;
    aiState.statusChecked = false;
  });
}