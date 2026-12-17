import { CONFIG } from './config';
import {
  type BrainDumpClassification,
  type CalendarEvent,
  type CalendarEventCategory,
  type ChatMessage,
  type DailyAiSummaryRecord,
  type DailyHabit,
  type DashboardData,
  DEFAULT_MODEL,
  FLASH_LITE_MODEL_ID,
  type MealEntry,
  type ModelOption,
  type PantryItem,
  type SamsungHealthState,
  type ScheduledMealSlot,
  type ServerTicket,
  type TodoItem,
  type WeightEntry,
} from './types';
import {
  DEFAULT_BASE_CALORIE_GOAL,
  DEFAULT_MAX_CALORIE_GOAL,
  DEFAULT_MIN_CALORIE_GOAL,
  addDaysIso,
  buildCompactDailySummaryPrompt,
  buildMockAgentReply,
  buildMockDailySummaryText,
  calculateCalorieSummary,
  classifyBrainDump,
  createDefaultMealSchedule,
  getCurrentHHMM,
  getLocalIsoDate,
  normalizeHabits,
  resolveEventIsoDate,
} from './utils/coreLogic';

const STORAGE_KEY = 'pocokcore_dashboard_v4';
const DAILY_SUMMARY_PREFIX = 'pocokcore_daily_summary_';

const DEMO_FOOD_PHOTO = '/src/assets/images/bulking_chicken_rice_bowl_1796827862948.jpg';

class BackendOfflineFallbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackendOfflineFallbackError';
  }
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('AI kérés megszakítva', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(new DOMException('AI kérés megszakítva', 'AbortError'));
    }

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function extractHHMMAndIso(
  rawValue: unknown
): { isoDate?: string; hhmm?: string } {
  if (typeof rawValue !== 'string') return {};
  const trimmed = rawValue.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) {
    return { hhmm: trimmed };
  }
  const isoDateTimeMatch = /^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/.exec(
    trimmed
  );
  if (isoDateTimeMatch) {
    return { isoDate: isoDateTimeMatch[1], hhmm: isoDateTimeMatch[2] };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { isoDate: trimmed };
  }
  return {};
}

export function normalizeCalendarEvents(
  rawEvents: unknown[],
  todayIso = getLocalIsoDate(0)
): CalendarEvent[] {
  const validCategories: CalendarEventCategory[] = [
    'Egyetem',
    'Edzés',
    'Szerver',
    'Étkezés',
    'Személyes',
  ];

  return rawEvents
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => {
      const startParsed = extractHHMMAndIso(
        item.startTime ?? item.start_time ?? item.start
      );
      const endParsed = extractHHMMAndIso(
        item.endTime ?? item.end_time ?? item.end
      );

      const rawDay =
        item.day === 'today' || item.day === 'tomorrow'
          ? item.day
          : undefined;

      const candidateIso =
        typeof item.isoDate === 'string' && item.isoDate.trim()
          ? item.isoDate.trim().slice(0, 10)
          : typeof item.date === 'string' && item.date.trim()
          ? item.date.trim().slice(0, 10)
          : startParsed.isoDate;

      const resolvedIso = resolveEventIsoDate(
        { isoDate: candidateIso, day: rawDay },
        todayIso
      );

      const allDayFlag = Boolean(
        item.allDay ?? item.all_day ?? item.is_all_day ?? false
      );

      const startTime =
        startParsed.hhmm ?? (allDayFlag ? '00:00' : '09:00');
      const endTime =
        endParsed.hhmm ?? (allDayFlag ? '23:59' : startTime);

      const rawCat = typeof item.category === 'string' ? item.category : '';
      const category = validCategories.includes(rawCat as CalendarEventCategory)
        ? (rawCat as CalendarEventCategory)
        : undefined;

      const description =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : undefined;

      return {
        id:
          typeof item.id === 'string' && item.id
            ? item.id
            : `ev-${resolvedIso}-${idx}`,
        isoDate: resolvedIso,
        day: rawDay,
        startTime,
        endTime,
        allDay: allDayFlag || undefined,
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : typeof item.summary === 'string' && item.summary.trim()
            ? item.summary.trim()
            : 'Névtelen esemény',
        location:
          typeof item.location === 'string' ? item.location.trim() : '',
        description,
        category,
      };
    });
}

