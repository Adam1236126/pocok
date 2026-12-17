import React, { useState } from 'react';
import { AlertTriangle, Check, Plus, Utensils, X } from 'lucide-react';
import type { MealPrefillDraft, ScheduledMealSlot } from '../types';
import {
  createDefaultMealSchedule,
  getLocalIsoDate,
  timeToMinutes,
} from '../utils/coreLogic';

export interface MealScheduleSectionProps {
  mealSchedules: Record<string, ScheduledMealSlot[]>;
  currentHHMM: string;
  onSaveScheduleForDate: (
    dateIso: string,
    slots: ScheduledMealSlot[]
  ) => Promise<void>;
  onPrefillMealLog: (draft: MealPrefillDraft) => void;
}

export const MealScheduleSection: React.FC<MealScheduleSectionProps> = ({
  mealSchedules,
  currentHHMM,
  onSaveScheduleForDate,
  onPrefillMealLog,
}) => {
  const todayIso = getLocalIsoDate(0);
  const tomorrowIso = getLocalIsoDate(1);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [justCheckedSlot, setJustCheckedSlot] = useState<{
    id: string;
    label: string;
    time: string;
  } | null>(null);

  const slots: ScheduledMealSlot[] =
    mealSchedules[selectedDate] ?? createDefaultMealSchedule();

  const isToday = selectedDate === todayIso;
  const nowMinutes = timeToMinutes(currentHHMM);

  const updateSlot = async (
    slotId: string,
    patch: Partial<ScheduledMealSlot>
  ) => {
    const nextSlots = slots.map((s) =>
      s.id === slotId ? { ...s, ...patch } : s
    );
    await onSaveScheduleForDate(selectedDate, nextSlots);
  };

  const handleToggleCompleted = async (slot: ScheduledMealSlot) => {
    const nextCompleted = !slot.completed;
    await updateSlot(slot.id, {
      completed: nextCompleted,
      completedAt: nextCompleted ? currentHHMM : undefined,
    });
    if (nextCompleted) {
      setJustCheckedSlot({
        id: slot.id,
        label: slot.label,
        time: slot.time,
      });
    } else if (justCheckedSlot?.id === slot.id) {
      setJustCheckedSlot(null);
    }
  };

  const coreSlots = slots.filter((s) => !s.optional);
  const completedCoreCount = coreSlots.filter((s) => s.completed).length;
  const completedOptionalCount = slots.filter(
    (s) => s.optional && s.completed
  ).length;

  return (
    <section
      aria-label="Napi étkezési ütemterv és emlékeztetők"
      className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm sm:text-base font-semibold text-[#e6edf3]">
              ⏰{' '}
              {isToday
                ? 'Mai étkezési ütemterv'
                : `Étkezési ütemterv (${selectedDate})`}
            </h2>
            <span className="rounded-md border border-[#30363d] bg-[#0d1117] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#3fb950] tabular-nums whitespace-nowrap">
              {completedCoreCount}/{coreSlots.length} teljesítve
              {completedOptionalCount > 0
                ? ` (+${completedOptionalCount} opc.)`
                : ''}
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#8b949e]">
            Időzítési emlékeztető checklist — a kipipálás nem ad hozzá
            automatikusan becsült kalóriát a naplóhoz.
          </p>
        </div>

        {/* Date Selector: Today / Tomorrow / Custom Calendar Date */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="flex items-center rounded-xl border border-[#30363d] bg-[#0d1117] p-1"
            role="group"
            aria-label="Étkezési ütemterv napválasztó"
          >
            <button
              type="button"
              onClick={() => setSelectedDate(todayIso)}
              className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                selectedDate === todayIso
                  ? 'bg-[#21262d] text-[#e6edf3]'
                  : 'text-[#8b949e] hover:text-[#e6edf3]'
              }`}
            >
              Ma
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(tomorrowIso)}
              className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                selectedDate === tomorrowIso
                  ? 'bg-[#21262d] text-[#e6edf3]'
                  : 'text-[#8b949e] hover:text-[#e6edf3]'
              }`}
            >
              Holnap
            </button>
          </div>

          <label htmlFor="schedule-date-picker" className="sr-only">
            Naptári nap kiválasztása
          </label>
          <input
            id="schedule-date-picker"
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDate(e.target.value);
            }}
            className="h-10 rounded-xl border border-[#30363d] bg-[#0d1117] px-2.5 font-mono text-xs text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none cursor-pointer"
          />
        </div>
      </div>

      {/* Immediate Feedback Strip with 1-Click Calorie Log Action */}
      {justCheckedSlot && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#3fb950]/50 bg-[#3fb950]/10 px-3 py-2.5"
        >
          <div className="flex items-center gap-2 text-xs text-[#e6edf3]">
            <Check className="h-4 w-4 shrink-0 text-[#3fb950]" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-[#3fb950]">
                {justCheckedSlot.label}
              </strong>{' '}
              kipipálva az ütemtervben
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onPrefillMealLog({
                  name: justCheckedSlot.label,
                  time: justCheckedSlot.time,
                });
                setJustCheckedSlot(null);
              }}
              className="flex h-8 items-center gap-1 rounded-lg bg-[#3fb950] px-2.5 text-xs font-semibold text-[#0d1117] hover:bg-[#56d364] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Naplózás kalóriával</span>
            </button>
            <button
              type="button"
              onClick={() => setJustCheckedSlot(null)}
              aria-label="Értesítés bezárása"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Meal Slots List */}
      <div className="mt-3.5 space-y-2.5">
        {slots.map((slot) => {
          const isOverdue =
            isToday &&
            !slot.completed &&
            timeToMinutes(slot.time) <= nowMinutes;

          return (
            <div
              key={slot.id}
              className={`rounded-xl border p-3 transition-colors ${
                slot.completed
                  ? 'border-[#3fb950]/40 bg-[#0d1117]/65'
                  : isOverdue
                  ? 'border-[#d29922]/60 bg-[#d29922]/8'
                  : 'border-[#30363d] bg-[#0d1117]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleCompleted(slot)}
                  aria-pressed={slot.completed}
                  aria-label={`${slot.label} étkezés pipálása`}
                  className="flex min-h-[38px] items-center gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      slot.completed
                        ? 'border-[#3fb950] bg-[#3fb950] text-[#0d1117]'
                        : 'border-[#30363d] bg-[#161b22]'
                    }`}
                    aria-hidden="true"
                  >
                    {slot.completed && (
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    )}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-sm font-semibold ${
                        slot.completed
                          ? 'line-through text-[#8b949e]'
                          : 'text-[#e6edf3]'
                      }`}
                    >
                      {slot.label}
                    </span>
                    {slot.optional && (
                      <span className="text-[11px] text-[#8b949e]">
                        · opcionális
                      </span>
                    )}
                    {slot.completed && slot.completedAt && (
                      <span className="rounded border border-[#3fb950]/35 bg-[#3fb950]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#3fb950] tabular-nums">
                        ✓ {slot.completedAt}
                      </span>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1.5">
                  {slot.completed && (
                    <button
                      type="button"
                      onClick={() =>
                        onPrefillMealLog({
                          name: slot.label,
                          time: slot.time,
                        })
                      }
                      aria-label={`${slot.label} naplózása kalóriával`}
                      className="flex h-9 items-center gap-1 rounded-lg border border-[#30363d] bg-[#161b22] px-2 text-[11px] font-medium text-[#58a6ff] hover:border-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Utensils className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Naplózás</span>
                    </button>
                  )}
                  {isOverdue && (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-[#d29922] whitespace-nowrap">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Esedékes!</span>
                    </span>
                  )}
                  <label
                    htmlFor={`time-${selectedDate}-${slot.id}`}
                    className="sr-only"
                  >
                    {slot.label} időpontja
                  </label>
                  <input
                    id={`time-${selectedDate}-${slot.id}`}
                    type="time"
                    value={slot.time}
                    onChange={(e) =>
                      updateSlot(slot.id, { time: e.target.value })
                    }
                    className="h-9 rounded-lg border border-[#30363d] bg-[#161b22] px-2 font-mono text-xs font-medium text-[#e6edf3] tabular-nums focus:border-[#58a6ff] focus:outline-none cursor-pointer"
                  />
                </div>
              </div>

              {/* Per-day manual note input */}
              <div className="mt-2">
                <label
                  htmlFor={`note-${selectedDate}-${slot.id}`}
                  className="sr-only"
                >
                  {slot.label} megjegyzés
                </label>
                <input
                  id={`note-${selectedDate}-${slot.id}`}
                  type="text"
                  value={slot.note}
                  onChange={(e) =>
                    updateSlot(slot.id, { note: e.target.value })
                  }
                  placeholder="Megjegyzés erre a napra (pl. labor miatt 15:00-kor)..."
                  className="h-9 w-full rounded-lg border border-[#30363d] bg-[#161b22]/70 px-2.5 text-xs text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
