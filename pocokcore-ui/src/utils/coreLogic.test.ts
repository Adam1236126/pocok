import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COFFEE_BAN_DURATION_MS,
  DEFAULT_MAX_CALORIE_GOAL,
  DEFAULT_MIN_CALORIE_GOAL,
  addDaysIso,
  annotateScheduleBlocks,
  buildCalendarAgendaDays,
  buildMockDailySummaryText,
  buildWeightChartPoints,
  calculateCalorieSummary,
  classifyBrainDump,
  composeMealFromPantry,
  computeEventDurationInfo,
  createDefaultMealSchedule,
  evaluateMealSchedule,
  formatHuNumber,
  formatHungarianDateLabels,
  generateRescueShake,
  getBudapestClock,
  getCoffeeBanStatus,
  getNowLineInsertionIndex,
  normalizeHabits,
  resolveEventIsoDate,
  resolveSafeModel,
} from './coreLogic';
import type {
  CalendarEvent,
  DailyHabit,
  MealEntry,
  PantryItem,
  WeightEntry,
} from '../types';

test('formatHuNumber formats positive and negative values with space separators', () => {
  assert.equal(formatHuNumber(1850), '1 850');
  assert.equal(formatHuNumber(-450), '-450');
  assert.equal(formatHuNumber(2300), '2 300');
});

test('resolveSafeModel defaults to Gemini 3.5 Flash-Lite when empty or unknown', () => {
  assert.equal(resolveSafeModel(undefined), 'Gemini 3.5 Flash-Lite');
  assert.equal(resolveSafeModel(''), 'Gemini 3.5 Flash-Lite');
  assert.equal(resolveSafeModel('gemini-3.5-flash-lite'), 'Gemini 3.5 Flash-Lite');
  assert.equal(resolveSafeModel('Unknown Model'), 'Gemini 3.5 Flash-Lite');
  assert.equal(resolveSafeModel('Gemini 4 Neon'), 'Gemini 4 Neon');
});

test('normalizeHabits migrates legacy B-vitamin entries to Magnézium', () => {
  const legacy: DailyHabit[] = [
    { id: 'h-vit-c', label: 'C-vitamin', type: 'toggle', current: 1, target: 1, completed: true },
    { id: 'h-vit-b', label: 'B-vitamin komplex', type: 'toggle', current: 0, target: 1, completed: false },
  ];
  const normalized = normalizeHabits(legacy);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[1].id, 'h-magnesium');
  assert.equal(normalized[1].label, 'Magnézium');
});

test('classifyBrainDump detects morning weight entries with dot or comma', () => {
  const res1 = classifyBrainDump('59.4 kg reggel');
  assert.deepEqual(res1, {
    kind: 'weight',
    weightKg: 59.4,
    rawText: '59.4 kg reggel',
  });

  const res2 = classifyBrainDump('Reggeli mérés: 60,2kg');
  assert.equal(res2?.kind, 'weight');
  if (res2?.kind === 'weight') {
    assert.equal(res2.weightKg, 60.2);
  }
});

test('classifyBrainDump routes server, university, and personal todos accurately', () => {
  const srv = classifyBrainDump('megnézni docker backupot recskszerveren');
  assert.deepEqual(srv, {
    kind: 'todo',
    text: 'megnézni docker backupot recskszerveren',
    category: 'Szerver',
  });

  const uni = classifyBrainDump('Kiberbiztonság labor jegyzőkönyv leadása');
  assert.deepEqual(uni, {
    kind: 'todo',
    text: 'Kiberbiztonság labor jegyzőkönyv leadása',
    category: 'Egyetem',
  });

  const personal = classifyBrainDump('venni mogyoróvajat és zabpelyhet');
  assert.deepEqual(personal, {
    kind: 'todo',
    text: 'venni mogyoróvajat és zabpelyhet',
    category: 'Személyes',
  });
});

