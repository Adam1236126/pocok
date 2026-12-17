import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Flame,
  Footprints,
  ImagePlus,
  Plus,
  Send,
  Server,
  Sparkles,
  Square,
  Utensils,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  DashboardData,
  MealCardPayload,
  TabId,
} from '../types';
import {
  type CoffeeBanStatus,
  buildCalendarAgendaDays,
  calculateCalorieSummary,
  createDefaultMealSchedule,
  evaluateMealSchedule,
  formatHuNumber,
} from '../utils/coreLogic';
import { CoffeeBanBanner } from './CoffeeBanBanner';

export interface BriefingChatTabProps {
  data: DashboardData;
  budapestIsoDate: string;
  currentHHMM: string;
  coffeeBanStatus: CoffeeBanStatus;
  onSimulateCoffeeBanExpired: () => void;
  onResetCoffeeBan: () => void;
  onCompleteTodayMealSlot: (slotId: string) => void;
  isSendingChat: boolean;
  onStopChatRequest: () => void;
  pendingImageFile: File | null;
  pendingImagePreview: string | null;
  pendingImageMode: 'meal' | 'fridge';
  onClearPendingImage: () => void;
  onOpenCameraPicker: () => void;
  onSendChatMessage: (prompt: string) => Promise<void>;
  onSubmitBrainDump: (text: string) => Promise<void>;
  onAddMealFromCard: (messageId: string, card: MealCardPayload) => Promise<void>;
  onNavigateTab: (tab: TabId) => void;
}