export function normalizeDashboardPayload(raw: DashboardData): DashboardData {
  const todayIso = getLocalIsoDate(0);
  return {
    ...raw,
    baseCalorieGoal: raw.baseCalorieGoal || DEFAULT_BASE_CALORIE_GOAL,
    minCalorieGoal: raw.minCalorieGoal ?? DEFAULT_MIN_CALORIE_GOAL,
    maxCalorieGoal: raw.maxCalorieGoal ?? DEFAULT_MAX_CALORIE_GOAL,
    habits: Array.isArray(raw.habits) ? normalizeHabits(raw.habits) : [],
    events: Array.isArray(raw.events)
      ? normalizeCalendarEvents(raw.events, todayIso)
      : [],
  };
}

export function loadStoredDailySummary(
  isoDate: string
): DailyAiSummaryRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${DAILY_SUMMARY_PREFIX}${isoDate}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DailyAiSummaryRecord;
    if (!parsed || parsed.date !== isoDate || !parsed.text) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredDailySummary(record: DailyAiSummaryRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${DAILY_SUMMARY_PREFIX}${record.date}`,
      JSON.stringify(record)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function createInitialMockData(): DashboardData {
  const todayIso = getLocalIsoDate(0);
  const tomorrowIso = getLocalIsoDate(1);

  return {
    baseCalorieGoal: DEFAULT_BASE_CALORIE_GOAL,
    minCalorieGoal: DEFAULT_MIN_CALORIE_GOAL,
    maxCalorieGoal: DEFAULT_MAX_CALORIE_GOAL,
    macroTargets: {
      proteinG: 150,
      carbsG: 320,
      fatG: 80,
    },
    meals: [
      {
        id: 'm-1',
        time: '07:45',
        name: 'Dupla mogyoróvajas zabkása tejsavóval és banánnal',
        calories: 780,
        proteinG: 46,
        carbsG: 94,
        fatG: 24,
        source: 'manual',
      },
      {
        id: 'm-2',
        time: '10:30',
        name: 'Görög joghurt, granola és mandula',
        calories: 380,
        proteinG: 29,
        carbsG: 74,
        fatG: 17,
        source: 'manual',
      },
      {
        id: 'm-3',
        time: '12:40',
        name: 'Grillezett csirkemell jázmin rizzsel és avokádóval',
        calories: 690,
        proteinG: 49,
        carbsG: 72,
        fatG: 21,
        source: 'ai-photo',
      },
    ],
    health: {
      steps: 8420,
      stepGoal: 10000,
      burnedKcal: 340,
      lastSync: '13:12',
      workouts: [
        {
          id: 'w-1',
          title: 'Reggeli könnyű futás',
          detail: '4.8 km • 5:25 /km átlagtempó',
          burnedKcal: 310,
          time: '06:50',
        },
        {
          id: 'w-2',
          title: 'Kampusz séta (automatikus)',
          detail: '1.4 km • aktív gyaloglás',
          burnedKcal: 30,
          time: '11:45',
        },
      ],
    },
    weights: [
      { date: '11.27', isoDate: '2026-11-27', weightKg: 58.1 },
      { date: '11.28', isoDate: '2026-11-28', weightKg: 58.2 },
      { date: '11.29', isoDate: '2026-11-29', weightKg: 58.1 },
      { date: '11.30', isoDate: '2026-11-30', weightKg: 58.4 },
      { date: '12.01', isoDate: '2026-12-01', weightKg: 58.5 },
      { date: '12.02', isoDate: '2026-12-02', weightKg: 58.6 },
      { date: '12.03', isoDate: '2026-12-03', weightKg: 58.8 },
      { date: '12.04', isoDate: '2026-12-04', weightKg: 58.7 },
      { date: '12.05', isoDate: '2026-12-05', weightKg: 59.0 },
      { date: '12.06', isoDate: '2026-12-06', weightKg: 59.1 },
      { date: '12.07', isoDate: '2026-12-07', weightKg: 59.2 },
      { date: '12.08', isoDate: '2026-12-08', weightKg: 59.3 },
      { date: '12.09', isoDate: '2026-12-09', weightKg: 59.4 },
      { date: '12.10', isoDate: '2026-12-10', weightKg: 59.5 },
    ],
    habits: [
      {
        id: 'h-vit-c',
        label: 'C-vitamin',
        type: 'toggle',
        current: 1,
        target: 1,
        completed: true,
      },
      {
        id: 'h-vit-d',
        label: 'D-vitamin',
        type: 'toggle',
        current: 1,
        target: 1,
        completed: true,
      },
      {
        id: 'h-magnesium',
        label: 'Magnézium',
        type: 'toggle',
        current: 0,
        target: 1,
        completed: false,
      },
      {
        id: 'h-beres',
        label: 'Béres Csepp + C',
        type: 'toggle',
        current: 0,
        target: 1,
        completed: false,
      },
      {
        id: 'h-water',
        label: '3L Víz',
        type: 'counter',
        current: 2,
        target: 3,
        completed: false,
      },
    ],
    beresTakenAt: null,
    pantry: [
      {
        id: 'p-1',
        name: 'Csirkemellfilé',
        quantity: '450 g',
        category: 'Alapanyag',
      },
      {
        id: 'p-2',
        name: 'Jázmin rizs',
        quantity: '1 kg',
        category: 'Alapanyag',
      },
      {
        id: 'p-3',
        name: 'Zabpehely',
        quantity: '600 g',
        category: 'Alapanyag',
      },
      {
        id: 'p-4',
        name: 'Tojás',
        quantity: '8 db',
        category: 'Alapanyag',
      },
      {
        id: 'p-5',
        name: 'Földimogyoróvaj',
        quantity: '320 g',
        category: 'Alapanyag',
      },
      {
        id: 'p-6',
        name: 'Házi bolognai ragu tésztával',
        quantity: '1 nagy doboz',
        category: 'Készétel',
      },
      {
        id: 'p-7',
        name: 'Rántott csirkemell',
        quantity: '2 szelet',
        category: 'Készétel',
      },
    ],
    mealSchedules: {
      [todayIso]: createDefaultMealSchedule({
        morningDone: true,
        snackDone: true,
        lunchTime: '13:30',
        lunchNote: 'Kiberbiztonság labor előtt dobozból',
      }),
      [tomorrowIso]: createDefaultMealSchedule({
        morningDone: false,
        snackDone: false,
        lunchTime: '13:15',
        lunchNote: 'Konzultáció után menza / otthoni bolognai',
      }),
    },
    events: [
      {
        id: 'ev-1',
        isoDate: todayIso,
        day: 'today',
        startTime: '10:00',
        endTime: '11:30',
        title: 'Operációs rendszerek előadás',
        location: 'Q épület A1',
        description: 'Kernel ütemezők és memórialapozás összefoglaló a ZH-ra.',
        category: 'Egyetem',
      },
      {
        id: 'ev-2',
        isoDate: todayIso,
        day: 'today',
        startTime: '14:00',
        endTime: '16:30',
        title: 'Kiberbiztonság labor',
        location: 'IB.214 labor',
        description: 'Wireshark csomagelemzés és IDS szabályok éles tesztelése.',
        category: 'Egyetem',
      },
      {
        id: 'ev-3',
        isoDate: todayIso,
        day: 'today',
        startTime: '16:40',
        endTime: '19:00',
        title: 'Hálózatbiztonság és SIEM gyakorlat',
        location: 'IB.110 labor',
        description: '5 órás egybefüggő sáv második fele — vigyél dobozos ételt vagy shakert!',
        category: 'Egyetem',
      },
      {
        id: 'ev-4',
        isoDate: todayIso,
        day: 'today',
        startTime: '20:15',
        endTime: '21:30',
        title: 'Felsőtest hipertrófia edzés',
        location: 'Konditerem',
        description: 'Fekvenyomás 4×6–8, húzódzkodás súllyal 4×8, vállból nyomás 3×10.',
        category: 'Edzés',
      },
      {
        id: 'ev-5',
        isoDate: tomorrowIso,
        day: 'tomorrow',
        startTime: '08:15',
        endTime: '10:00',
        title: 'Elosztott rendszerek szeminárium',
        location: 'IE.220',
        category: 'Egyetem',
      },
      {
        id: 'ev-6',
        isoDate: tomorrowIso,
        day: 'tomorrow',
        startTime: '10:15',
        endTime: '13:00',
        title: 'Felhőarchitektúrák projekt konzultáció',
        location: 'IB.308',
        description: 'Terraform + Tailscale privát hálózati topológia demó.',
        category: 'Egyetem',
      },
      {
        id: 'ev-7',
        isoDate: tomorrowIso,
        day: 'tomorrow',
        startTime: '18:00',
        endTime: '18:45',
        title: 'recskszerver ZFS snapshot és frissítési ablak',
        location: 'Tailscale SSH',
        category: 'Szerver',
      },
      // Day +2 intentionally has no events to showcase clean empty-day handling
      {
        id: 'ev-8',
        isoDate: addDaysIso(todayIso, 3),
        startTime: '08:00',
        endTime: '20:00',
        title: 'Kiberbiztonság CTF & Hackathon maraton',
        location: 'BME I épület Aula',
        description: '12 órás csapatverseny — pakolj 2 doboz készételt és mentőöv turmixot!',
        category: 'Egyetem',
      },
      {
        id: 'ev-9',
        isoDate: addDaysIso(todayIso, 4),
        startTime: '00:00',
        endTime: '23:59',
        allDay: true,
        title: 'Féléves projekt dokumentáció leadási határidő',
        location: '',
        description: 'Moodle feltöltés éjfélig PDF formátumban, mellékletekkel.',
        category: 'Egyetem',
      },
      {
        id: 'ev-10',
        isoDate: addDaysIso(todayIso, 4),
        startTime: '17:30',
        endTime: '19:00',
        title: 'Alsótest erő- és tömegnövelő edzés',
        location: 'Konditerem',
        description: 'Guggolás 4×6, román felhúzás 3×8, vádli 4×15.',
        category: 'Edzés',
      },
      // Day +5 intentionally empty
      {
        id: 'ev-11',
        isoDate: addDaysIso(todayIso, 6),
        startTime: '11:00',
        endTime: '13:00',
        title: 'Heti meal prep & bevásárlás (csirke, rizs, zab)',
        location: 'Otthon',
        description: 'Előre dobozolás 4 napra a 2 300–2 600 kcal célzónához.',
        category: 'Étkezés',
      },
      {
        id: 'ev-12',
        isoDate: addDaysIso(todayIso, 6),
        startTime: '19:00',
        endTime: '20:00',
        title: 'Azure VM & recskszerver heti backup audit',
        location: 'Tailscale SSH',
        description: 'PostgreSQL dumpok és Docker volume mentések ellenőrzése.',
        category: 'Szerver',
      },
    ],
    todos: [
      {
        id: 'td-1',
        text: 'Kiberbiztonság labor Wireshark pcap elemzés feltöltése',
        category: 'Egyetem',
        done: false,
        createdAt: 'Ma 09:15',
      },
      {
        id: 'td-2',
        text: 'recskszerver PostgreSQL éjszakai backup rotáció ellenőrzése',
        category: 'Szerver',
        done: false,
        createdAt: 'Ma 11:05',
      },
      {
        id: 'td-3',
        text: '1 kg földimogyoróvaj + 2 kg zabpehely utánpótlás rendelés',
        category: 'Személyes',
        done: true,
        createdAt: 'Tegnap',
      },
    ],
    notes: [
      {
        id: 'nt-1',
        title: '960 kcal Célzóna Mentőöv Turmix Alaprecept',
        category: 'Recept',
        content:
          '320 ml 3,5% tej + 90 g zabpehely + 40 g mogyoróvaj + 1 banán + 45 g tejsavó fehérje. Először a zabot őröld porrá szárazon, így csomómentesen iható labor előtt is.',
        updatedAt: '2026.12.07',
      },
      {
        id: 'nt-2',
        title: 'Heti 4 napos Upper / Lower tömegnövelő terv',
        category: 'Edzésterv',
        content:
          'Kedd & Péntek: Felsőtest (fekvenyomás 4×6-8, húzódzkodás súllyal 4×8, vállból nyomás 3×10). Szerda & Szombat: Alsótest (guggolás 4×6, román felhúzás 3×8, vádli 4×15).',
        updatedAt: '2026.12.04',
      },
      {
        id: 'nt-3',
        title: 'Tailscale + PocokPanel gyors SSH alagutak',
        category: 'Szerver',
        content:
          'recskszerver belső IP: 100.84.12.10 (port 2222). Azure VM reverse proxy: 100.84.12.44. Caddy konfig újratöltés: docker exec caddy caddy reload --config /etc/caddy/Caddyfile.',
        updatedAt: '2026.12.08',
      },
    ],
    servers: [
      {
        id: 'srv-recsk',
        name: 'recskszerver',
        host: '100.84.12.10 • Otthoni Homelab',
        online: true,
        uptime: '43 nap 09 óra',
        cpuPercent: 18,
        ramUsedGb: 19.4,
        ramTotalGb: 32,
        diskPercent: 68,
        containersRunning: 12,
        containersTotal: 12,
      },
      {
        id: 'srv-azure',
        name: 'Azure VM',
        host: '100.84.12.44 • West Europe B2s',
        online: true,
        uptime: '20 nap 02 óra',
        cpuPercent: 34,
        ramUsedGb: 3.1,
        ramTotalGb: 4,
        diskPercent: 54,
        containersRunning: 6,
        containersTotal: 6,
      },
    ],
    tickets: [
      {
        id: 'PP-142',
        server: 'Azure VM',
        title: 'RAM kihasználtság tartósan 77% felett (FastAPI worker cache)',
        severity: 'High',
        timestamp: 'Ma 12:18',
        summary: 'Az uvicorn worker folyamatok memóriafoglalása 2.1 GB-ra nőtt az éjszakai szinkron óta.',
        suggestedCommand:
          'ssh pocok@azure-vm "docker stats --no-stream && docker compose -f /opt/pocokcore/docker-compose.yml restart api-worker"',
      },
      {
        id: 'PP-139',
        server: 'recskszerver',
        title: 'ZFS pool scrub esedékes 48 órán belül (tank0)',
        severity: 'Medium',
        timestamp: 'Tegnap 21:40',
        summary: 'Havi ütemezett integritásellenőrzés még nem futott le a 4 TB-os tükör tömbön.',
        suggestedCommand:
          'ssh pocok@recskszerver "sudo zpool status tank0 && sudo zpool scrub tank0"',
      },
    ],
    quietWindowEnabled: true,
    quietWindowReason: '14:00–19:00 Egyetemi labor sáv • Csak Critical riasztás aktív',
    messages: [
      {
        id: 'msg-1',
        role: 'user',
        text: 'Ebéd a labor előtt, szerinted mennyi makró ez a tál?',
        timestamp: '12:38',
        imageUrl: DEMO_FOOD_PHOTO,
        imageLabel: 'csirke_rizs_avokado.jpg',
      },
      {
        id: 'msg-2',
        role: 'assistant',
        model: DEFAULT_MODEL,
        text: 'Szép tiszta tömegnövelő ebéd! A tálon ~180 g grillezett csirkemell, egy bőséges adag jázmin rizs, fél avokádó és brokkoli látható. Rögzítettem az adatokat, vagy hozzáadhatod egy újabb adagként:',
        timestamp: '12:39',
        mealCard: {
          name: 'Grillezett csirkemell jázmin rizzsel és avokádóval',
          portion: '1 tál (~480 g)',
          calories: 690,
          proteinG: 49,
          carbsG: 72,
          fatG: 21,
          addedToDay: true,
        },
      },
      {
        id: 'msg-3',
        role: 'assistant',
        model: DEFAULT_MODEL,
        text: 'Figyelem: 14:00-tól 19:00-ig egybefüggő Kiberbiztonság + Hálózatbiztonság laborod lesz, és még 450 kcal hiányzik a 2 300–2 600 kcal napi célzónád alsó határához. Dobj be egy shaker turmixot vagy állíts össze gyors ételt a Hűtő & Készételek készletből!',
        timestamp: '13:15',
      },
    ],
  };
}

function loadStoredMockData(): DashboardData {
  if (typeof window === 'undefined') return createInitialMockData();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialMockData();
    const parsed = JSON.parse(raw) as DashboardData;
    if (
      !parsed ||
      !Array.isArray(parsed.meals) ||
      !Array.isArray(parsed.pantry) ||
      !parsed.mealSchedules
    ) {
      return createInitialMockData();
    }
    return normalizeDashboardPayload(parsed);
  } catch {
    return createInitialMockData();
  }
}

export function saveStoredMockData(data: DashboardData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota issues in restricted contexts
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${CONFIG.API_BASE}${path}`, init);
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      throw err;
    }
    throw new BackendOfflineFallbackError(`Hálózati kapcsolat nem elérhető: ${path}`);
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.toLowerCase().includes('application/json');

  if (!response.ok) {
    if (!isJson) {
      throw new BackendOfflineFallbackError(`API végpont nem elérhető (${response.status}): ${path}`);
    }
    throw new Error(`API hiba (${response.status}): ${path}`);
  }

  if (!isJson) {
    throw new BackendOfflineFallbackError(`Nem JSON válasz érkezett: ${path}`);
  }

  return (await response.json()) as T;
}

