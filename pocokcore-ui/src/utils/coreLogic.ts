import {
  type BrainDumpClassification,
  type CalendarEvent,
  type CommandBlockPayload,
  type DailyHabit,
  DEFAULT_MODEL,
  type MealCardPayload,
  type MealEntry,
  type ModelOption,
  type PantryItem,
  type ScheduledMealSlot,
  type ServerTicket,
  type TodoCategory,
  type WeightEntry,
} from '../types';

export const COFFEE_BAN_DURATION_MS = 2 * 60 * 60 * 1000; // 2 hours (120 minutes)
export const DEFAULT_MIN_CALORIE_GOAL = 2300;
export const DEFAULT_MAX_CALORIE_GOAL = 2600;
export const DEFAULT_BASE_CALORIE_GOAL = 2450;

const VALID_MODELS: ModelOption[] = [
  'Gemini 3.5 Flash-Lite',
  'Gemini 4 Hydrogen',
  'Gemini 4 Neon',
  'Gemini 4 Carbon',
  'Claude Fable 5.2',
];

/**
 * Resolves a stored or incoming model string safely, always falling back to Gemini 3.5 Flash-Lite.
 */
export function resolveSafeModel(candidate?: string | null): ModelOption {
  if (!candidate) return DEFAULT_MODEL;
  const trimmed = candidate.trim();
  if (!trimmed) return DEFAULT_MODEL;
  if (trimmed.toLowerCase() === 'gemini-3.5-flash-lite') {
    return 'Gemini 3.5 Flash-Lite';
  }
  const found = VALID_MODELS.find((m) => m === trimmed);
  return found ?? DEFAULT_MODEL;
}

/**
 * Normalizes daily habits/vitamins list so any legacy 'h-vit-b' / 'B-vitamin komplex' entry
 * from localStorage or backend /api/core/dashboard is migrated to 'Magnézium' ('h-magnesium').
 */
export function normalizeHabits(habits: DailyHabit[]): DailyHabit[] {
  const mapped = habits.map((habit) => {
    const isLegacyVitB =
      habit.id === 'h-vit-b' ||
      habit.label.toLowerCase().includes('b-vitamin');
    if (isLegacyVitB) {
      return {
        ...habit,
        id: 'h-magnesium',
        label: 'Magnézium',
      };
    }
    if (habit.id === 'h-mag') {
      return {
        ...habit,
        id: 'h-magnesium',
        label: 'Magnézium',
      };
    }
    return habit;
  });

  const seen = new Set<string>();
  return mapped.filter((h) => {
    if (seen.has(h.id)) return false;
    seen.add(h.id);
    return true;
  });
}

/**
 * Formats an integer with Hungarian thin-space thousands separator (e.g. 1 850).
 */
