export type TabId = 'chat' | 'bulking' | 'calendar' | 'servers';

export type ModelOption =
  | 'Gemini 3.5 Flash-Lite'
  | 'Gemini 4 Hydrogen'
  | 'Gemini 4 Neon'
  | 'Gemini 4 Carbon'
  | 'Claude Fable 5.2';

export const DEFAULT_MODEL: ModelOption = 'Gemini 3.5 Flash-Lite';
export const FLASH_LITE_MODEL_ID = 'gemini-3.5-flash-lite';

export interface MealEntry {
  id: string;
  time: string;
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  source?: 'manual' | 'ai-photo' | 'rescue-shake' | 'pantry-ai';
}

export interface MealPrefillDraft {
  name: string;
  time: string;
}

export interface WeightEntry {
  date: string; // e.g. '11.26'
  isoDate: string; // YYYY-MM-DD
  weightKg: number;
}

export interface WorkoutItem {
  id: string;
  title: string;
  detail: string;
  burnedKcal: number;
  time: string;
}

export interface SamsungHealthState {
  steps: number;
  stepGoal: number;
  burnedKcal: number;
  lastSync: string;
  workouts: WorkoutItem[];
}

export interface DailyHabit {
  id: string;
  label: string;
  type: 'counter' | 'toggle';
  current: number;
  target: number;
  completed: boolean;
}

export type PantryCategory = 'Alapanyag' | 'Készétel';

export interface PantryItem {
  id: string;
  name: string;
  quantity?: string;
  category: PantryCategory;
}

export interface ScheduledMealSlot {
  id: string;
  label: string;
  time: string; // HH:MM
  note: string;
  completed: boolean;
  completedAt?: string; // HH:MM when checked off
  optional?: boolean;
}

export type TodoCategory = 'Egyetem' | 'Szerver' | 'Személyes';

export interface TodoItem {
  id: string;
  text: string;
  category: TodoCategory;
  done: boolean;
  createdAt: string;
}

export type CalendarEventCategory =
  | 'Egyetem'
  | 'Edzés'
  | 'Szerver'
  | 'Étkezés'
  | 'Személyes';

export interface CalendarEvent {
  id: string;
  isoDate?: string; // YYYY-MM-DD for 7+ day grouping
  day?: 'today' | 'tomorrow'; // Backward-compatible legacy field
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  allDay?: boolean;
  title: string;
  location: string;
  description?: string;
  category?: CalendarEventCategory;
}

export interface KnowledgeNote {
  id: string;
  title: string;
  category: 'Recept' | 'Edzésterv' | 'Szerver' | 'Egyetem';
  content: string;
  updatedAt: string;
}

export interface ServerNode {
  id: string;
  name: string;
  host: string;
  online: boolean;
  uptime: string;
  cpuPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskPercent: number;
  containersRunning: number;
  containersTotal: number;
}

export type TicketSeverity = 'Critical' | 'High' | 'Medium';

export interface ServerTicket {
  id: string;
  server: string;
  title: string;
  severity: TicketSeverity;
  timestamp: string;
  summary: string;
  suggestedCommand: string;
}

export interface MealCardPayload {
  name: string;
  portion: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  ingredients?: string[];
  addedToDay?: boolean;
}

export interface CommandBlockPayload {
  title: string;
  host: string;
  command: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  model?: ModelOption;
  imageUrl?: string;
  imageLabel?: string;
  mealCard?: MealCardPayload;
  commandCard?: CommandBlockPayload;
  interrupted?: boolean;
}

export interface DailyAiSummaryRecord {
  date: string; // YYYY-MM-DD
  generatedAt: string; // HH:MM
  model: 'Gemini 3.5 Flash-Lite';
  modelId: 'gemini-3.5-flash-lite';
  text: string;
  consumedKcal: number;
  proteinG: number;
}

export interface DashboardData {
  baseCalorieGoal: number;
  minCalorieGoal?: number;
  maxCalorieGoal?: number;
  macroTargets: {
    proteinG: number;
    carbsG: number;
    fatG: number;
  };
  meals: MealEntry[];
  health: SamsungHealthState;
  weights: WeightEntry[];
  habits: DailyHabit[];
  beresTakenAt: number | null;
  pantry: PantryItem[];
  mealSchedules: Record<string, ScheduledMealSlot[]>;
  events: CalendarEvent[];
  todos: TodoItem[];
  notes: KnowledgeNote[];
  servers: ServerNode[];
  tickets: ServerTicket[];
  quietWindowEnabled: boolean;
  quietWindowReason: string;
  messages: ChatMessage[];
}

export type BrainDumpClassification =
  | {
      kind: 'weight';
      weightKg: number;
      rawText: string;
    }
  | {
      kind: 'todo';
      text: string;
      category: TodoCategory;
    };
