import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  MapPin,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { DashboardData, KnowledgeNote, TodoCategory } from '../types';
import {
  type AnnotatedEvent,
  type CalendarAgendaDay,
  addDaysIso,
  buildCalendarAgendaDays,
  getNowLineInsertionIndex,
} from '../utils/coreLogic';

export interface CalendarNotesTabProps {
  data: DashboardData;
  budapestIsoDate: string;
  currentHHMM: string;
  dayProgressPercent: number;
  onToggleTodo: (todoId: string) => void;
  onAddTodo: (text: string, category: TodoCategory) => void;
  onAddNote: (note: Omit<KnowledgeNote, 'id' | 'updatedAt'>) => void;
}

export const CalendarNotesTab: React.FC<CalendarNotesTabProps> = ({
  data,
  budapestIsoDate,
  currentHHMM,
  dayProgressPercent,
  onToggleTodo,
  onAddTodo,
  onAddNote,
}) => {
  // 'week' shows all 7+ days; otherwise an explicit YYYY-MM-DD isoDate filters to that single day
  const [selectedView, setSelectedView] = useState<'week' | string>('week');
  const [todoFilter, setTodoFilter] = useState<'Mind' | TodoCategory>('Mind');
  const [newTodoText, setNewTodoText] = useState('');
  const [newTodoCategory, setNewTodoCategory] = useState<TodoCategory>('Egyetem');

  const [noteQuery, setNoteQuery] = useState('');
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteCategory, setNoteCategory] =
    useState<KnowledgeNote['category']>('Recept');
  const [noteContent, setNoteContent] = useState('');
  const [noteError, setNoteError] = useState('');

  const tomorrowIso = useMemo(
    () => addDaysIso(budapestIsoDate, 1),
    [budapestIsoDate]
  );

  const agendaDays = useMemo(
    () =>
      buildCalendarAgendaDays(data.events, budapestIsoDate, currentHHMM, 7),
    [data.events, budapestIsoDate, currentHHMM]
  );

  const stripDays = useMemo(() => agendaDays.slice(0, 7), [agendaDays]);

  const visibleDays = useMemo(() => {
    if (selectedView === 'week') {
      return agendaDays;
    }
    const matching = agendaDays.filter((d) => d.isoDate === selectedView);
    return matching.length > 0 ? matching : agendaDays;
  }, [agendaDays, selectedView]);

  const totalWeekEvents = useMemo(
    () => stripDays.reduce((acc, day) => acc + day.events.length, 0),
    [stripDays]
  );

  const filteredTodos = data.todos.filter((t) =>
    todoFilter === 'Mind' ? true : t.category === todoFilter
  );

  const filteredNotes = data.notes.filter((n) => {
    if (!noteQuery.trim()) return true;
    const q = noteQuery.toLowerCase();
    return (
      n.title.toLowerCase().includes(q) ||
      n.content.toLowerCase().includes(q) ||
      n.category.toLowerCase().includes(q)
    );
  });

  const handleStripDayClick = (isoDate: string) => {
    setSelectedView((prev) => (prev === isoDate ? 'week' : isoDate));
  };

  const handleTodoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTodoText.trim();
    if (!trimmed) return;
    onAddTodo(trimmed, newTodoCategory);
    setNewTodoText('');
  };

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteContent.trim()) {
      setNoteError('Add meg a jegyzet címét és tartalmát.');
      return;
    }
    setNoteError('');
    onAddNote({
      title: noteTitle.trim(),
      category: noteCategory,
      content: noteContent.trim(),
    });
    setNoteTitle('');
    setNoteContent('');
    setShowNoteModal(false);
  };

  const categoryColor = (cat: string) => {
    if (cat === 'Szerver') return 'text-[#3fb950]';
    if (cat === 'Egyetem') return 'text-[#58a6ff]';
    if (cat === 'Edzés') return 'text-[#3fb950]';
    if (cat === 'Étkezés') return 'text-[#d29922]';
    return 'text-[#d29922]';
  };

  const renderNowIndicator = () => (
    <div
      data-testid="calendar-now-line"
      className="flex items-center gap-2 py-1"
      aria-label={`Jelenlegi idő: Most ${currentHHMM}`}
    >
      <span className="flex items-center gap-1.5 rounded-md border border-[#58a6ff]/50 bg-[#58a6ff]/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#58a6ff] tabular-nums shrink-0">
        <span
          className="h-1.5 w-1.5 rounded-full bg-[#58a6ff] animate-pulse"
          aria-hidden="true"
        />
        <span>Most • {currentHHMM}</span>
      </span>
      <div className="h-px flex-1 bg-[#58a6ff]/45" aria-hidden="true" />
    </div>
  );

  const renderEventCard = (ev: AnnotatedEvent) => {
    const isPast = ev.timelineState === 'past';
    const isOngoing = ev.timelineState === 'ongoing';
    const isHighlightedUpcoming =
      !isOngoing &&
      !isPast &&
      Boolean(ev.isNextUpcoming || ev.isNextGlobalUpcoming);

    let cardBorderClass = 'border-[#30363d] bg-[#0d1117]';
    if (isOngoing) {
      cardBorderClass = 'border-[#3fb950]/70 bg-[#3fb950]/[0.08]';
    } else if (isPast) {
      cardBorderClass = 'border-[#30363d]/70 bg-[#0d1117]/70 opacity-60';
    } else if (isHighlightedUpcoming) {
      cardBorderClass = 'border-[#58a6ff]/55 bg-[#58a6ff]/[0.06]';
    } else if (ev.partOfLongBlock) {
      cardBorderClass = 'border-[#d29922]/45 bg-[#0d1117]';
    }

    const timeRangeText = ev.isAllDay
      ? '00:00 – 24:00'
      : `${ev.startTime} – ${ev.endTime}`;
    const hasLocation = ev.location.trim().length > 0;
    const hasDescription = Boolean(ev.description && ev.description.trim());

    return (
      <div className="space-y-1.5">
        {ev.blockHoursLabel && !isPast && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#d29922]/50 bg-[#d29922]/10 px-3 py-2 text-xs font-medium text-[#d29922]"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{ev.blockHoursLabel}</span>
          </div>
        )}

        <article
          className={`rounded-xl border p-3 transition-colors ${cardBorderClass}`}
        >
          {/* Top Metadata Row: Time Range, Duration / All-day Badge, Live State, Category */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`font-mono font-semibold tabular-nums whitespace-nowrap ${
                  isOngoing
                    ? 'text-[#3fb950]'
                    : isPast
                    ? 'text-[#8b949e]'
                    : 'text-[#58a6ff]'
                }`}
              >
                {timeRangeText}
              </span>

              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums whitespace-nowrap ${
                  ev.isAllDay
                    ? 'border-[#d29922]/45 bg-[#d29922]/12 text-[#f0b72f]'
                    : 'border-[#30363d] bg-[#161b22] text-[#c9d1d9]'
                }`}
              >
                {ev.durationLabel}
              </span>

              {isOngoing && (
                <span className="font-mono text-[10px] font-semibold text-[#3fb950] whitespace-nowrap">
                  ● Folyamatban
                </span>
              )}

              {isPast && (
                <span className="font-mono text-[10px] text-[#6e7681] whitespace-nowrap">
                  Lezajlott
                </span>
              )}

              {isHighlightedUpcoming && (
                <span className="font-mono text-[10px] font-medium text-[#58a6ff] tabular-nums whitespace-nowrap">
                  {ev.startsInLabel ?? 'Következő esemény'}
                </span>
              )}
            </div>

            {ev.category && (
              <span
                className={`shrink-0 text-[11px] font-medium whitespace-nowrap ${
                  isPast ? 'text-[#6e7681]' : categoryColor(ev.category)
                }`}
              >
                {ev.category}
              </span>
            )}
          </div>

          {/* Event Title */}
          <h3
            className={`mt-1.5 text-sm font-semibold leading-snug ${
              isPast ? 'text-[#8b949e]' : 'text-[#e6edf3]'
            }`}
          >
            {ev.title}
          </h3>

          {/* Location Row (with MapPin icon, shown only if non-empty) */}
          {hasLocation && (
            <div className="mt-1 flex items-center gap-1.5 text-xs text-[#8b949e]">
              <MapPin
                className="h-3.5 w-3.5 shrink-0 text-[#8b949e]"
                aria-hidden="true"
              />
              <span className="truncate">{ev.location}</span>
            </div>
          )}

          {/* Optional Description */}
          {hasDescription && (
            <p
              className={`mt-1.5 text-xs leading-relaxed ${
                isPast ? 'text-[#6e7681]' : 'text-[#8b949e]'
              }`}
            >
              {ev.description}
            </p>
          )}
        </article>
      </div>
    );
  };

  const renderDaySection = (day: CalendarAgendaDay, index: number) => {
    const nowIdx = day.isToday
      ? getNowLineInsertionIndex(day.events, currentHHMM)
      : -1;

    return (
      <div
        key={day.isoDate}
        data-testid={`agenda-day-${day.isoDate}`}
        className={
          index > 0 ? 'mt-4 pt-4 border-t border-[#30363d]/80' : 'mt-4'
        }
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2
              className={`text-xs sm:text-[13px] font-semibold truncate ${
                day.isToday
                  ? 'text-[#58a6ff]'
                  : day.isTomorrow
                  ? 'text-[#e6edf3]'
                  : 'text-[#c9d1d9]'
              }`}
            >
              {day.sectionTitle}
            </h2>
          </div>

          <span className="shrink-0 font-mono text-[11px] text-[#8b949e] tabular-nums whitespace-nowrap">
            {day.hasEvents ? `${day.events.length} esemény` : '0 esemény'}
          </span>
        </div>

        {!day.hasEvents ? (
          <div className="space-y-2">
            {day.isToday && renderNowIndicator()}
            <div className="rounded-xl border border-dashed border-[#30363d]/80 bg-[#0d1117]/45 px-3.5 py-3 text-xs text-[#8b949e]">
              Nincs rögzített esemény
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {day.events.map((ev, evIdx) => (
              <React.Fragment key={ev.id}>
                {day.isToday && evIdx === nowIdx && renderNowIndicator()}
                {renderEventCard(ev)}
              </React.Fragment>
            ))}
            {day.isToday && nowIdx === day.events.length && renderNowIndicator()}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pb-4">
      {/* Left Column: 7+ Day Detailed Calendar & Timeline */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        <section
          aria-label="Heti részletes naptár és napirend"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          {/* Header + Quick View Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar
                className="h-4 w-4 text-[#58a6ff] shrink-0"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-[#e6edf3] truncate">
                  Napirend & 7 Napos Előretekintés
                </h1>
              </div>
            </div>

            <div
              className="flex items-center gap-1 rounded-xl border border-[#30363d] bg-[#0d1117] p-1"
              role="group"
              aria-label="Naptár nézetváltó"
            >
              <button
                type="button"
                onClick={() => setSelectedView('week')}
                aria-pressed={selectedView === 'week'}
                className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  selectedView === 'week'
                    ? 'bg-[#21262d] text-[#e6edf3]'
                    : 'text-[#8b949e] hover:text-[#e6edf3]'
                }`}
              >
                7 nap ({totalWeekEvents})
              </button>
              <button
                type="button"
                onClick={() => setSelectedView(budapestIsoDate)}
                aria-pressed={selectedView === budapestIsoDate}
                className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  selectedView === budapestIsoDate
                    ? 'bg-[#21262d] text-[#e6edf3]'
                    : 'text-[#8b949e] hover:text-[#e6edf3]'
                }`}
              >
                Ma
              </button>
              <button
                type="button"
                onClick={() => setSelectedView(tomorrowIso)}
                aria-pressed={selectedView === tomorrowIso}
                className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  selectedView === tomorrowIso
                    ? 'bg-[#21262d] text-[#e6edf3]'
                    : 'text-[#8b949e] hover:text-[#e6edf3]'
                }`}
              >
                Holnap
              </button>
            </div>
          </div>

          {/* 7-Day Scrollable Horizontal Day Strip with Event Indicator Dots */}
          <div
            className="mt-3.5 grid grid-flow-col auto-cols-[minmax(42px,1fr)] gap-1 sm:gap-1.5 overflow-x-auto pb-0.5 no-scrollbar"
            role="group"
            aria-label="7 napos gyorsválasztó sáv"
          >
            {stripDays.map((day) => {
              const isSelected = selectedView === day.isoDate;
              const shortTopLabel = day.isToday
                ? 'Ma'
                : day.isTomorrow
                ? 'Hol.'
                : day.weekdayShort;

              return (
                <button
                  key={day.isoDate}
                  type="button"
                  onClick={() => handleStripDayClick(day.isoDate)}
                  aria-pressed={isSelected}
                  aria-label={`${day.sectionTitle} (${day.events.length} esemény)`}
                  className={`flex min-h-[60px] flex-col items-center justify-between rounded-xl border px-1.5 py-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#58a6ff] bg-[#1f6feb]/20 text-[#e6edf3]'
                      : day.isToday
                      ? 'border-[#58a6ff]/45 bg-[#0d1117] text-[#e6edf3] hover:border-[#58a6ff]'
                      : 'border-[#30363d] bg-[#0d1117] text-[#c9d1d9] hover:border-[#8b949e]/60'
                  }`}
                >
                  <span
                    className={`text-[11px] font-medium whitespace-nowrap ${
                      isSelected || day.isToday
                        ? 'text-[#58a6ff]'
                        : 'text-[#8b949e]'
                    }`}
                  >
                    {shortTopLabel}
                  </span>

                  <span className="font-mono text-sm font-bold tabular-nums leading-none">
                    {day.dayOfMonth}
                  </span>

                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      day.hasOngoingEvent
                        ? 'bg-[#3fb950]'
                        : day.hasEvents
                        ? 'bg-[#58a6ff]'
                        : 'bg-transparent'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          {/* Single-day filter notice with 1-click return to full 7-day timeline */}
          {selectedView !== 'week' && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 py-2 text-xs">
              <span className="text-[#8b949e] truncate">
                Szűrt nézet:{' '}
                <strong className="font-semibold text-[#e6edf3]">
                  {visibleDays[0]?.sectionTitle}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedView('week')}
                className="shrink-0 font-medium text-[#58a6ff] hover:underline whitespace-nowrap cursor-pointer"
              >
                Teljes 7 nap mutatása
              </button>
            </div>
          )}

          {/* Live Europe/Budapest Day Progress Bar (SVG — zero inline style attributes) */}
          <div className="mt-3 rounded-xl border border-[#30363d] bg-[#0d1117] p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-[#e6edf3]">
                <Clock
                  className="h-3.5 w-3.5 text-[#58a6ff]"
                  aria-hidden="true"
                />
                <span>Mai nap haladása</span>
                <span className="text-[11px] text-[#8b949e]">(Budapest)</span>
              </div>
              <span className="font-mono font-semibold text-[#58a6ff] tabular-nums">
                {currentHHMM} · {dayProgressPercent}%
              </span>
            </div>
            <svg
              className="mt-2 h-2 w-full overflow-hidden rounded-full border border-[#30363d]/70"
              viewBox="0 0 100 8"
              preserveAspectRatio="none"
              role="progressbar"
              aria-label="Mai nap időbeli haladása"
              aria-valuenow={dayProgressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <rect x="0" y="0" width="100" height="8" fill="#161b22" />
              <rect
                x="0"
                y="0"
                width={Math.max(0, Math.min(100, dayProgressPercent))}
                height="8"
                fill="#58a6ff"
              />
            </svg>
          </div>

          {/* Detailed Day-by-Day Timeline / Agenda List */}
          <div>
            {visibleDays.map((day, idx) => renderDaySection(day, idx))}
          </div>
        </section>
      </div>

      {/* Right Column: Brain Dump Todos & Personal Knowledge Base */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        {/* 2. Brain Dump Todos */}
        <section
          aria-label="Teendők a Brain Dumpból"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckSquare
                className="h-4 w-4 text-[#3fb950]"
                aria-hidden="true"
              />
              <h2 className="text-sm font-semibold text-[#e6edf3]">
                Teendők (Brain Dump)
              </h2>
            </div>
            <span className="font-mono text-xs text-[#8b949e] tabular-nums">
              {data.todos.filter((t) => !t.done).length} nyitott
            </span>
          </div>

          {/* Interactive Category Filter Tabs */}
          <div
            className="mt-3 flex items-center gap-1 overflow-x-auto rounded-xl border border-[#30363d] bg-[#0d1117] p-1"
            role="group"
            aria-label="Teendő kategória szűrő"
          >
            {(['Mind', 'Egyetem', 'Szerver', 'Személyes'] as const).map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setTodoFilter(cat)}
                  className={`h-8 flex-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    todoFilter === cat
                      ? 'bg-[#21262d] text-[#e6edf3]'
                      : 'text-[#8b949e] hover:text-[#e6edf3]'
                  }`}
                >
                  {cat}
                </button>
              )
            )}
          </div>

          {/* Checklist */}
          <div className="mt-3 divide-y divide-[#30363d]">
            {filteredTodos.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#8b949e]">
                Nincs teendő ebben a kategóriában.
              </p>
            ) : (
              filteredTodos.map((todo) => (
                <button
                  key={todo.id}
                  type="button"
                  onClick={() => onToggleTodo(todo.id)}
                  aria-pressed={todo.done}
                  className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-[#21262d]/40 rounded-lg px-1.5 transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        todo.done
                          ? 'border-[#3fb950] bg-[#3fb950] text-[#0d1117]'
                          : 'border-[#30363d] bg-[#0d1117]'
                      }`}
                      aria-hidden="true"
                    >
                      {todo.done && (
                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-sm ${
                          todo.done
                            ? 'line-through text-[#6e7681]'
                            : 'text-[#e6edf3] font-medium'
                        }`}
                      >
                        {todo.text}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8b949e]">
                        <span
                          className={`font-semibold ${categoryColor(
                            todo.category
                          )}`}
                        >
                          {todo.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{todo.createdAt}</span>
                      </div>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Quick Inline Todo Add */}
          <form
            onSubmit={handleTodoSubmit}
            className="mt-3 flex items-center gap-2"
          >
            <label htmlFor="new-todo-category" className="sr-only">
              Kategória
            </label>
            <select
              id="new-todo-category"
              value={newTodoCategory}
              onChange={(e) =>
                setNewTodoCategory(e.target.value as TodoCategory)
              }
              className="h-10 rounded-xl border border-[#30363d] bg-[#0d1117] px-2.5 text-xs text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
            >
              <option value="Egyetem">Egyetem</option>
              <option value="Szerver">Szerver</option>
              <option value="Személyes">Személyes</option>
            </select>
            <label htmlFor="new-todo-input" className="sr-only">
              Új teendő szövege
            </label>
            <input
              id="new-todo-input"
              type="text"
              value={newTodoText}
              onChange={(e) => setNewTodoText(e.target.value)}
              placeholder="Új teendő felvétele..."
              className="h-10 min-w-0 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-xs text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newTodoText.trim()}
              aria-label="Teendő hozzáadása"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#30363d] bg-[#21262d] text-[#e6edf3] hover:border-[#58a6ff] disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </section>

        {/* 3. Personal Knowledge Base / Notes */}
        <section
          aria-label="Személyes tudásbázis és jegyzetek"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#58a6ff]" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#e6edf3]">
                Személyes Tudásbázis
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowNoteModal(true)}
              className="flex h-9 items-center gap-1.5 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-xs font-semibold text-[#58a6ff] hover:border-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Új jegyzet</span>
            </button>
          </div>

          {/* Search Bar */}
          <div className="relative mt-3">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6e7681]"
              aria-hidden="true"
            />
            <label htmlFor="knowledge-search-input" className="sr-only">
              Keresés a jegyzetek között
            </label>
            <input
              id="knowledge-search-input"
              type="search"
              value={noteQuery}
              onChange={(e) => setNoteQuery(e.target.value)}
              placeholder="Keresés: recept, edzésterv, SSH..."
              className="h-10 w-full rounded-xl border border-[#30363d] bg-[#0d1117] pl-9 pr-3 text-xs text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
            />
          </div>

          <div className="mt-3 space-y-2.5">
            {filteredNotes.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#8b949e]">
                Nincs találat a keresésre.
              </p>
            ) : (
              filteredNotes.map((note) => (
                <article
                  key={note.id}
                  className="rounded-xl border border-[#30363d] bg-[#0d1117] p-3"
                >
                  <div className="flex items-center gap-1.5 text-[11px] text-[#8b949e]">
                    <span className="font-semibold text-[#58a6ff]">
                      {note.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {note.updatedAt}
                    </span>
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-[#e6edf3]">
                    {note.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#8b949e]">
                    {note.content}
                  </p>
                </article>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Add Note Modal */}
      {showNoteModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-note-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#30363d] bg-[#161b22] p-5">
            <div className="flex items-center justify-between">
              <h2
                id="new-note-modal-title"
                className="text-base font-semibold text-[#e6edf3]"
              >
                Új tudásbázis jegyzet
              </h2>
              <button
                type="button"
                onClick={() => setShowNoteModal(false)}
                aria-label="Jegyzet ablak bezárása"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleNoteSubmit} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="note-title-input"
                  className="block text-xs font-medium text-[#8b949e]"
                >
                  Jegyzet címe *
                </label>
                <input
                  id="note-title-input"
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="pl. Esti túrós-zabos shake recept"
                  className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="note-category-select"
                  className="block text-xs font-medium text-[#8b949e]"
                >
                  Kategória
                </label>
                <select
                  id="note-category-select"
                  value={noteCategory}
                  onChange={(e) =>
                    setNoteCategory(e.target.value as KnowledgeNote['category'])
                  }
                  className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                >
                  <option value="Recept">Recept</option>
                  <option value="Edzésterv">Edzésterv</option>
                  <option value="Szerver">Szerver</option>
                  <option value="Egyetem">Egyetem</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="note-content-textarea"
                  className="block text-xs font-medium text-[#8b949e]"
                >
                  Tartalom *
                </label>
                <textarea
                  id="note-content-textarea"
                  rows={4}
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Írd le a hozzávalókat, parancsokat vagy edzés jegyzetet..."
                  className="mt-1 w-full rounded-xl border border-[#30363d] bg-[#0d1117] p-3 text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                />
              </div>

              {noteError && (
                <p className="text-xs text-[#f85149]" role="alert">
                  {noteError}
                </p>
              )}

              <div className="mt-4 flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowNoteModal(false)}
                  className="h-11 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] text-sm font-medium text-[#8b949e] hover:text-[#e6edf3]"
                >
                  Mégse
                </button>
                <button
                  type="submit"
                  className="h-11 flex-1 rounded-xl bg-[#58a6ff] text-sm font-semibold text-[#0d1117] hover:bg-[#79c0ff]"
                >
                  Mentés
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