export const BriefingChatTab: React.FC<BriefingChatTabProps> = ({
  data,
  budapestIsoDate,
  currentHHMM,
  coffeeBanStatus,
  onSimulateCoffeeBanExpired,
  onResetCoffeeBan,
  onCompleteTodayMealSlot,
  isSendingChat,
  onStopChatRequest,
  pendingImageFile,
  pendingImagePreview,
  pendingImageMode,
  onClearPendingImage,
  onOpenCameraPicker,
  onSendChatMessage,
  onSubmitBrainDump,
  onAddMealFromCard,
  onNavigateTab,
}) => {
  const [briefingOpen, setBriefingOpen] = useState(true);
  const [brainDumpInput, setBrainDumpInput] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const initialMsgCountRef = useRef<number>(data.messages.length);

  const summary = calculateCalorieSummary(
    data.meals,
    data.baseCalorieGoal,
    data.health.burnedKcal,
    {
      minGoalKcal: data.minCalorieGoal,
      maxGoalKcal: data.maxCalorieGoal,
    }
  );

  const todayMealSlots =
    data.mealSchedules[budapestIsoDate] ?? createDefaultMealSchedule();
  const mealOverview = evaluateMealSchedule(todayMealSlots, currentHHMM);

  const agendaDays = buildCalendarAgendaDays(
    data.events,
    budapestIsoDate,
    currentHHMM,
    7
  );
  const todayAgenda = agendaDays[0];
  const tomorrowAgenda = agendaDays[1];
  const annotatedToday = todayAgenda ? todayAgenda.events : [];
  const ongoingEvent = annotatedToday.find(
    (ev) => ev.timelineState === 'ongoing'
  );
  const nextUpcomingEvent = annotatedToday.find(
    (ev) => ev.timelineState === 'upcoming'
  );
  const nextEvent = ongoingEvent ?? nextUpcomingEvent;
  const remainingTodayCount = annotatedToday.filter(
    (ev) => ev.timelineState !== 'past'
  ).length;
  const firstTomorrowEvent = tomorrowAgenda?.events[0] ?? null;

  const onlineServers = data.servers.filter((s) => s.online).length;
  const criticalTickets = data.tickets.filter(
    (t) => t.severity === 'Critical'
  ).length;

  useEffect(() => {
    if (data.messages.length > initialMsgCountRef.current || isSendingChat) {
      const container = chatScrollRef.current;
      if (container) {
        container.scrollTo({
          top: container.scrollHeight,
          behavior: 'smooth',
        });
      }
      initialMsgCountRef.current = data.messages.length;
    }
  }, [data.messages.length, isSendingChat]);

  const handleBrainDumpForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = brainDumpInput.trim();
    if (!trimmed) return;
    await onSubmitBrainDump(trimmed);
    setBrainDumpInput('');
  };

  const handleChatForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed && !pendingImageFile && !pendingImagePreview) return;
    const defaultImagePrompt =
      pendingImageMode === 'fridge'
        ? 'Elemezd a csatolt hűtőfotót, ismerd fel az alapanyagokat és javasolj belőlük tömegnövelő ételt!'
        : 'Elemezd a csatolt ételfotót / címkét és számold ki a makrókat!';
    const promptToSend = trimmed || defaultImagePrompt;
    setChatInput('');
    await onSendChatMessage(promptToSend);
  };

  const handleQuickPrompt = async (kind: 'shake' | 'photo' | 'server' | 'windows') => {
    if (kind === 'photo') {
      onOpenCameraPicker();
      return;
    }
    const prompts = {
      shake: 'Kérek egy Mentőöv kalóriabomba turmix javaslatot a mai hiányzó kalóriámhoz!',
      server: 'Kérek egy gyors szerver diagnosztikát (recskszerver és Azure VM állapot).',
      windows: 'Mik a mai ideális étkezési ablakok a naptáram alapján?',
    };
    await onSendChatMessage(prompts[kind]);
  };

  const handleCopyCommand = async (messageId: string, command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedMsgId(messageId);
      setTimeout(() => setCopiedMsgId(null), 2000);
    } catch {
      setCopiedMsgId(messageId);
      setTimeout(() => setCopiedMsgId(null), 2000);
    }
  };

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      {/* 1. Collapsible 30-Second Daily Briefing Card */}
      <section
        aria-label="30 másodperces napi briefing"
        className="rounded-2xl border border-[#30363d] bg-[#161b22] p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-sm font-semibold text-[#e6edf3] truncate">
              Napi Briefing
            </h1>
            <span className="text-[#484f58]" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-xs text-[#8b949e] tabular-nums">
              {currentHHMM} · {formatHuNumber(summary.minGoalKcal)}–
              {formatHuNumber(summary.maxGoalKcal)} kcal
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBriefingOpen((prev) => !prev)}
            aria-expanded={briefingOpen}
            aria-label={
              briefingOpen
                ? 'Napi briefing összecsukása'
                : 'Napi briefing lenyitása'
            }
            className="flex h-9 px-2.5 items-center gap-1 rounded-lg text-xs font-medium text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3] transition-colors cursor-pointer"
          >
            <span>{briefingOpen ? 'Elrejtés' : 'Mutatás'}</span>
            {briefingOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Live Béres Csepp 2-hour Coffee Ban Alert in Briefing */}
        {coffeeBanStatus.state !== 'inactive' && (
          <div className="mt-3">
            <CoffeeBanBanner
              status={coffeeBanStatus}
              onSimulateExpired={onSimulateCoffeeBanExpired}
              onResetBan={onResetCoffeeBan}
              compact
            />
          </div>
        )}

        {briefingOpen && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {/* Tile 1: Calorie Balance (2300-2600 kcal target zone) */}
              <button
                type="button"
                onClick={() => onNavigateTab('bulking')}
                className="flex min-h-[76px] flex-col justify-between rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5 text-left hover:border-[#58a6ff]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8b949e]">
                  <Flame className="h-3.5 w-3.5 text-[#58a6ff] shrink-0" aria-hidden="true" />
                  <span className="truncate">Kalória célzóna</span>
                </div>
                <div className="mt-1 min-w-0">
                  <div className="font-mono text-xs sm:text-[13px] font-semibold text-[#e6edf3] tabular-nums truncate">
                    {formatHuNumber(summary.consumedKcal)} /{' '}
                    {formatHuNumber(summary.minGoalKcal)}–
                    {formatHuNumber(summary.maxGoalKcal)}
                  </div>
                  {summary.zoneStatus === 'under' && (
                    <div className="font-mono text-[11px] text-[#58a6ff] tabular-nums truncate">
                      Még {formatHuNumber(summary.missingToMinKcal)} kcal a min. célig
                    </div>
                  )}
                  {summary.zoneStatus === 'in_zone' && (
                    <div className="font-mono text-[11px] font-semibold text-[#3fb950] tabular-nums truncate">
                      Célzónában (2300–2600 kcal)
                    </div>
                  )}
                  {summary.zoneStatus === 'over' && (
                    <div className="font-mono text-[11px] text-[#d29922] tabular-nums truncate">
                      +{formatHuNumber(summary.overMaxKcal)} kcal felső határ felett
                    </div>
                  )}
                </div>
              </button>

              {/* Tile 2: Samsung Health */}
              <button
                type="button"
                onClick={() => onNavigateTab('bulking')}
                className="flex min-h-[76px] flex-col justify-between rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5 text-left hover:border-[#3fb950]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8b949e]">
                  <Footprints className="h-3.5 w-3.5 text-[#3fb950] shrink-0" aria-hidden="true" />
                  <span className="truncate">Samsung Health</span>
                </div>
                <div className="mt-1">
                  <div className="font-mono text-xs sm:text-[13px] font-semibold text-[#e6edf3] tabular-nums">
                    {formatHuNumber(data.health.steps)} lépés
                  </div>
                  <div className="font-mono text-[11px] text-[#3fb950] tabular-nums">
                    +{formatHuNumber(data.health.burnedKcal)} kcal elégetve
                  </div>
                </div>
              </button>

              {/* Tile 3: Next / Ongoing Schedule Event */}
              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className="flex min-h-[76px] flex-col justify-between rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5 text-left hover:border-[#58a6ff]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8b949e]">
                  <CalendarClock className="h-3.5 w-3.5 text-[#58a6ff] shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {ongoingEvent ? 'Aktuális program' : 'Következő program'}
                  </span>
                </div>
                <div className="mt-1 min-w-0">
                  {nextEvent ? (
                    <>
                      <div className="truncate text-xs font-semibold text-[#e6edf3] tabular-nums">
                        {nextEvent.startTime} {nextEvent.title}
                      </div>
                      {ongoingEvent ? (
                        <div className="truncate font-mono text-[11px] font-semibold text-[#3fb950]">
                          ● Folyamatban ({ongoingEvent.endTime}-ig)
                        </div>
                      ) : nextEvent.partOfLongBlock ? (
                        <div className="flex items-center gap-1 text-[11px] font-medium text-[#d29922] truncate">
                          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {nextEvent.startsInLabel
                              ? `${nextEvent.startsInLabel} · vigyél kaját!`
                              : 'vigyél kaját!'}
                          </span>
                        </div>
                      ) : (
                        <div className="truncate text-[11px] text-[#58a6ff] font-mono">
                          {nextEvent.startsInLabel || nextEvent.location}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-xs text-[#8b949e]">
                      Minden mai program lezajlott
                    </div>
                  )}
                </div>
              </button>

              {/* Tile 4: Servers */}
              <button
                type="button"
                onClick={() => onNavigateTab('servers')}
                className="flex min-h-[72px] flex-col justify-between rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5 text-left hover:border-[#3fb950]/50 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8b949e]">
                  <Server className="h-3.5 w-3.5 text-[#3fb950] shrink-0" aria-hidden="true" />
                  <span className="truncate">Szerverek</span>
                </div>
                  <div className="mt-1">
                  <div className="font-mono text-xs sm:text-[13px] font-semibold text-[#e6edf3] tabular-nums">
                    {onlineServers}/{data.servers.length} Online
                  </div>
                  <div
                    className={`font-mono text-[11px] tabular-nums ${
                      criticalTickets > 0 ? 'text-[#f85149]' : 'text-[#8b949e]'
                    }`}
                  >
                    {criticalTickets} Kritikus jegy · {data.tickets.length} nyitott
                  </div>
                </div>
              </button>
            </div>

            {/* Compact Today & Tomorrow Agenda Preview + 1-Click Full 7-Day Calendar Jump */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 py-2.5">
              <div className="flex min-w-0 flex-1 items-center gap-2.5 text-xs">
                <Calendar
                  className="h-4 w-4 shrink-0 text-[#58a6ff]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[#c9d1d9]">
                    <span className="font-semibold text-[#e6edf3]">
                      Ma:
                    </span>
                    <span className="font-mono tabular-nums text-[#8b949e]">
                      {remainingTodayCount > 0
                        ? `${remainingTodayCount} hátralévő (${annotatedToday.length} összesen)`
                        : annotatedToday.length > 0
                        ? `${annotatedToday.length} lezajlott`
                        : 'nincs esemény'}
                    </span>
                    <span className="text-[#484f58]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-[#e6edf3]">
                      Holnap:
                    </span>
                    <span className="truncate text-[#8b949e]">
                      {tomorrowAgenda && tomorrowAgenda.events.length > 0
                        ? `${tomorrowAgenda.events.length} esemény${
                            firstTomorrowEvent
                              ? ` (${firstTomorrowEvent.startTime} ${firstTomorrowEvent.title})`
                              : ''
                          }`
                        : 'nincs esemény'}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab('calendar')}
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#58a6ff]/40 bg-[#58a6ff]/10 px-2.5 text-[11px] font-semibold text-[#58a6ff] hover:bg-[#58a6ff] hover:text-[#0d1117] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>7 napos naptár</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* Scheduled Meal Reminder Row in Briefing */}
            {mealOverview.primarySlot && (
              <div
                className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                  mealOverview.hasOverdue
                    ? 'border-[#d29922]/55 bg-[#d29922]/10'
                    : 'border-[#30363d] bg-[#0d1117]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onNavigateTab('bulking')}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                >
                  <Clock
                    className={`h-4 w-4 shrink-0 ${
                      mealOverview.hasOverdue
                        ? 'text-[#d29922]'
                        : 'text-[#58a6ff]'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {mealOverview.hasOverdue ? (
                        <span className="font-semibold text-[#f0b72f]">
                          ⚠️ Esedékes / Elmaradt étkezés!
                        </span>
                      ) : (
                        <span className="text-[#8b949e]">Következő étkezés:</span>
                      )}
                      <span className="font-mono font-bold text-[#e6edf3] tabular-nums">
                        {mealOverview.primarySlot.time}{' '}
                        {mealOverview.primarySlot.label}
                      </span>
                    </div>
                    {mealOverview.primarySlot.note && (
                      <p className="truncate text-[11px] text-[#8b949e]">
                        {mealOverview.primarySlot.note}
                      </p>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onCompleteTodayMealSlot(mealOverview.primarySlot!.id)
                  }
                  className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#3fb950]/45 bg-[#3fb950]/15 px-2.5 text-[11px] font-semibold text-[#3fb950] hover:bg-[#3fb950] hover:text-[#0d1117] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Megvolt</span>
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* 2. Brain Dump Quick Capture Bar */}
      <form
        onSubmit={handleBrainDumpForm}
        aria-label="Gyors gondolat és teendő rögzítő"
        className="flex items-center gap-2 rounded-2xl border border-[#30363d] bg-[#161b22] p-2"
      >
        <label htmlFor="brain-dump-input" className="sr-only">
          Gyors gondolat, teendő vagy súly bedobása
        </label>
        <input
          id="brain-dump-input"
          type="text"
          value={brainDumpInput}
          onChange={(e) => setBrainDumpInput(e.target.value)}
          placeholder="Brain Dump: pl. '59.5 kg reggel' vagy 'megnézni docker backupot'..."
          className="h-10 min-w-0 flex-1 rounded-xl bg-[#0d1117] px-3 text-xs sm:text-sm text-[#e6edf3] placeholder:text-[#6e7681] border border-transparent focus:border-[#58a6ff] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!brainDumpInput.trim()}
          aria-label="Brain Dump rögzítése"
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#21262d] px-3.5 text-xs font-semibold text-[#e6edf3] border border-[#30363d] hover:border-[#58a6ff] hover:text-[#58a6ff] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="whitespace-nowrap">Bedobás</span>
        </button>
      </form>

      {/* 3. Agent Chat Stream & Input Console */}
      <section
        aria-label="PocokCore Agent Chat"
        className="flex flex-col rounded-2xl border border-[#30363d] bg-[#161b22] overflow-hidden"
      >
        <div
          ref={chatScrollRef}
          className="max-h-[46vh] sm:max-h-[50vh] min-h-[280px] overflow-y-auto p-3.5 space-y-3.5"
        >
          {data.messages.map((msg: ChatMessage) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isUser ? 'items-end' : 'items-start'
                }`}
              >
                <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] text-[#8b949e]">
                  <span>{isUser ? 'Te' : 'PocokCore Agent'}</span>
                  {msg.model && !isUser && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] text-[#58a6ff]">
                        {msg.model}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{msg.timestamp}</span>
                </div>

                <div
                  className={`max-w-[92%] sm:max-w-[82%] rounded-2xl p-3 text-sm leading-relaxed ${
                    isUser
                      ? 'bg-[#1f6feb]/20 border border-[#58a6ff]/35 text-[#e6edf3]'
                      : msg.interrupted
                      ? 'bg-[#0d1117]/75 border border-[#d29922]/40 text-[#8b949e]'
                      : 'bg-[#0d1117] border border-[#30363d] text-[#e6edf3]'
                  }`}
                >
                  {msg.imageUrl && (
                    <div className="mb-2.5 overflow-hidden rounded-xl border border-[#30363d] bg-[#161b22]">
                      {!brokenImages[msg.id] ? (
                        <img
                          src={msg.imageUrl}
                          alt={msg.imageLabel || 'Csatolt ételfotó'}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [msg.id]: true }))
                          }
                          className="max-h-48 w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-28 items-center justify-center gap-2 bg-[#161b22] px-4 text-xs text-[#8b949e]">
                          <Utensils className="h-4 w-4 text-[#58a6ff]" aria-hidden="true" />
                          <span>{msg.imageLabel || 'Csatolt ételfotó'}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <p
                    className={`whitespace-pre-line text-[13px] sm:text-sm ${
                      msg.interrupted ? 'italic text-[#8b949e]' : ''
                    }`}
                  >
                    {msg.text}
                  </p>

                  {msg.mealCard && (
                    <div className="mt-3 rounded-xl border border-[#30363d] bg-[#161b22] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-xs sm:text-sm font-semibold text-[#e6edf3]">
                            {msg.mealCard.name}
                          </h3>
                          <p className="mt-0.5 text-[11px] text-[#8b949e]">
                            {msg.mealCard.portion}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-bold text-[#3fb950] tabular-nums">
                          {formatHuNumber(msg.mealCard.calories)} kcal
                        </span>
                      </div>

                      <div className="mt-2.5 grid grid-cols-3 gap-2 border-y border-[#30363d] py-2 text-center font-mono text-xs tabular-nums">
                        <div>
                          <div className="text-[10px] text-[#8b949e]">Fehérje</div>
                          <div className="font-semibold text-[#e6edf3]">
                            {msg.mealCard.proteinG} g
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#8b949e]">Szénhidrát</div>
                          <div className="font-semibold text-[#e6edf3]">
                            {msg.mealCard.carbsG} g
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#8b949e]">Zsír</div>
                          <div className="font-semibold text-[#e6edf3]">
                            {msg.mealCard.fatG} g
                          </div>
                        </div>
                      </div>

                      {msg.mealCard.ingredients && msg.mealCard.ingredients.length > 0 && (
                        <ul className="mt-2 space-y-0.5 text-[11px] text-[#8b949e]">
                          {msg.mealCard.ingredients.map((ing, i) => (
                            <li key={i}>• {ing}</li>
                          ))}
                        </ul>
                      )}

                      <button
                        type="button"
                        disabled={msg.mealCard.addedToDay}
                        onClick={() => onAddMealFromCard(msg.id, msg.mealCard!)}
                        className={`mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          msg.mealCard.addedToDay
                            ? 'border border-[#3fb950]/40 bg-[#3fb950]/15 text-[#3fb950] cursor-default'
                            : 'bg-[#3fb950] text-[#0d1117] hover:bg-[#56d364]'
                        }`}
                      >
                        {msg.mealCard.addedToDay ? (
                          <>
                            <Check className="h-4 w-4" aria-hidden="true" />
                            <span>Hozzáadva a mai naphoz</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            <span>Hozzáadás a naphoz</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {msg.commandCard && (
                    <div className="mt-3 rounded-xl border border-[#30363d] bg-[#161b22] p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#e6edf3] truncate">
                          {msg.commandCard.title}
                        </span>
                        <span className="font-mono text-[11px] text-[#8b949e] shrink-0">
                          {msg.commandCard.host}
                        </span>
                      </div>
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0d1117] p-2.5 font-mono text-[11px] leading-relaxed text-[#79c0ff] border border-[#30363d]">
                        <code>{msg.commandCard.command}</code>
                      </pre>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyCommand(msg.id, msg.commandCard!.command)
                        }
                        className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[#30363d] bg-[#21262d] text-xs font-medium text-[#e6edf3] hover:border-[#58a6ff] transition-colors cursor-pointer"
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#3fb950]" aria-hidden="true" />
                            <span className="text-[#3fb950]">Parancs másolva</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-[#58a6ff]" aria-hidden="true" />
                            <span>Parancs másolása</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {isSendingChat && (
            <div className="flex items-center gap-2 px-1 text-xs text-[#8b949e]">
              <Sparkles className="h-3.5 w-3.5 text-[#58a6ff] animate-spin" aria-hidden="true" />
              <span>PocokCore Agent válaszol...</span>
            </div>
          )}
        </div>

        {/* Quick Command Buttons */}
        <div className="border-t border-[#30363d] bg-[#0d1117]/60 px-3 py-2">
          <div
            className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar"
            role="group"
            aria-label="Agent gyorsparancsok"
          >
            <button
              type="button"
              onClick={() => handleQuickPrompt('shake')}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#161b22] px-3 text-xs font-medium text-[#e6edf3] hover:border-[#3fb950] hover:text-[#3fb950] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>🥤 Mentőöv kalóriabomba</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickPrompt('photo')}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#161b22] px-3 text-xs font-medium text-[#e6edf3] hover:border-[#58a6ff] hover:text-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5 text-[#58a6ff]" aria-hidden="true" />
              <span>Ételfotó / Címke</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickPrompt('server')}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#161b22] px-3 text-xs font-medium text-[#e6edf3] hover:border-[#58a6ff] hover:text-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Server className="h-3.5 w-3.5 text-[#3fb950]" aria-hidden="true" />
              <span>Szerver diagnosztika</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickPrompt('windows')}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#161b22] px-3 text-xs font-medium text-[#e6edf3] hover:border-[#58a6ff] hover:text-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
            >
              <CalendarClock className="h-3.5 w-3.5 text-[#58a6ff]" aria-hidden="true" />
              <span>Mai étkezési ablakok</span>
            </button>
          </div>
        </div>

        {/* Pending Attached Image Preview Strip */}
        {pendingImagePreview && (
          <div className="flex items-center justify-between gap-3 border-t border-[#30363d] bg-[#0d1117] px-3 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={pendingImagePreview}
                alt="Feltöltésre váró fotó"
                className="h-10 w-10 rounded-lg object-cover border border-[#30363d]"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#e6edf3]">
                  {pendingImageFile?.name || 'Csatolt fotó'}
                </p>
                <p className="text-[11px] text-[#3fb950]">
                  {pendingImageMode === 'fridge'
                    ? 'Hűtőfotó — alapanyag-felismerésre és receptre kész'
                    : 'Ételfotó — makró- és címkeelemzésre kész'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearPendingImage}
              aria-label="Csatolt kép eltávolítása"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Chat Input Bar */}
        <form
          onSubmit={handleChatForm}
          className="flex items-center gap-2 border-t border-[#30363d] bg-[#161b22] p-2.5"
        >
          <button
            type="button"
            onClick={onOpenCameraPicker}
            aria-label="Kamera vagy képfeltöltés megnyitása"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#30363d] bg-[#0d1117] text-[#58a6ff] hover:border-[#58a6ff] transition-colors cursor-pointer"
          >
            <ImagePlus className="h-5 w-5" aria-hidden="true" />
          </button>

          <label htmlFor="agent-chat-input" className="sr-only">
            Üzenet az AI Agentnek
          </label>
          <input
            id="agent-chat-input"
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="Kérdezd a PocokCore Agentet vagy küldj ételfotót..."
            className="h-11 min-w-0 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] px-3.5 text-sm text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
          />

          {isSendingChat ? (
            <button
              type="button"
              onClick={onStopChatRequest}
              aria-label="AI kérés leállítása"
              className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#f85149]/65 bg-[#f85149]/15 px-3.5 text-xs font-semibold text-[#f85149] hover:bg-[#f85149] hover:text-[#0d1117] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Leállítás</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!chatInput.trim() && !pendingImageFile && !pendingImagePreview}
              aria-label="Üzenet küldése"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#58a6ff] text-[#0d1117] hover:bg-[#79c0ff] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <Send className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
            </button>
          )}
        </form>
      </section>
    </div>
  );
};