test('calculateCalorieSummary evaluates 2300-2600 kcal target zone (under, in_zone, over)', () => {
  assert.equal(DEFAULT_MIN_CALORIE_GOAL, 2300);
  assert.equal(DEFAULT_MAX_CALORIE_GOAL, 2600);

  const underMeals: MealEntry[] = [
    { id: '1', time: '08:00', name: 'Zabkása', calories: 850, proteinG: 48, carbsG: 105, fatG: 26 },
    { id: '2', time: '12:30', name: 'Csirke rizs', calories: 1000, proteinG: 76, carbsG: 135, fatG: 36 },
  ];
  const under = calculateCalorieSummary(underMeals);
  assert.equal(under.consumedKcal, 1850);
  assert.equal(under.minGoalKcal, 2300);
  assert.equal(under.maxGoalKcal, 2600);
  assert.equal(under.zoneStatus, 'under');
  assert.equal(under.missingToMinKcal, 450);
  assert.equal(under.overMaxKcal, 0);

  const inZoneMeals: MealEntry[] = [
    ...underMeals,
    { id: '3', time: '17:00', name: 'Uzsonna shake', calories: 600, proteinG: 35, carbsG: 70, fatG: 18 },
  ];
  const inZone = calculateCalorieSummary(inZoneMeals);
  assert.equal(inZone.consumedKcal, 2450);
  assert.equal(inZone.zoneStatus, 'in_zone');
  assert.equal(inZone.missingToMinKcal, 0);
  assert.equal(inZone.overMaxKcal, 0);

  const overMeals: MealEntry[] = [
    ...inZoneMeals,
    { id: '4', time: '21:00', name: 'Esti szendvics', calories: 300, proteinG: 18, carbsG: 32, fatG: 10 },
  ];
  const over = calculateCalorieSummary(overMeals);
  assert.equal(over.consumedKcal, 2750);
  assert.equal(over.zoneStatus, 'over');
  assert.equal(over.overMaxKcal, 150);

  const summaryText = buildMockDailySummaryText({
    summary: inZone,
    proteinTarget: 150,
    meals: inZoneMeals,
  });
  assert.ok(summaryText.includes('2 300–2 600 kcal'));
});

test('generateRescueShake scales shake size to deficit', () => {
  const large = generateRescueShake(1000, 46);
  assert.ok(large.calories >= 900);
  assert.ok(large.proteinG >= 46);

  const moderate = generateRescueShake(550, 30);
  assert.equal(moderate.calories, 640);
});

test('annotateScheduleBlocks computes past, ongoing, upcoming countdowns and Now line index', () => {
  const events: CalendarEvent[] = [
    {
      id: 'e0',
      day: 'today',
      startTime: '10:00',
      endTime: '11:30',
      title: 'Operációs rendszerek',
      location: 'Q-A1',
      category: 'Egyetem',
    },
    {
      id: 'e1',
      day: 'today',
      startTime: '14:00',
      endTime: '16:30',
      title: 'Kiberbiztonság labor',
      location: 'IB.214',
      category: 'Egyetem',
    },
    {
      id: 'e2',
      day: 'today',
      startTime: '16:45',
      endTime: '19:00',
      title: 'Hálózatbiztonság gyakorlat',
      location: 'IB.110',
      category: 'Egyetem',
    },
  ];

  const at1335 = annotateScheduleBlocks(events, '13:35', '2026-12-13');
  assert.equal(at1335[0].timelineState, 'past');
  assert.equal(at1335[1].timelineState, 'upcoming');
  assert.equal(at1335[1].isNextUpcoming, true);
  assert.equal(at1335[1].startsInLabel, '25 perc múlva');
  assert.equal(getNowLineInsertionIndex(events, '13:35'), 1);

  const at1500 = annotateScheduleBlocks(events, '15:00', '2026-12-13');
  assert.equal(at1500[1].timelineState, 'ongoing');
  assert.equal(at1500[2].isNextUpcoming, true);
  assert.equal(at1500[2].startsInLabel, '1 óra 45 perc múlva');
  assert.ok(at1500[1].blockHoursLabel?.includes('5 órás blokk szünet nélkül'));
});