export function formatHuNumber(value: number): string {
  const rounded = Math.round(value);
  const sign = rounded < 0 ? '-' : '';
  const absStr = Math.abs(rounded).toString();
  const formatted = absStr.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${formatted}`;
}

export interface BudapestClockSnapshot {
  isoDate: string; // YYYY-MM-DD in Europe/Budapest
  hhmm: string; // HH:MM in Europe/Budapest
  minutesOfDay: number;
  dayProgressPercent: number; // 0..100
  isPastEightPm: boolean;
}

/**
 * Extracts accurate Europe/Budapest local date, HH:MM, and day progress percentage.
 */
export function getBudapestClock(now = new Date()): BudapestClockSnapshot {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Budapest',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const getPart = (type: string) =>
      parts.find((p) => p.type === type)?.value ?? '00';

    const yyyy = getPart('year');
    const mm = getPart('month');
    const dd = getPart('day');
    let hh = getPart('hour');
    if (hh === '24') hh = '00';
    const min = getPart('minute');

    const isoDate = `${yyyy}-${mm}-${dd}`;
    const hhmm = `${hh.padStart(2, '0')}:${min.padStart(2, '0')}`;
    const minutesOfDay = timeToMinutes(hhmm);
    const dayProgressPercent = Math.min(
      100,
      Math.max(0, Math.round((minutesOfDay / 1440) * 100))
    );

    return {
      isoDate,
      hhmm,
      minutesOfDay,
      dayProgressPercent,
      isPastEightPm: minutesOfDay >= 20 * 60,
    };
  } catch {
    const isoDate = getLocalIsoDate(0, now);
    const hhmm = getCurrentHHMM(now);
    const minutesOfDay = timeToMinutes(hhmm);
    return {
      isoDate,
      hhmm,
      minutesOfDay,
      dayProgressPercent: Math.min(
        100,
        Math.max(0, Math.round((minutesOfDay / 1440) * 100))
      ),
      isPastEightPm: minutesOfDay >= 20 * 60,
    };
  }
}

/**
 * Returns YYYY-MM-DD in Europe/Budapest (with optional day offset: 0 = today, 1 = tomorrow).
 */
export function getLocalIsoDate(offsetDays = 0, baseDate = new Date()): string {
  const shifted = new Date(baseDate.getTime() + offsetDays * 86_400_000);
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Budapest',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(shifted);
    const yyyy = parts.find((p) => p.type === 'year')?.value;
    const mm = parts.find((p) => p.type === 'month')?.value;
    const dd = parts.find((p) => p.type === 'day')?.value;
    if (yyyy && mm && dd) {
      return `${yyyy}-${mm}-${dd}`;
    }
  } catch {
    // Fallback to system local time
  }
  const yyyy = shifted.getFullYear();
  const mm = String(shifted.getMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getCurrentHHMM(now = new Date()): string {
  return getBudapestClock(now).hhmm;
}

export interface CoffeeBanStatus {
  state: 'inactive' | 'active' | 'clear';
  remainingMs: number;
  countdownText: string; // HH:MM:SS
  freeAtHHMM: string; // HH:MM
}

/**
 * Computes the 2-hour Béres Csepp coffee-ban countdown state.
 */
export function getCoffeeBanStatus(
  beresTakenAt: number | null,
  nowMs: number
): CoffeeBanStatus {
  if (!beresTakenAt) {
    return {
      state: 'inactive',
      remainingMs: 0,
      countdownText: '00:00:00',
      freeAtHHMM: '',
    };
  }

  const unlockMs = beresTakenAt + COFFEE_BAN_DURATION_MS;
  const freeAtHHMM = getBudapestClock(new Date(unlockMs)).hhmm;

  const remainingMs = Math.max(0, unlockMs - nowMs);
  if (remainingMs <= 0) {
    return {
      state: 'clear',
      remainingMs: 0,
      countdownText: '00:00:00',
      freeAtHHMM,
    };
  }

  const totalSec = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const countdownText = [hours, minutes, seconds]
    .map((v) => String(v).padStart(2, '0'))
    .join(':');

  return {
    state: 'active',
    remainingMs,
    countdownText,
    freeAtHHMM,
  };
}

export function createDefaultMealSchedule(opts?: {
  morningDone?: boolean;
  snackDone?: boolean;
  lunchTime?: string;
  lunchNote?: string;
}): ScheduledMealSlot[] {
  return [
    {
      id: 'slot-breakfast',
      label: 'Reggeli',
      time: '08:00',
      note: '',
      completed: opts?.morningDone ?? false,
      completedAt: opts?.morningDone ? '07:50' : undefined,
    },
    {
      id: 'slot-midmorning',
      label: 'Tízórai',
      time: '10:30',
      note: '',
      completed: opts?.snackDone ?? false,
      completedAt: opts?.snackDone ? '10:32' : undefined,
    },
    {
      id: 'slot-lunch',
      label: 'Ebéd',
      time: opts?.lunchTime ?? '13:30',
      note: opts?.lunchNote ?? '',
      completed: false,
    },
    {
      id: 'slot-afternoon',
      label: 'Uzsonna',
      time: '16:30',
      note: '',
      completed: false,
    },
    {
      id: 'slot-dinner',
      label: 'Vacsora',
      time: '20:00',
      note: '',
      completed: false,
    },
    {
      id: 'slot-nightshake',
      label: 'Esti turmix',
      time: '21:30',
      note: '',
      completed: false,
      optional: true,
    },
  ];
}

export interface MealScheduleOverview {
  dueSlots: ScheduledMealSlot[];
  nextUpcomingSlot: ScheduledMealSlot | null;
  primarySlot: ScheduledMealSlot | null;
  hasOverdue: boolean;
}

export function evaluateMealSchedule(
  slots: ScheduledMealSlot[],
  currentHHMM: string
): MealScheduleOverview {
  const nowMin = timeToMinutes(currentHHMM);
  const sorted = [...slots].sort(
    (a, b) => timeToMinutes(a.time) - timeToMinutes(b.time)
  );

  const dueSlots = sorted.filter(
    (slot) => !slot.completed && timeToMinutes(slot.time) <= nowMin
  );
  const upcoming = sorted.find(
    (slot) => !slot.completed && timeToMinutes(slot.time) > nowMin
  );

  return {
    dueSlots,
    nextUpcomingSlot: upcoming ?? null,
    primarySlot: dueSlots[0] ?? upcoming ?? null,
    hasOverdue: dueSlots.length > 0,
  };
}

/**
 * Builds a tailored meal composition card from available fridge/pantry items and missing daily macros.
 */
export function composeMealFromPantry(
  items: PantryItem[],
  missingKcal: number,
  missingProteinG: number
): MealCardPayload {
  const targetKcal = Math.min(1050, Math.max(480, missingKcal > 0 ? missingKcal : 620));
  const targetProt = Math.min(62, Math.max(30, missingProteinG > 0 ? missingProteinG : 42));

  const readyMeals = items.filter((i) => i.category === 'Készétel');
  const ingredients = items.filter((i) => i.category === 'Alapanyag');

  if (readyMeals.length > 0) {
    const chosenReady = readyMeals[0];
    const extraIng = ingredients.slice(0, 2).map((i) => i.name);
    const extraSuffix =
      extraIng.length > 0 ? ` + ${extraIng.join(', ')} kiegészítéssel` : '';
    const kcal = Math.round(Math.min(920, Math.max(560, targetKcal * 0.85)));
    const prot = Math.round(Math.max(36, targetProt * 0.85));
    const fat = Math.round((kcal * 0.27) / 9);
    const carbs = Math.max(40, Math.round((kcal - prot * 4 - fat * 9) / 4));

    return {
      name: `${chosenReady.name}${extraSuffix}`,
      portion: 'Hűtőből összeállított meleg adag (~500 g)',
      calories: kcal,
      proteinG: prot,
      carbsG: carbs,
      fatG: fat,
      ingredients: [
        `1 nagy adag ${chosenReady.name}${chosenReady.quantity ? ` (${chosenReady.quantity})` : ''}`,
        ...ingredients.slice(0, 3).map((ing) =>
          ing.quantity ? `${ing.name} — ${ing.quantity}` : `${ing.name} (kalóriapótló adag)`
        ),
      ],
    };
  }

  const namesLower = items.map((i) => i.name.toLowerCase()).join(' ');
  const hasOatsOrPb =
    namesLower.includes('zab') || namesLower.includes('mogyoróvaj');
  const hasChickenOrEgg =
    namesLower.includes('csirke') || namesLower.includes('tojás');

  if (hasChickenOrEgg) {
    const kcal = Math.round(Math.min(880, Math.max(560, targetKcal * 0.8)));
    const prot = Math.round(Math.max(42, targetProt));
    const fat = 20;
    const carbs = Math.max(45, Math.round((kcal - prot * 4 - fat * 9) / 4));
    return {
      name: 'Otthoni magas fehérjés serpenyős tál (Hűtő készletből)',
      portion: '1 bőséges tányér • 15 perc',
      calories: kcal,
      proteinG: prot,
      carbsG: carbs,
      fatG: fat,
      ingredients:
        items.length > 0
          ? items.slice(0, 5).map((i) =>
              i.quantity ? `${i.name} (${i.quantity})` : i.name
            )
          : ['180 g csirkemell vagy 4 tojás', '110 g rizs (szárazon mérve)'],
    };
  }

  if (hasOatsOrPb) {
    return generateRescueShake(targetKcal, targetProt);
  }

  return {
    name:
      items.length > 0
        ? `Gyors tömegnövelő kombi: ${items
            .slice(0, 3)
            .map((i) => i.name)
            .join(' + ')}`
        : 'Gyors otthoni tömegnövelő tál',
    portion: '1 adag a meglévő készletből',
    calories: 680,
    proteinG: 40,
    carbsG: 76,
    fatG: 22,
    ingredients: items.map((i) =>
      i.quantity ? `${i.name} (${i.quantity})` : i.name
    ),
  };
}

/**
 * Classifies free-form Hungarian Brain Dump text into either a morning weight measurement
 * or a categorized Todo item ('Szerver' | 'Egyetem' | 'Személyes').
 */
export function classifyBrainDump(input: string): BrainDumpClassification | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const weightMatch = trimmed.match(/(?:^|\s)(\d{2,3}(?:[.,]\d{1,2})?)\s*kg(?:\b|\s|$)/i);
  if (weightMatch) {
    const parsed = parseFloat(weightMatch[1].replace(',', '.'));
    if (!Number.isNaN(parsed) && parsed >= 30 && parsed <= 250) {
      return {
        kind: 'weight',
        weightKg: Math.round(parsed * 10) / 10,
        rawText: trimmed,
      };
    }
  }

  const lower = trimmed.toLowerCase();
  const serverKeywords = [
    'docker',
    'backup',
    'szerver',
    'recsk',
    'azure',
    'tailscale',
    'nginx',
    'ssh',
    'vm',
    'konténer',
    'container',
    'port',
    'ssl',
    'cert',
    'log',
    'pocokpanel',
    'raid',
    'zfs',
  ];
  const uniKeywords = [
    'labor',
    'zh',
    'vizsga',
    'kiber',
    'egyetem',
    'előadás',
    'beadandó',
    'jegyzet',
    'szeminárium',
    'óra',
    'házifeladat',
    'kredit',
    'neptun',
  ];

  let category: TodoCategory = 'Személyes';
  if (serverKeywords.some((kw) => lower.includes(kw))) {
    category = 'Szerver';
  } else if (uniKeywords.some((kw) => lower.includes(kw))) {
    category = 'Egyetem';
  }

  return {
    kind: 'todo',
    text: trimmed,
    category,
  };
}

export type CalorieZoneStatus = 'under' | 'in_zone' | 'over';

export interface CalorieSummary {
  consumedKcal: number;
  baseGoalKcal: number;
  minGoalKcal: number;
  maxGoalKcal: number;
  burnedKcal: number;
  adjustedGoalKcal: number;
  zoneStatus: CalorieZoneStatus;
  missingToMinKcal: number;
  remainingToMaxKcal: number;
  overMaxKcal: number;
  balanceKcal: number;
  missingKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  progressPercent: number;
}

/**
 * Computes daily calorie and macro progress against the 2300–2600 kcal target zone.
 */
export function calculateCalorieSummary(
  meals: MealEntry[],
  baseGoalKcal = DEFAULT_BASE_CALORIE_GOAL,
  burnedKcal = 0,
  range?: { minGoalKcal?: number; maxGoalKcal?: number }
): CalorieSummary {
  const totals = meals.reduce(
    (acc, meal) => ({
      calories: acc.calories + meal.calories,
      proteinG: acc.proteinG + meal.proteinG,
      carbsG: acc.carbsG + meal.carbsG,
      fatG: acc.fatG + meal.fatG,
    }),
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );

  const minGoalKcal = range?.minGoalKcal ?? DEFAULT_MIN_CALORIE_GOAL;
  const maxGoalKcal = range?.maxGoalKcal ?? DEFAULT_MAX_CALORIE_GOAL;
  const adjustedGoalKcal = maxGoalKcal;

  let zoneStatus: CalorieZoneStatus = 'in_zone';
  if (totals.calories < minGoalKcal) {
    zoneStatus = 'under';
  } else if (totals.calories > maxGoalKcal) {
    zoneStatus = 'over';
  }

  const missingToMinKcal = Math.max(0, minGoalKcal - totals.calories);
  const remainingToMaxKcal = Math.max(0, maxGoalKcal - totals.calories);
  const overMaxKcal = Math.max(0, totals.calories - maxGoalKcal);

  const balanceKcal =
    zoneStatus === 'under'
      ? totals.calories - minGoalKcal
      : zoneStatus === 'over'
      ? overMaxKcal
      : totals.calories - minGoalKcal;

  // Target midpoint (2450 kcal) or minimum (2300 kcal) deficit used for meal/shake suggestions
  const targetMidpoint = Math.round((minGoalKcal + maxGoalKcal) / 2);
  const missingKcal =
    zoneStatus === 'under'
      ? Math.max(missingToMinKcal, targetMidpoint - totals.calories)
      : Math.max(0, maxGoalKcal - totals.calories);

  const progressPercent =
    maxGoalKcal > 0
      ? Math.min(100, Math.round((totals.calories / maxGoalKcal) * 100))
      : 0;

  return {
    consumedKcal: totals.calories,
    baseGoalKcal,
    minGoalKcal,
    maxGoalKcal,
    burnedKcal,
    adjustedGoalKcal,
    zoneStatus,
    missingToMinKcal,
    remainingToMaxKcal,
    overMaxKcal,
    balanceKcal,
    missingKcal,
    proteinG: totals.proteinG,
    carbsG: totals.carbsG,
    fatG: totals.fatG,
    progressPercent,
  };
}

/**
 * Generates a realistic Hungarian high-calorie bulking shake tailored to missing calories & protein.
 */
export function generateRescueShake(missingKcal: number, missingProteinG: number): MealCardPayload {
  const targetShakeKcal = Math.min(1100, Math.max(500, missingKcal > 0 ? missingKcal : 650));

  if (targetShakeKcal >= 900) {
    return {
      name: 'Pocok Mentőöv Mega Turmix (960 kcal)',
      portion: '600 ml shaker • 2 perc elkészítés',
      calories: 960,
      proteinG: Math.max(46, Math.min(60, missingProteinG > 0 ? missingProteinG : 50)),
      carbsG: 98,
      fatG: 34,
      ingredients: [
        '320 ml 3,5%-os teljes tej',
        '90 g finomított zabpehely',
        '40 g 100% földimogyoróvaj',
        '1 nagy érett banán (125 g)',
        '1,5 adag (45 g) tejsavó fehérje (vanília/csoki)',
      ],
    };
  }

  return {
    name: 'Célzóna Tömegnövelő Zab-Mogyoró Turmix',
    portion: '500 ml shaker • gyomorkímélő',
    calories: 640,
    proteinG: 40,
    carbsG: 68,
    fatG: 21,
    ingredients: [
      '280 ml tej vagy zabital',
      '60 g aprószemű zabpehely',
      '25 g mogyoróvaj',
      '1 közepes banán',
      '1 adag (30 g) tejsavó fehérje',
    ],
  };
}

export function timeToMinutes(hhmm: string): number {
  if (!hhmm) return 0;
  if (hhmm === '24:00') return 1440;
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

const HU_WEEKDAYS_FULL = [
  'Vasárnap',
  'Hétfő',
  'Kedd',
  'Szerda',
  'Csütörtök',
  'Péntek',
  'Szombat',
] as const;

const HU_WEEKDAYS_SHORT = [
  'V',
  'H',
  'K',
  'Sze',
  'Cs',
  'P',
  'Szo',
] as const;

const HU_MONTHS_SHORT = [
  'jan.',
  'febr.',
  'márc.',
  'ápr.',
  'máj.',
  'jún.',
  'júl.',
  'aug.',
  'szept.',
  'okt.',
  'nov.',
  'dec.',
] as const;

/**
 * Pure UTC calendar day arithmetic on YYYY-MM-DD strings (immune to DST shifts).
 */
export function addDaysIso(baseIsoDate: string, offsetDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIsoDate);
  if (!match) {
    return getLocalIsoDate(offsetDays);
  }
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const utc = new Date(Date.UTC(year, month - 1, day + offsetDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface HungarianDateLabels {
  isoDate: string;
  dayOfMonth: string;
  weekdayFull: string;
  weekdayShort: string;
  monthDayShort: string; // e.g. "dec. 15."
  isToday: boolean;
  isTomorrow: boolean;
  sectionTitle: string; // e.g. "Ma · Vasárnap, dec. 13." or "Kedd · dec. 15."
}

export function formatHungarianDateLabels(
  isoDate: string,
  todayIso: string
): HungarianDateLabels {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  const tomorrowIso = addDaysIso(todayIso, 1);
  const isToday = isoDate === todayIso;
  const isTomorrow = isoDate === tomorrowIso;

  if (!match) {
    return {
      isoDate,
      dayOfMonth: isoDate,
      weekdayFull: '',
      weekdayShort: '',
      monthDayShort: isoDate,
      isToday,
      isTomorrow,
      sectionTitle: isToday ? `Ma · ${isoDate}` : isoDate,
    };
  }

  const year = parseInt(match[1], 10);
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const dayNum = parseInt(match[3], 10);
  const utc = new Date(Date.UTC(year, monthIdx, dayNum));
  const dow = utc.getUTCDay();

  const weekdayFull = HU_WEEKDAYS_FULL[dow];
  const weekdayShort = HU_WEEKDAYS_SHORT[dow];
  const monthDayShort = `${HU_MONTHS_SHORT[monthIdx]} ${dayNum}.`;

  let sectionTitle = `${weekdayFull} · ${monthDayShort}`;
  if (isToday) {
    sectionTitle = `Ma · ${weekdayFull}, ${monthDayShort}`;
  } else if (isTomorrow) {
    sectionTitle = `Holnap · ${weekdayFull}, ${monthDayShort}`;
  }

  return {
    isoDate,
    dayOfMonth: String(dayNum),
    weekdayFull,
    weekdayShort,
    monthDayShort,
    isToday,
    isTomorrow,
    sectionTitle,
  };
}

/**
 * Resolves an event's YYYY-MM-DD date using `isoDate` first, falling back to legacy `day: 'today' | 'tomorrow'`.
 */
export function resolveEventIsoDate(
  event: Pick<CalendarEvent, 'isoDate' | 'day'>,
  todayIso: string
): string {
  if (event.isoDate && /^\d{4}-\d{2}-\d{2}$/.test(event.isoDate.trim())) {
    return event.isoDate.trim();
  }
  if (event.day === 'tomorrow') {
    return addDaysIso(todayIso, 1);
  }
  return todayIso;
}

export interface EventDurationInfo {
  isAllDay: boolean;
  durationMinutes: number;
  durationLabel: string;
}

/**
 * Computes human-readable Hungarian duration label (e.g. "12 óra", "2 óra 30 perc", "45 perc", or "Egész napos").
 */
export function computeEventDurationInfo(
  event: Pick<CalendarEvent, 'startTime' | 'endTime' | 'allDay'>
): EventDurationInfo {
  const startTrimmed = (event.startTime || '').trim();
  const endTrimmed = (event.endTime || '').trim();

  if (
    event.allDay ||
    (!startTrimmed && !endTrimmed) ||
    (startTrimmed === '00:00' &&
      (endTrimmed === '23:59' || endTrimmed === '24:00'))
  ) {
    return {
      isAllDay: true,
      durationMinutes: 1440,
      durationLabel: 'Egész napos',
    };
  }

  const startM = timeToMinutes(startTrimmed);
  const endM = timeToMinutes(endTrimmed);
  const rawMinutes =
    endM >= startM ? endM - startM : 1440 - startM + endM;

  if (rawMinutes >= 23 * 60 + 50) {
    return {
      isAllDay: true,
      durationMinutes: 1440,
      durationLabel: 'Egész napos',
    };
  }

  if (rawMinutes <= 0) {
    return {
      isAllDay: false,
      durationMinutes: 0,
      durationLabel: 'Időpont',
    };
  }

  if (rawMinutes < 60) {
    return {
      isAllDay: false,
      durationMinutes: rawMinutes,
      durationLabel: `${rawMinutes} perc`,
    };
  }

  const hours = Math.floor(rawMinutes / 60);
  const mins = rawMinutes % 60;
  return {
    isAllDay: false,
    durationMinutes: rawMinutes,
    durationLabel: mins === 0 ? `${hours} óra` : `${hours} óra ${mins} perc`,
  };
}

export function formatMinutesUntil(diffMinutes: number): string {
  if (diffMinutes <= 0) return 'Most kezdődik';
  if (diffMinutes < 60) return `${diffMinutes} perc múlva`;
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  return mins === 0 ? `${hours} óra múlva` : `${hours} óra ${mins} perc múlva`;
}

export type EventTimelineState = 'past' | 'ongoing' | 'upcoming';

export interface AnnotatedEvent extends CalendarEvent {
  resolvedIsoDate: string;
  isAllDay: boolean;
  durationMinutes: number;
  durationLabel: string;
  partOfLongBlock: boolean;
  blockHoursLabel?: string;
  timelineState?: EventTimelineState;
  startsInLabel?: string;
  isNextUpcoming?: boolean;
  isNextGlobalUpcoming?: boolean;
}

/**
 * Annotates schedule blocks across multi-day (7+ day) events for >= 4h no-break warnings,
 * duration badges ("12 óra", "Egész napos"), and past / ongoing / upcoming states.
 */
export function annotateScheduleBlocks(
  events: CalendarEvent[],
  currentHHMM?: string,
  todayIso = getLocalIsoDate(0)
): AnnotatedEvent[] {
  const byDate = new Map<string, CalendarEvent[]>();

  for (const ev of events) {
    const iso = resolveEventIsoDate(ev, todayIso);
    const bucket = byDate.get(iso);
    if (bucket) {
      bucket.push(ev);
    } else {
      byDate.set(iso, [ev]);
    }
  }

  const nowMin = currentHHMM ? timeToMinutes(currentHHMM) : null;
  const annotatedMap = new Map<string, AnnotatedEvent>();
  const sortedDates = Array.from(byDate.keys()).sort();

  let foundNextGlobalUpcoming = false;

  for (const isoDate of sortedDates) {
    const dayEvents = byDate.get(isoDate) ?? [];
    const allDayList = dayEvents.filter(
      (e) => computeEventDurationInfo(e).isAllDay
    );
    const timedList = dayEvents
      .filter((e) => !computeEventDurationInfo(e).isAllDay)
      .sort((a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime));

    let foundNextTodayUpcoming = false;

    for (const item of allDayList) {
      let timelineState: EventTimelineState | undefined;
      let isNextGlobalUpcoming = false;

      if (nowMin !== null) {
        if (isoDate < todayIso) {
          timelineState = 'past';
        } else if (isoDate === todayIso) {
          timelineState = 'ongoing';
        } else {
          timelineState = 'upcoming';
          if (!foundNextGlobalUpcoming) {
            foundNextGlobalUpcoming = true;
            isNextGlobalUpcoming = true;
          }
        }
      }

      annotatedMap.set(item.id, {
        ...item,
        resolvedIsoDate: isoDate,
        isAllDay: true,
        durationMinutes: 1440,
        durationLabel: 'Egész napos',
        partOfLongBlock: false,
        timelineState,
        isNextUpcoming: false,
        isNextGlobalUpcoming,
      });
    }

    let i = 0;
    while (i < timedList.length) {
      let j = i;
      const blockStart = timeToMinutes(timedList[i].startTime);
      let blockEnd = Math.max(
        blockStart,
        timeToMinutes(timedList[i].endTime)
      );
      let hasMealInside = timedList[i].category === 'Étkezés';

      while (j + 1 < timedList.length) {
        const nextStart = timeToMinutes(timedList[j + 1].startTime);
        const nextEnd = Math.max(
          nextStart,
          timeToMinutes(timedList[j + 1].endTime)
        );
        if (
          nextStart - blockEnd <= 20 &&
          timedList[j + 1].category !== 'Étkezés'
        ) {
          blockEnd = Math.max(blockEnd, nextEnd);
          if (timedList[j + 1].category === 'Étkezés') hasMealInside = true;
          j++;
        } else {
          break;
        }
      }

      const totalMinutes = blockEnd - blockStart;
      const isLongNoBreak = !hasMealInside && totalMinutes >= 240;
      const hoursRounded = Math.round((totalMinutes / 60) * 10) / 10;

      for (let k = i; k <= j; k++) {
        const item = timedList[k];
        const durInfo = computeEventDurationInfo(item);
        const startM = timeToMinutes(item.startTime);
        const endM = timeToMinutes(item.endTime);
        const effectiveEndM = endM >= startM ? endM : 1440;

        let timelineState: EventTimelineState | undefined;
        let startsInLabel: string | undefined;
        let isNextUpcoming = false;
        let isNextGlobalUpcoming = false;

        if (nowMin !== null) {
          if (isoDate < todayIso) {
            timelineState = 'past';
          } else if (isoDate === todayIso) {
            if (effectiveEndM <= nowMin) {
              timelineState = 'past';
            } else if (startM <= nowMin && nowMin < effectiveEndM) {
              timelineState = 'ongoing';
            } else {
              timelineState = 'upcoming';
              if (!foundNextTodayUpcoming) {
                foundNextTodayUpcoming = true;
                isNextUpcoming = true;
                startsInLabel = formatMinutesUntil(startM - nowMin);
              }
              if (!foundNextGlobalUpcoming) {
                foundNextGlobalUpcoming = true;
                isNextGlobalUpcoming = true;
              }
            }
          } else {
            timelineState = 'upcoming';
            if (!foundNextGlobalUpcoming) {
              foundNextGlobalUpcoming = true;
              isNextGlobalUpcoming = true;
            }
          }
        }

        annotatedMap.set(item.id, {
          ...item,
          resolvedIsoDate: isoDate,
          isAllDay: false,
          durationMinutes: durInfo.durationMinutes,
          durationLabel: durInfo.durationLabel,
          partOfLongBlock: isLongNoBreak,
          blockHoursLabel:
            isLongNoBreak && k === i
              ? `${hoursRounded} órás blokk szünet nélkül — pakolj ételt!`
              : undefined,
          timelineState,
          startsInLabel,
          isNextUpcoming,
          isNextGlobalUpcoming,
        });
      }

      i = j + 1;
    }
  }

  return events.map((ev) => annotatedMap.get(ev.id)!);
}

export interface CalendarAgendaDay extends HungarianDateLabels {
  events: AnnotatedEvent[];
  hasEvents: boolean;
  hasOngoingEvent: boolean;
}

/**
 * Builds a minimum 7-day chronological agenda starting from `todayIso` (plus any additional future dates with events).
 */
export function buildCalendarAgendaDays(
  events: CalendarEvent[],
  todayIso: string,
  currentHHMM?: string,
  minDays = 7
): CalendarAgendaDay[] {
  const annotated = annotateScheduleBlocks(events, currentHHMM, todayIso);
  const dateSet = new Set<string>();

  for (let offset = 0; offset < Math.max(7, minDays); offset++) {
    dateSet.add(addDaysIso(todayIso, offset));
  }

  for (const ev of annotated) {
    if (ev.resolvedIsoDate >= todayIso) {
      dateSet.add(ev.resolvedIsoDate);
    }
  }

  const sortedDates = Array.from(dateSet).sort();

  return sortedDates.map((isoDate) => {
    const labels = formatHungarianDateLabels(isoDate, todayIso);
    const dayEvents = annotated
      .filter((ev) => ev.resolvedIsoDate === isoDate)
      .sort((a, b) => {
        if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
        return timeToMinutes(a.startTime) - timeToMinutes(b.startTime);
      });

    return {
      ...labels,
      events: dayEvents,
      hasEvents: dayEvents.length > 0,
      hasOngoingEvent: dayEvents.some((e) => e.timelineState === 'ongoing'),
    };
  });
}

/**
 * Returns the insertion index (0..sortedTodayEvents.length) where the live "Most" indicator line sits.
 */
export function getNowLineInsertionIndex(
  sortedTodayEvents: CalendarEvent[],
  currentHHMM: string
): number {
  const nowMin = timeToMinutes(currentHHMM);
  for (let i = 0; i < sortedTodayEvents.length; i++) {
    const ev = sortedTodayEvents[i];
    if (computeEventDurationInfo(ev).isAllDay) {
      continue;
    }
    const startM = timeToMinutes(ev.startTime);
    if (nowMin < startM) {
      return i;
    }
  }
  return sortedTodayEvents.length;
}

export function buildWeightChartPoints(
  weights: WeightEntry[],
  width: number,
  height: number,
  padding = 16
): {
  polylinePoints: string;
  areaPath: string;
  dots: Array<{ x: number; y: number; weightKg: number; date: string }>;
  minKg: number;
  maxKg: number;
  deltaKg: number;
} {
  if (weights.length === 0) {
    return {
      polylinePoints: '',
      areaPath: '',
      dots: [],
      minKg: 0,
      maxKg: 0,
      deltaKg: 0,
    };
  }

  const slice = weights.slice(-14);
  const values = slice.map((w) => w.weightKg);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const minKg = Math.floor((rawMin - 0.3) * 10) / 10;
  const maxKg = Math.ceil((rawMax + 0.3) * 10) / 10;
  const span = Math.max(0.5, maxKg - minKg);

  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);

  const dots = slice.map((entry, idx) => {
    const x =
      slice.length === 1
        ? width / 2
        : padding + (idx / (slice.length - 1)) * usableW;
    const ratio = (entry.weightKg - minKg) / span;
    const y = padding + usableH - ratio * usableH;
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      weightKg: entry.weightKg,
      date: entry.date,
    };
  });

  const polylinePoints = dots.map((d) => `${d.x},${d.y}`).join(' ');
  const first = dots[0];
  const last = dots[dots.length - 1];
  const bottomY = height - padding + 4;
  const areaPath = `M ${first.x} ${bottomY} L ${dots
    .map((d) => `${d.x} ${d.y}`)
    .join(' L ')} L ${last.x} ${bottomY} Z`;

  const deltaKg = Math.round((last.weightKg - first.weightKg) * 10) / 10;

  return {
    polylinePoints,
    areaPath,
    dots,
    minKg,
    maxKg,
    deltaKg,
  };
}

/**
 * Token-economical prompt for the 20:00 automatic daily summary (locked to Gemini 3.5 Flash-Lite).
 */
export function buildCompactDailySummaryPrompt(params: {
  summary: CalorieSummary;
  proteinTarget: number;
  carbsTarget: number;
  fatTarget: number;
  meals: MealEntry[];
}): string {
  const { summary, proteinTarget, carbsTarget, fatTarget, meals } = params;
  const mealNames = meals.map((m) => `${m.name} (${m.calories}kcal)`).join(', ') || 'nincs rögzítve';
  return `Napi tömegnövelő kiértékelés (max 3 rövid mondatban): Bevitel ${summary.consumedKcal} kcal (célzóna: ${summary.minGoalKcal}-${summary.maxGoalKcal} kcal), P:${summary.proteinG}/${proteinTarget}g, CH:${summary.carbsG}/${carbsTarget}g, Zs:${summary.fatG}/${fatTarget}g. Ételek: ${mealNames}. Mi volt jó, és mennyi kcal/fehérje kell még lefekvés előtt?`;
}

export function buildMockDailySummaryText(params: {
  summary: CalorieSummary;
  proteinTarget: number;
  meals: MealEntry[];
}): string {
  const { summary, proteinTarget, meals } = params;
  const missingProt = Math.max(0, proteinTarget - summary.proteinG);

  if (summary.zoneStatus === 'under') {
    const protPart =
      missingProt > 0
        ? ` és még ${missingProt} g fehérjére`
        : ', a fehérjecélt viszont már szépen hoztad';
    return `Eddig ${ meals.length } étkezésből ${formatHuNumber(summary.consumedKcal)} kcal és ${summary.proteinG} g fehérje gyűlt össze. A ${formatHuNumber(summary.minGoalKcal)}–${formatHuNumber(summary.maxGoalKcal)} kcal célzóna alsó határához lefekvés előtt még legalább ${formatHuNumber(summary.missingToMinKcal)} kcal-ra${protPart} van szükséged (pl. egy gyors zabos-túrós vagy fehérjés esti turmixszal).`;
  }

  if (summary.zoneStatus === 'in_zone') {
    const protPart =
      missingProt > 0
        ? ` Lefekvés előtt már csak ~${missingProt} g könnyű fehérjét (pl. sovány túró vagy 1 adag fehérje vízzel) érdemes pótolni.`
        : ' A fehérjebeviteled is elérte a napi célt, kiváló, tiszta tömegnövelő napot zársz!';
    return `Pontosan a ${formatHuNumber(summary.minGoalKcal)}–${formatHuNumber(summary.maxGoalKcal)} kcal célzónában vagy (${formatHuNumber(summary.consumedKcal)} kcal, ${summary.proteinG} g fehérje).${protPart}`;
  }

  return `A mai beviteled ${formatHuNumber(summary.consumedKcal)} kcal (${summary.proteinG} g fehérje), ami ${formatHuNumber(summary.overMaxKcal)} kcal-val meghaladja a ${formatHuNumber(summary.maxGoalKcal)} kcal felső zónahatárt. A fehérjeellátottság stabil, ma már ne vigyél be extra kalóriát, figyelj a hidratálásra és a pihenésre.`;
}

export function buildMockAgentReply(params: {
  prompt: string;
  model: ModelOption;
  summary: CalorieSummary;
  proteinTarget: number;
  hasImage: boolean;
  imageName?: string;
  imageMode?: 'meal' | 'fridge';
  pantryItems?: PantryItem[];
  ticket?: ServerTicket;
}): {
  text: string;
  mealCard?: MealCardPayload;
  commandCard?: CommandBlockPayload;
  recognizedPantryItems?: Omit<PantryItem, 'id'>[];
} {
  const {
    prompt,
    model,
    summary,
    proteinTarget,
    hasImage,
    imageName,
    imageMode,
    pantryItems,
    ticket,
  } = params;
  const lower = prompt.toLowerCase();
  const missingProt = Math.max(0, proteinTarget - summary.proteinG);
  const zoneLabel = `${formatHuNumber(summary.minGoalKcal)}–${formatHuNumber(summary.maxGoalKcal)} kcal`;

  if (ticket) {
    return {
      text: `[${model}] Elemeztem a(z) ${ticket.server} "${ticket.title}" (${ticket.severity}) hibajegyet. A jelenség alapján érdemes ellenőrizni a szolgáltatás állapotát és a legutóbbi naplóbejegyzéseket az alábbi parancsokkal:`,
      commandCard: {
        title: `${ticket.id} • Diagnosztika és gyorsjavítás`,
        host: ticket.server,
        command: ticket.suggestedCommand,
      },
    };
  }

  if (imageMode === 'fridge' || (hasImage && lower.includes('hűtő'))) {
    const labelHint = imageName ? ` (${imageName})` : '';
    const detected: Omit<PantryItem, 'id'>[] = [
      { name: 'Skyr / Görög joghurt', quantity: '2 pohár', category: 'Alapanyag' },
      { name: 'Szeletelt pulykamell sonka', quantity: '200 g', category: 'Alapanyag' },
    ];
    return {
      text: `Hűtőfotó elemzése kész${labelHint}! Felismertem 2 új alapanyagot (Skyr joghurt, pulykamell sonka — hozzáadtam a Hűtő & Készételek listádhoz), és összeállítottam egy adagot a ${zoneLabel} célzónádhoz:`,
      mealCard: composeMealFromPantry(
        [
          ...(pantryItems ?? []),
          { id: 'tmp-1', ...detected[0] },
          { id: 'tmp-2', ...detected[1] },
        ],
        summary.missingKcal,
        missingProt
      ),
      recognizedPantryItems: detected,
    };
  }

  if (
    pantryItems &&
    (lower.includes('hűtő') ||
      lower.includes('meglévőkből') ||
      lower.includes('készlet'))
  ) {
    const composed = composeMealFromPantry(
      pantryItems,
      summary.missingKcal,
      missingProt
    );
    const listPreview = pantryItems.map((p) => p.name).join(', ');
    return {
      text: `[${model}] A kiválasztott otthoni készleted (${listPreview}) és a ${zoneLabel} célzónád (még min. ${formatHuNumber(summary.missingToMinKcal)} kcal / ${missingProt} g fehérje hiányzik) alapján ezt a pontos adagolást javaslom:`,
      mealCard: composed,
    };
  }

  if (hasImage || lower.includes('ételfotó') || lower.includes('címke') || lower.includes('fotó')) {
    const labelHint = imageName ? ` (${imageName})` : '';
    return {
      text: `Kép- és makróelemzés kész${labelHint}. A tányéron lévő adag becsült tápértéke kiválóan illeszkedik a mai ${zoneLabel} tömegnövelő zónádba:`,
      mealCard: {
        name: 'Grillezett csirkemell jázmin rizzsel és avokádóval',
        portion: '1 nagy tál (~480 g)',
        calories: 690,
        proteinG: 49,
        carbsG: 72,
        fatG: 21,
        ingredients: ['180 g csirkemellfilé', '210 g főtt jázmin rizs', '60 g avokádó', 'párolt brokkoli'],
      },
    };
  }

  if (lower.includes('kalóriabomba') || lower.includes('mentőöv') || lower.includes('turmix')) {
    const shake = generateRescueShake(summary.missingKcal, Math.max(25, missingProt));
    return {
      text: `Jelenleg ${formatHuNumber(summary.consumedKcal)} kcal-nál jársz (célzóna: ${zoneLabel}, minimumhoz még ${formatHuNumber(summary.missingToMinKcal)} kcal kell). Itt egy gyorsan iható mentőöv recept:`,
      mealCard: shake,
    };
  }

  if (
    lower.includes('szerver') ||
    lower.includes('docker') ||
    lower.includes('recsk') ||
    lower.includes('azure') ||
    lower.includes('diagnosztika')
  ) {
    return {
      text: `Mindkét csomópont elérhető Tailscale hálózaton keresztül (recskszerver: 12/12 konténer fut, Azure VM: 6/6 konténer fut). Ha részletes konténer- és memóriastatisztikát szeretnél lekérni SSH-n:`,
      commandCard: {
        title: 'Tailscale SSH gyors állapotellenőrzés',
        host: 'recskszerver.tailnet',
        command: 'ssh pocok@recskszerver "docker ps --format \'table {{.Names}}\\t{{.Status}}\' && free -h && df -h /"',
      },
    };
  }

  if (lower.includes('étkezési ablak') || lower.includes('naptár') || lower.includes('mikor egyek')) {
    return {
      text: `Mai étkezési ablakok a naptárad alapján:\n• 13:15 – 13:50: Ebéd a 14:00-s Kiberbiztonság labor + Hálózatbiztonság blokk előtt (5 órás egybefüggő sáv!).\n• 16:20 (folyosói szünet): Gyors banán + fehérjeszelet vagy shaker (450 kcal).\n• 19:30: Meleg vacsora hazaérkezés után a ${zoneLabel} célzóna eléréséhez.`,
    };
  }

  return {
    text: `Vettem (${model}). Mai egyenleged: ${formatHuNumber(summary.consumedKcal)} kcal (célzóna: ${zoneLabel}), szerverek: 2/2 online. Küldj egy ételfotót, állíts össze ételt a hűtőből, vagy kérj mentőöv turmixot!`,
  };
}
