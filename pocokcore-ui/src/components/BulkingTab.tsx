import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Footprints,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DailyAiSummaryRecord,
  DashboardData,
  MealEntry,
  MealPrefillDraft,
  PantryItem,
  ScheduledMealSlot,
} from '../types';
import {
  type CoffeeBanStatus,
  buildWeightChartPoints,
  calculateCalorieSummary,
  formatHuNumber,
} from '../utils/coreLogic';
import { CoffeeBanBanner } from './CoffeeBanBanner';
import { PantrySection } from './PantrySection';
import { MealScheduleSection } from './MealScheduleSection';

export interface BulkingTabProps {
  data: DashboardData;
  budapestIsoDate: string;
  currentHHMM: string;
  isPastEightPm: boolean;
  dailySummary: DailyAiSummaryRecord | null;
  isGeneratingSummary: boolean;
  onGenerateDailySummary: () => Promise<void>;
  coffeeBanStatus: CoffeeBanStatus;
  onSimulateCoffeeBanExpired: () => void;
  onResetCoffeeBan: () => void;
  isSyncingHealth: boolean;
  onSyncHealth: () => Promise<void>;
  onRequestRescueShake: () => Promise<void>;
  onLogWeight: (weightKg: number) => Promise<void>;
  onToggleHabit: (habitId: string) => void;
  onAddManualMeal: (meal: Omit<MealEntry, 'id'>) => Promise<void>;
  onUpdateMeal: (meal: MealEntry) => Promise<void>;
  onDeleteMeal: (mealId: string) => Promise<void>;
  mealPrefillDraft: MealPrefillDraft | null;
  onClearMealPrefillDraft: () => void;
  onPrefillMealLog: (draft: MealPrefillDraft) => void;
  onAddPantryItem: (item: Omit<PantryItem, 'id'>) => Promise<void>;
  onDeletePantryItem: (id: string) => Promise<void>;
  onPhotoFridge: () => void;
  onComposeFromPantry: (selectedItems: PantryItem[]) => Promise<void>;
  onSaveScheduleForDate: (
    dateIso: string,
    slots: ScheduledMealSlot[]
  ) => Promise<void>;
}