test('7-day calendar helpers format Hungarian weekday labels, durations, and backward-compatible isoDates', () => {
  const todayIso = '2026-12-13'; // Vasárnap
  assert.equal(addDaysIso(todayIso, 2), '2026-12-15');

  const tueLabels = formatHungarianDateLabels('2026-12-15', todayIso);
  assert.equal(tueLabels.weekdayFull, 'Kedd');
  assert.equal(tueLabels.monthDayShort, 'dec. 15.');
  assert.equal(tueLabels.sectionTitle, 'Kedd · dec. 15.');

  const todayLabels = formatHungarianDateLabels(todayIso, todayIso);
  assert.equal(todayLabels.isToday, true);
  assert.equal(todayLabels.sectionTitle, 'Ma · Vasárnap, dec. 13.');

  // Duration calculation: 12 óra, 2 óra 30 perc, Egész napos
  assert.deepEqual(
    computeEventDurationInfo({ startTime: '08:00', endTime: '20:00' }),
    { isAllDay: false, durationMinutes: 720, durationLabel: '12 óra' }
  );
  assert.deepEqual(
    computeEventDurationInfo({ startTime: '00:00', endTime: '23:59', allDay: true }),
    { isAllDay: true, durationMinutes: 1440, durationLabel: 'Egész napos' }
  );

  // Backward compatibility with legacy `day` + explicit `isoDate` across 7+ days
  const mixedEvents: CalendarEvent[] = [
    {
      id: 'leg-today',
      day: 'today',
      startTime: '09:00',
      endTime: '10:30',
      title: 'Mai előadás',
      location: 'Q épület',
    },
    {
      id: 'leg-tmrw',
      day: 'tomorrow',
      startTime: '08:00',
      endTime: '20:00',
      title: '12 órás hackathon nap',
      location: 'I épület',
      description: 'Csapatverseny és prototípus demó',
    },
    {
      id: 'iso-day5',
      isoDate: '2026-12-18',
      startTime: '00:00',
      endTime: '23:59',
      allDay: true,
      title: 'Beadandó határidő',
      location: '',
    },
  ];

  assert.equal(resolveEventIsoDate(mixedEvents[0], todayIso), '2026-12-13');
  assert.equal(resolveEventIsoDate(mixedEvents[1], todayIso), '2026-12-14');
  assert.equal(resolveEventIsoDate(mixedEvents[2], todayIso), '2026-12-18');

  const agenda = buildCalendarAgendaDays(mixedEvents, todayIso, '11:00', 7);
  assert.equal(agenda.length, 7);
  assert.equal(agenda[0].hasEvents, true);
  assert.equal(agenda[0].events[0].timelineState, 'past');
  assert.equal(agenda[1].hasEvents, true);
  assert.equal(agenda[1].events[0].durationLabel, '12 óra');
  assert.equal(agenda[1].events[0].isNextGlobalUpcoming, true);
  assert.equal(agenda[2].isoDate, '2026-12-15');
  assert.equal(agenda[2].hasEvents, false); // Empty day handled cleanly
  assert.equal(agenda[5].isoDate, '2026-12-18');
  assert.equal(agenda[5].events[0].isAllDay, true);
  assert.equal(agenda[5].events[0].durationLabel, 'Egész napos');
});

test('getBudapestClock returns valid HH:MM and day progress percentage', () => {
  const snap = getBudapestClock(new Date('2026-12-10T19:30:00Z')); // 20:30 CET in Budapest
  assert.equal(snap.hhmm, '20:30');
  assert.equal(snap.isPastEightPm, true);
  assert.ok(snap.dayProgressPercent >= 85 && snap.dayProgressPercent <= 86);
});

test('buildWeightChartPoints calculates trend delta and valid SVG coordinates', () => {
  const weights: WeightEntry[] = [
    { date: '11.26', isoDate: '2026-11-26', weightKg: 58.0 },
    { date: '12.03', isoDate: '2026-12-03', weightKg: 58.7 },
    { date: '12.09', isoDate: '2026-12-09', weightKg: 59.4 },
  ];
  const chart = buildWeightChartPoints(weights, 320, 120, 16);
  assert.equal(chart.dots.length, 3);
  assert.equal(chart.deltaKg, 1.4);
  assert.ok(chart.polylinePoints.length > 0);
});

test('getCoffeeBanStatus computes active 2-hour countdown and clear state after 120 minutes', () => {
  const inactive = getCoffeeBanStatus(null, 1_700_000_000_000);
  assert.equal(inactive.state, 'inactive');

  const takenAt = new Date('2026-12-10T07:15:00Z').getTime(); // 08:15 CET in Budapest
  const active = getCoffeeBanStatus(takenAt, takenAt + 100 * 1000);
  assert.equal(active.state, 'active');
  assert.equal(active.countdownText, '01:58:20');
  assert.equal(active.freeAtHHMM, '10:15');

  const cleared = getCoffeeBanStatus(takenAt, takenAt + COFFEE_BAN_DURATION_MS + 1000);
  assert.equal(cleared.state, 'clear');
  assert.equal(cleared.countdownText, '00:00:00');
  assert.equal(cleared.freeAtHHMM, '10:15');
});

test('evaluateMealSchedule detects overdue unchecked slots and next upcoming meal', () => {
  const slots = createDefaultMealSchedule({ morningDone: true, snackDone: true });
  const evalAt1410 = evaluateMealSchedule(slots, '14:10');
  assert.equal(evalAt1410.hasOverdue, true);
  assert.equal(evalAt1410.dueSlots.length, 1);
  assert.equal(evalAt1410.dueSlots[0].label, 'Ebéd');
  assert.equal(evalAt1410.nextUpcomingSlot?.label, 'Uzsonna');
});

test('composeMealFromPantry prioritizes ready meals and calculates valid macros', () => {
  const pantry: PantryItem[] = [
    { id: 'p1', name: 'Bolognai ragu tésztával', quantity: '1 doboz', category: 'Készétel' },
    { id: 'p2', name: 'Reszelt trappista sajt', quantity: '50 g', category: 'Alapanyag' },
  ];
  const card = composeMealFromPantry(pantry, 750, 45);
  assert.ok(card.name.includes('Bolognai ragu'));
  assert.ok(card.calories >= 560);
  assert.ok(card.proteinG >= 36);
});