export const api = {
  async getDashboard(): Promise<DashboardData> {
    if (CONFIG.USE_MOCK) {
      return loadStoredMockData();
    }
    try {
      const remote = await requestJson<DashboardData>('/dashboard', { method: 'GET' });
      return normalizeDashboardPayload(remote);
    } catch (err) {
      if (err instanceof BackendOfflineFallbackError) {
        return loadStoredMockData();
      }
      throw err;
    }
  },

  async sendChat(params: {
    prompt: string;
    model: ModelOption;
    imageFile?: File | null;
    imageDataUrl?: string;
    imageMode?: 'meal' | 'fridge';
    pantryItems?: PantryItem[];
    ticket?: ServerTicket;
    currentData: DashboardData;
    signal?: AbortSignal;
  }): Promise<{
    message: ChatMessage;
    recognizedPantryItems?: Omit<PantryItem, 'id'>[];
  }> {
    const {
      prompt,
      model,
      imageFile,
      imageDataUrl,
      imageMode,
      pantryItems,
      ticket,
      currentData,
      signal,
    } = params;

    const activeModel: ModelOption = model || DEFAULT_MODEL;

    if (!CONFIG.USE_MOCK) {
      try {
        if (imageFile) {
          const formData = new FormData();
          formData.append('prompt', prompt);
          formData.append('model', activeModel);
          formData.append('image', imageFile);
          if (imageMode) formData.append('image_mode', imageMode);
          if (ticket) formData.append('ticket_id', ticket.id);
          if (pantryItems) {
            formData.append('pantry', JSON.stringify(pantryItems));
          }
          const message = await requestJson<ChatMessage>('/chat', {
            method: 'POST',
            body: formData,
            signal,
          });
          return { message };
        }

        const message = await requestJson<ChatMessage>('/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt,
            model: activeModel,
            ticketId: ticket?.id,
            pantryItems,
          }),
          signal,
        });
        return { message };
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) {
          throw err;
        }
      }
    }

    await abortableDelay(650, signal);

    const summary = calculateCalorieSummary(
      currentData.meals,
      currentData.baseCalorieGoal,
      currentData.health.burnedKcal,
      {
        minGoalKcal: currentData.minCalorieGoal,
        maxGoalKcal: currentData.maxCalorieGoal,
      }
    );

    const reply = buildMockAgentReply({
      prompt,
      model: activeModel,
      summary,
      proteinTarget: currentData.macroTargets.proteinG,
      hasImage: Boolean(imageFile || imageDataUrl),
      imageName: imageFile?.name,
      imageMode,
      pantryItems,
      ticket,
    });

    const timestamp = getCurrentHHMM();

    return {
      message: {
        id: `msg-${Date.now()}-ai`,
        role: 'assistant',
        model: activeModel,
        text: reply.text,
        timestamp,
        mealCard: reply.mealCard,
        commandCard: reply.commandCard,
      },
      recognizedPantryItems: reply.recognizedPantryItems,
    };
  },

  /**
   * Generates the 20:00 daily calorie & macro evaluation strictly locked to Gemini 3.5 Flash-Lite
   * (gemini-3.5-flash-lite), never adding messages to the main chat stream.
   */
  async generateDailyNutritionSummary(params: {
    isoDate: string;
    currentData: DashboardData;
    signal?: AbortSignal;
  }): Promise<DailyAiSummaryRecord> {
    const { isoDate, currentData, signal } = params;
    const summary = calculateCalorieSummary(
      currentData.meals,
      currentData.baseCalorieGoal,
      currentData.health.burnedKcal,
      {
        minGoalKcal: currentData.minCalorieGoal,
        maxGoalKcal: currentData.maxCalorieGoal,
      }
    );

    const compactPrompt = buildCompactDailySummaryPrompt({
      summary,
      proteinTarget: currentData.macroTargets.proteinG,
      carbsTarget: currentData.macroTargets.carbsG,
      fatTarget: currentData.macroTargets.fatG,
      meals: currentData.meals,
    });

    const generatedAt = getCurrentHHMM();

    if (!CONFIG.USE_MOCK) {
      try {
        const res = await requestJson<{ text?: string; reply?: string }>(
          '/chat',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: compactPrompt,
              model: FLASH_LITE_MODEL_ID,
              ephemeral: true,
              purpose: 'daily_nutrition_summary',
            }),
            signal,
          }
        );
        const text =
          res.text ||
          res.reply ||
          buildMockDailySummaryText({
            summary,
            proteinTarget: currentData.macroTargets.proteinG,
            meals: currentData.meals,
          });
        return {
          date: isoDate,
          generatedAt,
          model: 'Gemini 3.5 Flash-Lite',
          modelId: FLASH_LITE_MODEL_ID,
          text,
          consumedKcal: summary.consumedKcal,
          proteinG: summary.proteinG,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
      }
    } else {
      await abortableDelay(300, signal);
    }

    return {
      date: isoDate,
      generatedAt,
      model: 'Gemini 3.5 Flash-Lite',
      modelId: FLASH_LITE_MODEL_ID,
      text: buildMockDailySummaryText({
        summary,
        proteinTarget: currentData.macroTargets.proteinG,
        meals: currentData.meals,
      }),
      consumedKcal: summary.consumedKcal,
      proteinG: summary.proteinG,
    };
  },

  async addMeal(meal: Omit<MealEntry, 'id'>): Promise<MealEntry> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<MealEntry>('/meal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(meal),
        });
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }
    return {
      ...meal,
      id: `m-${Date.now()}`,
    };
  },

  async updateMeal(meal: MealEntry): Promise<MealEntry> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<MealEntry>(
          `/meals/${encodeURIComponent(meal.id)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(meal),
          }
        );
      } catch {
        return meal;
      }
    }
    return meal;
  },

  async deleteMeal(mealId: string): Promise<{ deletedId: string }> {
    if (!CONFIG.USE_MOCK) {
      try {
        await requestJson(`/meals/${encodeURIComponent(mealId)}`, {
          method: 'DELETE',
        });
      } catch {
        // Graceful fallback preserving local deletion on 404/405/network error
      }
    }
    return { deletedId: mealId };
  },

  async logWeight(weightKg: number): Promise<WeightEntry> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<WeightEntry>('/weight', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ weightKg }),
        });
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }
    const isoDate = getLocalIsoDate(0);
    const [, mm, dd] = isoDate.split('-');
    return {
      date: `${mm}.${dd}`,
      isoDate,
      weightKg: Math.round(weightKg * 10) / 10,
    };
  },

  async submitBrainDump(text: string): Promise<{
    classification: BrainDumpClassification;
    weightEntry?: WeightEntry;
    todoItem?: TodoItem;
  }> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson('/brain-dump', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }

    const classification = classifyBrainDump(text);
    if (!classification) {
      throw new Error('Üres bejegyzés');
    }

    if (classification.kind === 'weight') {
      const weightEntry = await this.logWeight(classification.weightKg);
      return { classification, weightEntry };
    }

    const hhmm = getCurrentHHMM();
    const todoItem: TodoItem = {
      id: `td-${Date.now()}`,
      text: classification.text,
      category: classification.category,
      done: false,
      createdAt: `Ma ${hhmm}`,
    };

    return { classification, todoItem };
  },

  async syncSamsungHealth(current: SamsungHealthState): Promise<SamsungHealthState> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<SamsungHealthState>('/health/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }

    const addedSteps = 340;
    const addedKcal = 18;
    const hhmm = getCurrentHHMM();

    return {
      ...current,
      steps: current.steps + addedSteps,
      burnedKcal: current.burnedKcal + addedKcal,
      lastSync: hhmm,
    };
  },

  async updatePantry(
    payload:
      | { action: 'add'; item: Omit<PantryItem, 'id'> }
      | { action: 'delete'; id: string }
  ): Promise<{ added?: PantryItem; deletedId?: string }> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<{ added?: PantryItem; deletedId?: string }>('/pantry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }

    if (payload.action === 'add') {
      return {
        added: {
          ...payload.item,
          id: `p-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        },
      };
    }

    return { deletedId: payload.id };
  },

  async updateSupplements(payload: {
    habits: DailyHabit[];
    beresTakenAt: number | null;
  }): Promise<{ habits: DailyHabit[]; beresTakenAt: number | null }> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<{ habits: DailyHabit[]; beresTakenAt: number | null }>(
          '/supplements',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }

    return payload;
  },

  async saveMealSchedule(payload: {
    date: string;
    slots: ScheduledMealSlot[];
  }): Promise<{ date: string; slots: ScheduledMealSlot[] }> {
    if (!CONFIG.USE_MOCK) {
      try {
        return await requestJson<{ date: string; slots: ScheduledMealSlot[] }>(
          '/meal-schedule',
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );
      } catch (err) {
        if (!(err instanceof BackendOfflineFallbackError)) throw err;
      }
    }

    return payload;
  },
};