export const BulkingTab: React.FC<BulkingTabProps> = ({
  data,
  budapestIsoDate,
  currentHHMM,
  isPastEightPm,
  dailySummary,
  isGeneratingSummary,
  onGenerateDailySummary,
  coffeeBanStatus,
  onSimulateCoffeeBanExpired,
  onResetCoffeeBan,
  isSyncingHealth,
  onSyncHealth,
  onRequestRescueShake,
  onLogWeight,
  onToggleHabit,
  onAddManualMeal,
  onUpdateMeal,
  onDeleteMeal,
  mealPrefillDraft,
  onClearMealPrefillDraft,
  onPrefillMealLog,
  onAddPantryItem,
  onDeletePantryItem,
  onPhotoFridge,
  onComposeFromPantry,
  onSaveScheduleForDate,
}) => {
  const [weightInput, setWeightInput] = useState('');
  const [weightError, setWeightError] = useState('');

  const [showMealModal, setShowMealModal] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealEntry | null>(null);
  const [mealName, setMealName] = useState('');
  const [mealTime, setMealTime] = useState(currentHHMM);
  const [mealCalories, setMealCalories] = useState('');
  const [mealProtein, setMealProtein] = useState('');
  const [mealCarbs, setMealCarbs] = useState('');
  const [mealFat, setMealFat] = useState('');
  const [mealError, setMealError] = useState('');

  useEffect(() => {
    if (mealPrefillDraft) {
      setEditingMeal(null);
      setMealName(mealPrefillDraft.name);
      setMealTime(mealPrefillDraft.time || currentHHMM);
      setMealCalories('');
      setMealProtein('');
      setMealCarbs('');
      setMealFat('');
      setMealError('');
      setShowMealModal(true);
      onClearMealPrefillDraft();
    }
  }, [mealPrefillDraft, currentHHMM, onClearMealPrefillDraft]);

  const summary = calculateCalorieSummary(
    data.meals,
    data.baseCalorieGoal,
    data.health.burnedKcal,
    {
      minGoalKcal: data.minCalorieGoal,
      maxGoalKcal: data.maxCalorieGoal,
    }
  );

  const minZoneMarkerPercent =
    summary.maxGoalKcal > 0
      ? Math.min(
          98,
          Math.max(10, Math.round((summary.minGoalKcal / summary.maxGoalKcal) * 100))
        )
      : 88;

  const chart = buildWeightChartPoints(data.weights, 340, 120, 16);
  const firstWeight = data.weights[0]?.weightKg ?? 0;
  const latestWeight = data.weights[data.weights.length - 1]?.weightKg ?? 0;

  const macroProgress = (val: number, target: number) =>
    target > 0 ? Math.min(100, Math.round((val / target) * 100)) : 0;

  const openNewMealModal = () => {
    setEditingMeal(null);
    setMealName('');
    setMealTime(currentHHMM);
    setMealCalories('');
    setMealProtein('');
    setMealCarbs('');
    setMealFat('');
    setMealError('');
    setShowMealModal(true);
  };

  const openEditMealModal = (meal: MealEntry) => {
    setEditingMeal(meal);
    setMealName(meal.name);
    setMealTime(meal.time);
    setMealCalories(String(meal.calories));
    setMealProtein(String(meal.proteinG));
    setMealCarbs(String(meal.carbsG));
    setMealFat(String(meal.fatG));
    setMealError('');
    setShowMealModal(true);
  };

  const handleWeightSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(weightInput.trim().replace(',', '.'));
    if (Number.isNaN(parsed) || parsed < 35 || parsed > 200) {
      setWeightError('Adj meg érvényes testsúlyt (35–200 kg).');
      return;
    }
    setWeightError('');
    await onLogWeight(parsed);
    setWeightInput('');
  };

  const handleMealFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = mealName.trim();
    const kcal = parseInt(mealCalories, 10);
    const prot = parseInt(mealProtein || '0', 10);
    const carbs = parseInt(mealCarbs || '0', 10);
    const fat = parseInt(mealFat || '0', 10);
    const validTime = /^\d{2}:\d{2}$/.test(mealTime) ? mealTime : currentHHMM;

    if (!trimmedName) {
      setMealError('Add meg az étel nevét.');
      return;
    }
    if (Number.isNaN(kcal) || kcal <= 0 || kcal > 5000) {
      setMealError('Adj meg érvényes kalóriát (1–5000 kcal).');
      return;
    }

    setMealError('');
    const normalizedMacros = {
      proteinG: Math.max(0, Number.isNaN(prot) ? 0 : prot),
      carbsG: Math.max(0, Number.isNaN(carbs) ? 0 : carbs),
      fatG: Math.max(0, Number.isNaN(fat) ? 0 : fat),
    };

    if (editingMeal) {
      await onUpdateMeal({
        ...editingMeal,
        time: validTime,
        name: trimmedName,
        calories: kcal,
        ...normalizedMacros,
      });
    } else {
      await onAddManualMeal({
        time: validTime,
        name: trimmedName,
        calories: kcal,
        ...normalizedMacros,
        source: 'manual',
      });
    }

    setEditingMeal(null);
    setMealName('');
    setMealCalories('');
    setMealProtein('');
    setMealCarbs('');
    setMealFat('');
    setShowMealModal(false);
  };

  const habitEmoji = (id: string) => {
    if (id === 'h-vit-c') return '💊';
    if (id === 'h-vit-d') return '☀️';
    if (id === 'h-magnesium') return '⚡';
    if (id === 'h-beres') return '💧';
    if (id === 'h-water') return '🥤';
    return '💊';
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pb-4">
      {/* Left / Primary Column */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        {/* 1. Daily Calorie & Macro Dashboard (2300–2600 kcal target zone) */}
        <section
          aria-label="Napi kalória és makró célok"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-base font-semibold text-[#e6edf3]">
                Napi Kalória és Makró Mérleg
              </h1>
              <p className="mt-0.5 font-mono text-xs text-[#8b949e] tabular-nums">
                Napi célzóna:{' '}
                <span className="font-semibold text-[#e6edf3]">
                  {formatHuNumber(summary.minGoalKcal)} –{' '}
                  {formatHuNumber(summary.maxGoalKcal)} kcal
                </span>{' '}
                · Aktív: +{formatHuNumber(data.health.burnedKcal)} kcal
              </p>
            </div>
            <div className="shrink-0 text-right font-mono tabular-nums">
              <div className="text-base sm:text-lg font-bold text-[#e6edf3] whitespace-nowrap">
                {formatHuNumber(summary.consumedKcal)}{' '}
                <span className="text-xs font-normal text-[#8b949e]">kcal</span>
              </div>
              {summary.zoneStatus === 'under' && (
                <div className="text-[11px] sm:text-xs font-medium text-[#58a6ff] whitespace-nowrap">
                  Még {formatHuNumber(summary.missingToMinKcal)} kcal a min. célig
                </div>
              )}
              {summary.zoneStatus === 'in_zone' && (
                <div className="text-[11px] sm:text-xs font-semibold text-[#3fb950] whitespace-nowrap">
                  ✓ Célzónában (2300–2600 kcal)
                </div>
              )}
              {summary.zoneStatus === 'over' && (
                <div className="text-[11px] sm:text-xs font-medium text-[#d29922] whitespace-nowrap">
                  Felső határ felett (+{formatHuNumber(summary.overMaxKcal)} kcal)
                </div>
              )}
            </div>
          </div>

          <div className="mt-3.5">
            <div
              className="relative h-3.5 w-full overflow-hidden rounded-full bg-[#0d1117] border border-[#30363d]"
              role="progressbar"
              aria-valuenow={summary.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Napi kalóriacél teljesítettsége"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  summary.zoneStatus === 'in_zone'
                    ? 'bg-[#3fb950]'
                    : summary.zoneStatus === 'over'
                    ? 'bg-[#d29922]'
                    : 'bg-gradient-to-r from-[#58a6ff] to-[#3fb950]'
                }`}
                style={{ width: `${summary.progressPercent}%` }}
              />
              {/* 2300 kcal minimum zone threshold marker */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#e6edf3]/65"
                style={{ left: `${minZoneMarkerPercent}%` }}
                aria-hidden="true"
              />
            </div>
            <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#8b949e] tabular-nums">
              <span>0 kcal</span>
              <span>
                Célzóna: {formatHuNumber(summary.minGoalKcal)}–
                {formatHuNumber(summary.maxGoalKcal)} kcal
              </span>
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5">
              <div className="text-xs font-medium text-[#8b949e]">Fehérje</div>
              <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-[#e6edf3] tabular-nums">
                {summary.proteinG} / {data.macroTargets.proteinG} g
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#161b22]">
                <div
                  className="h-full rounded-full bg-[#3fb950]"
                  style={{
                    width: `${macroProgress(
                      summary.proteinG,
                      data.macroTargets.proteinG
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5">
              <div className="text-xs font-medium text-[#8b949e]">Szénhidrát</div>
              <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-[#e6edf3] tabular-nums">
                {summary.carbsG} / {data.macroTargets.carbsG} g
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#161b22]">
                <div
                  className="h-full rounded-full bg-[#58a6ff]"
                  style={{
                    width: `${macroProgress(
                      summary.carbsG,
                      data.macroTargets.carbsG
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5">
              <div className="text-xs font-medium text-[#8b949e]">Zsír</div>
              <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-[#e6edf3] tabular-nums">
                {summary.fatG} / {data.macroTargets.fatG} g
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#161b22]">
                <div
                  className="h-full rounded-full bg-[#d29922]"
                  style={{
                    width: `${macroProgress(
                      summary.fatG,
                      data.macroTargets.fatG
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onRequestRescueShake}
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#3fb950] px-4 text-sm font-semibold text-[#0d1117] hover:bg-[#56d364] active:scale-[0.99] transition-all cursor-pointer"
          >
            <span>🥤 Mentőöv kalóriabomba generálása</span>
          </button>
        </section>

        {/* 2. Today's Meals Log with Edit & Delete */}
        <section
          aria-label="Mai étkezések naplója"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#e6edf3]">
                Mai étkezések naplója
              </h2>
              <p className="text-xs text-[#8b949e]">
                {data.meals.length} rögzített étkezés ma · utólag szerkeszthető
              </p>
            </div>
            <button
              type="button"
              onClick={openNewMealModal}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-xs font-semibold text-[#58a6ff] hover:border-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Kézi hozzáadás</span>
            </button>
          </div>

          <div className="mt-3 divide-y divide-[#30363d]">
            {data.meals.length === 0 ? (
              <p className="py-4 text-center text-xs text-[#8b949e]">
                Még nincs rögzített mai étkezés. Használd a Kézi hozzáadás gombot
                vagy az AI fotóelemzést!
              </p>
            ) : (
              data.meals.map((meal) => (
                <div
                  key={meal.id}
                  className="flex items-center justify-between gap-2.5 py-3 first:pt-1 last:pb-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8b949e]">
                      <span className="font-mono font-semibold text-[#58a6ff] tabular-nums">
                        {meal.time}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {meal.source === 'ai-photo'
                          ? 'AI fotóelemzés'
                          : meal.source === 'rescue-shake'
                          ? 'Mentőöv turmix'
                          : meal.source === 'pantry-ai'
                          ? 'Hűtő AI recept'
                          : 'Kézi napló'}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-sm font-medium text-[#e6edf3]">
                      {meal.name}
                    </p>
                    <div className="mt-0.5 font-mono text-[11px] text-[#8b949e] tabular-nums">
                      F: {meal.proteinG}g · CH: {meal.carbsG}g · Zs: {meal.fatG}g
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-[#e6edf3] whitespace-nowrap">
                        {formatHuNumber(meal.calories)} kcal
                      </div>
                      <div className="text-[11px] text-[#3fb950] whitespace-nowrap">
                        {meal.proteinG} g fehérje
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditMealModal(meal)}
                        aria-label={`${meal.name} szerkesztése`}
                        title="Étkezés szerkesztése"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#30363d] bg-[#0d1117] text-[#8b949e] hover:border-[#58a6ff] hover:text-[#58a6ff] transition-colors cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMeal(meal.id)}
                        aria-label={`${meal.name} törlése`}
                        title="Étkezés törlése"
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#30363d] bg-[#0d1117] text-[#8b949e] hover:border-[#f85149] hover:text-[#f85149] transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* 3. Fridge & Ready Meals + AI Meal Composer */}
        <PantrySection
          pantry={data.pantry}
          onAddPantryItem={onAddPantryItem}
          onDeletePantryItem={onDeletePantryItem}
          onPhotoFridge={onPhotoFridge}
          onComposeFromPantry={onComposeFromPantry}
        />
      </div>

      {/* Right / Secondary Column */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        {/* 4. Automatic 20:00 Daily AI Summary Card (Cost-Protected: Gemini 3.5 Flash-Lite) */}
        <section
          aria-label="Napi AI Összegzés (20:00)"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#58a6ff] shrink-0" aria-hidden="true" />
                <h2 className="text-sm sm:text-base font-semibold text-[#e6edf3]">
                  Napi AI Összegzés (20:00)
                </h2>
                <span className="rounded border border-[#58a6ff]/35 bg-[#58a6ff]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#58a6ff] whitespace-nowrap">
                  Flash-Lite
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#8b949e]">
                Költségvédett rövid értékelés (2 300–2 600 kcal célzóna)
              </p>
            </div>

            <button
              type="button"
              onClick={onGenerateDailySummary}
              disabled={isGeneratingSummary}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#0d1117] px-2.5 text-xs font-medium text-[#e6edf3] hover:border-[#58a6ff] hover:text-[#58a6ff] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#58a6ff] shrink-0 ${
                  isGeneratingSummary ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>
                {dailySummary ? 'Frissítés' : 'Összegzés generálása most'}
              </span>
            </button>
          </div>

          <div className="mt-3 rounded-xl border border-[#30363d] bg-[#0d1117] p-3">
            {isGeneratingSummary ? (
              <p className="text-xs text-[#8b949e]">
                Napi kalória- és makróösszegzés készítése (Gemini 3.5 Flash-Lite)...
              </p>
            ) : dailySummary ? (
              <div>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[#e6edf3]">
                  {dailySummary.text}
                </p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#30363d]/70 pt-2 font-mono text-[10px] text-[#8b949e] tabular-nums">
                  <span>
                    Generálva: {budapestIsoDate} {dailySummary.generatedAt}
                  </span>
                  <span>{dailySummary.model}</span>
                </div>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#8b949e]">
                {isPastEightPm
                  ? 'A mai 20:00-s értékelés előkészítés alatt áll...'
                  : 'Az automatikus napi kiértékelés 20:00-kor indul (Europe/Budapest idő szerint). A fenti gombbal bármikor kérhetsz azonnali összegzést.'}
              </p>
            )}
          </div>
        </section>

        {/* 5. Daily Vitamins + Béres Csepp 2-hour Coffee Ban & Weight Trend */}
        <section
          aria-label="Napi vitaminok, Béres Csepp kávé-tilalom és testsúly trend"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-[#e6edf3]">
                Napi Vitaminok & Folyadék
              </h2>
              <span className="font-mono text-[11px] text-[#8b949e] tabular-nums">
                {data.habits.filter((h) => h.completed).length}/{data.habits.length} kész
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#8b949e]">
              A Béres Csepp bepipálása automatikus 2 órás kávé-tilalmat indít
            </p>

            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {data.habits.map((habit) => {
                const isDone = habit.completed;
                const isBeres = habit.id === 'h-beres';
                return (
                  <button
                    key={habit.id}
                    type="button"
                    onClick={() => onToggleHabit(habit.id)}
                    aria-pressed={isDone}
                    className={`flex min-h-[46px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
                      isDone
                        ? isBeres && coffeeBanStatus.state === 'active'
                          ? 'border-[#d29922]/60 bg-[#d29922]/12 text-[#e6edf3]'
                          : 'border-[#3fb950]/50 bg-[#3fb950]/10 text-[#e6edf3]'
                        : 'border-[#30363d] bg-[#0d1117] text-[#8b949e] hover:border-[#58a6ff]/40 hover:text-[#e6edf3]'
                    }`}
                  >
                    <span className="truncate">
                      {habitEmoji(habit.id)} {habit.label}
                      {habit.type === 'counter'
                        ? ` (${habit.current}/${habit.target} L)`
                        : ''}
                    </span>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        isDone
                          ? 'border-[#3fb950] bg-[#3fb950] text-[#0d1117]'
                          : 'border-[#30363d] bg-[#161b22]'
                      }`}
                      aria-hidden="true"
                    >
                      {isDone && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {coffeeBanStatus.state !== 'inactive' && (
              <div className="mt-3">
                <CoffeeBanBanner
                  status={coffeeBanStatus}
                  onSimulateExpired={onSimulateCoffeeBanExpired}
                  onResetBan={onResetCoffeeBan}
                />
              </div>
            )}
          </div>

          {/* 14-Day Weight Trend Divider */}
          <div className="mt-4 border-t border-[#30363d] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[#58a6ff]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[#e6edf3]">
                  Testsúly Trend (14 nap)
                </h3>
              </div>
              <div className="font-mono text-xs font-semibold text-[#3fb950] tabular-nums">
                {firstWeight.toFixed(1)} → {latestWeight.toFixed(1)} kg (
                {chart.deltaKg >= 0 ? '+' : ''}
                {chart.deltaKg.toFixed(1)} kg)
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-[#30363d] bg-[#0d1117] p-2.5">
              <svg
                viewBox="0 0 340 120"
                className="h-28 w-full overflow-visible"
                role="img"
                aria-label={`14 napos reggeli súlygrafikon: ${firstWeight.toFixed(
                  1
                )} kg-ról ${latestWeight.toFixed(1)} kg-ra`}
              >
                <defs>
                  <linearGradient id="pocokWeightArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#58a6ff" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#58a6ff" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <line
                  x1="16"
                  y1="24"
                  x2="324"
                  y2="24"
                  stroke="#21262d"
                  strokeDasharray="3 3"
                />
                <line
                  x1="16"
                  y1="60"
                  x2="324"
                  y2="60"
                  stroke="#21262d"
                  strokeDasharray="3 3"
                />
                <line
                  x1="16"
                  y1="96"
                  x2="324"
                  y2="96"
                  stroke="#21262d"
                  strokeDasharray="3 3"
                />
                {chart.areaPath && (
                  <path d={chart.areaPath} fill="url(#pocokWeightArea)" />
                )}
                {chart.polylinePoints && (
                  <polyline
                    fill="none"
                    stroke="#58a6ff"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chart.polylinePoints}
                  />
                )}
                {chart.dots.map((dot, idx) => {
                  const isLast = idx === chart.dots.length - 1;
                  return (
                    <circle
                      key={`${dot.date}-${idx}`}
                      cx={dot.x}
                      cy={dot.y}
                      r={isLast ? 4.5 : 2.5}
                      fill={isLast ? '#3fb950' : '#58a6ff'}
                      stroke="#0d1117"
                      strokeWidth="1.5"
                    />
                  );
                })}
              </svg>
              <div className="mt-1 flex items-center justify-between px-1 font-mono text-[10px] text-[#8b949e] tabular-nums">
                <span>{data.weights[0]?.date}</span>
                <span>
                  Min: {chart.minKg.toFixed(1)} kg · Max: {chart.maxKg.toFixed(1)} kg
                </span>
                <span>{data.weights[data.weights.length - 1]?.date}</span>
              </div>
            </div>

            <form onSubmit={handleWeightSubmit} className="mt-3 flex items-center gap-2">
              <label htmlFor="quick-weight-input" className="sr-only">
                Reggeli súly rögzítése (kg)
              </label>
              <input
                id="quick-weight-input"
                type="text"
                inputMode="decimal"
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
                placeholder="Új reggeli súly (pl. 59.6)"
                className="h-11 min-w-0 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 font-mono text-xs text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
              />
              <button
                type="submit"
                className="h-11 shrink-0 rounded-xl border border-[#30363d] bg-[#21262d] px-3.5 text-xs font-semibold text-[#e6edf3] hover:border-[#58a6ff] hover:text-[#58a6ff] transition-colors whitespace-nowrap cursor-pointer"
              >
                Súly mentése
              </button>
            </form>
            {weightError && (
              <p className="mt-1.5 text-xs text-[#f85149]" role="alert">
                {weightError}
              </p>
            )}
          </div>
        </section>

        {/* 6. Daily Scheduled Meal Reminders (per-day customizable times & notes) */}
        <MealScheduleSection
          mealSchedules={data.mealSchedules}
          currentHHMM={currentHHMM}
          onSaveScheduleForDate={onSaveScheduleForDate}
          onPrefillMealLog={onPrefillMealLog}
        />

        {/* 7. Samsung Health Sync Card */}
        <section
          aria-label="Samsung Health szinkron"
          className="rounded-2xl border border-[#30363d] bg-[#161b22] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Footprints className="h-4 w-4 text-[#3fb950] shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-[#e6edf3] truncate">
                Samsung Health
              </h2>
            </div>
            <button
              type="button"
              onClick={onSyncHealth}
              disabled={isSyncingHealth}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#30363d] bg-[#0d1117] px-2.5 text-xs font-medium text-[#e6edf3] hover:border-[#3fb950] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#3fb950] shrink-0 ${
                  isSyncingHealth ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>Manuális frissítés</span>
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-[#30363d] bg-[#0d1117] p-3">
              <div className="text-[11px] text-[#8b949e]">Napi lépésszám</div>
              <div className="mt-1 font-mono text-base font-bold text-[#e6edf3] tabular-nums">
                {formatHuNumber(data.health.steps)} lépés
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#8b949e] tabular-nums">
                Cél: {formatHuNumber(data.health.stepGoal)}
              </div>
            </div>
            <div className="rounded-xl border border-[#30363d] bg-[#0d1117] p-3">
              <div className="text-[11px] text-[#8b949e]">Aktív többlet égetés</div>
              <div className="mt-1 font-mono text-base font-bold text-[#3fb950] tabular-nums">
                +{formatHuNumber(data.health.burnedKcal)} kcal
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#8b949e] tabular-nums">
                Szinkron: {data.health.lastSync}
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {data.health.workouts.map((wk) => (
              <div
                key={wk.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#30363d] bg-[#0d1117] px-3 py-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Activity className="h-4 w-4 text-[#58a6ff] shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[#e6edf3]">
                      {wk.title}
                    </p>
                    <p className="truncate text-[11px] text-[#8b949e]">
                      {wk.time} · {wk.detail}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-[#3fb950] tabular-nums">
                  +{wk.burnedKcal} kcal
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Add / Edit Meal Modal */}
      {showMealModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-meal-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#30363d] bg-[#161b22] p-5">
            <div className="flex items-center justify-between">
              <h2
                id="add-meal-modal-title"
                className="text-base font-semibold text-[#e6edf3]"
              >
                {editingMeal
                  ? 'Étkezés szerkesztése'
                  : 'Új étkezés kézi rögzítése'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowMealModal(false);
                  setEditingMeal(null);
                }}
                aria-label="Ablak bezárása"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#8b949e] hover:bg-[#21262d] hover:text-[#e6edf3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleMealFormSubmit} className="mt-4 space-y-3">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label
                    htmlFor="meal-name-input"
                    className="block text-xs font-medium text-[#8b949e]"
                  >
                    Étel / turmix megnevezése *
                  </label>
                  <input
                    id="meal-name-input"
                    type="text"
                    value={mealName}
                    onChange={(e) => setMealName(e.target.value)}
                    placeholder="pl. Túró + zabpehely + méz"
                    className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="meal-time-input"
                    className="block text-xs font-medium text-[#8b949e]"
                  >
                    Időpont
                  </label>
                  <input
                    id="meal-time-input"
                    type="time"
                    value={mealTime}
                    onChange={(e) => setMealTime(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-2.5 font-mono text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="meal-kcal-input"
                    className="block text-xs font-medium text-[#8b949e]"
                  >
                    Kalória (kcal) *
                  </label>
                  <input
                    id="meal-kcal-input"
                    type="number"
                    inputMode="numeric"
                    value={mealCalories}
                    onChange={(e) => setMealCalories(e.target.value)}
                    placeholder="620"
                    className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 font-mono text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="meal-protein-input"
                    className="block text-xs font-medium text-[#8b949e]"
                  >
                    Fehérje (g)
                  </label>
                  <input
                    id="meal-protein-input"
                    type="number"
                    inputMode="numeric"
                    value={mealProtein}
                    onChange={(e) => setMealProtein(e.target.value)}
                    placeholder="42"
                    className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 font-mono text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="meal-carbs-input"
                    className="block text-xs font-medium text-[#8b949e]"
                  >
                    Szénhidrát (g)
                  </label>
                  <input
                    id="meal-carbs-input"
                    type="number"
                    inputMode="numeric"
                    value={mealCarbs}
                    onChange={(e) => setMealCarbs(e.target.value)}
                    placeholder="68"
                    className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 font-mono text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="meal-fat-input"
                    className="block text-xs font-medium text-[#8b949e]"
                  >
                    Zsír (g)
                  </label>
                  <input
                    id="meal-fat-input"
                    type="number"
                    inputMode="numeric"
                    value={mealFat}
                    onChange={(e) => setMealFat(e.target.value)}
                    placeholder="16"
                    className="mt-1 h-11 w-full rounded-xl border border-[#30363d] bg-[#0d1117] px-3 font-mono text-sm text-[#e6edf3] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
              </div>

              {mealError && (
                <p className="text-xs text-[#f85149]" role="alert">
                  {mealError}
                </p>
              )}

              <div className="mt-4 flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowMealModal(false);
                    setEditingMeal(null);
                  }}
                  className="h-11 flex-1 rounded-xl border border-[#30363d] bg-[#0d1117] text-sm font-medium text-[#8b949e] hover:text-[#e6edf3] cursor-pointer"
                >
                  Mégse
                </button>
                <button
                  type="submit"
                  className="h-11 flex-1 rounded-xl bg-[#3fb950] text-sm font-semibold text-[#0d1117] hover:bg-[#56d364] cursor-pointer"
                >
                  {editingMeal ? 'Módosítások mentése' : 'Hozzáadás'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
