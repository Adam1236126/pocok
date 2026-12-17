import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  createInitialMockData,
  loadStoredDailySummary,
  saveStoredDailySummary,
  saveStoredMockData,
} from './api';
import {
  type ChatMessage,
  type DailyAiSummaryRecord,
  type DashboardData,
  DEFAULT_MODEL,
  type KnowledgeNote,
  type MealCardPayload,
  type MealEntry,
  type MealPrefillDraft,
  type ModelOption,
  type PantryItem,
  type ScheduledMealSlot,
  type ServerTicket,
  type TabId,
  type TodoCategory,
} from './types';
import {
  COFFEE_BAN_DURATION_MS,
  calculateCalorieSummary,
  createDefaultMealSchedule,
  formatHuNumber,
  getBudapestClock,
  getCoffeeBanStatus,
  getCurrentHHMM,
  resolveSafeModel,
} from './utils/coreLogic';
import { TopHeader } from './components/TopHeader';
import { BottomNav } from './components/BottomNav';
import { BriefingChatTab } from './components/BriefingChatTab';
import { BulkingTab } from './components/BulkingTab';
import { CalendarNotesTab } from './components/CalendarNotesTab';
import { ServersTab } from './components/ServersTab';

const SELECTED_MODEL_STORAGE_KEY = 'pocokcore_selected_model';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [selectedModel, setSelectedModel] = useState<ModelOption>(() => {
    if (typeof window === 'undefined') return DEFAULT_MODEL;
    try {
      return resolveSafeModel(
        window.localStorage.getItem(SELECTED_MODEL_STORAGE_KEY)
      );
    } catch {
      return DEFAULT_MODEL;
    }
  });
  const [data, setData] = useState<DashboardData>(() => createInitialMockData());
  const [isLoading, setIsLoading] = useState(true);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [isSyncingHealth, setIsSyncingHealth] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [mealPrefillDraft, setMealPrefillDraft] =
    useState<MealPrefillDraft | null>(null);

  const [dailySummary, setDailySummary] =
    useState<DailyAiSummaryRecord | null>(() =>
      loadStoredDailySummary(getBudapestClock().isoDate)
    );
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);

  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [pendingImagePreview, setPendingImagePreview] = useState<string | null>(
    null
  );
  const [pendingImageMode, setPendingImageMode] = useState<'meal' | 'fridge'>(
    'meal'
  );

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const nextCaptureModeRef = useRef<'meal' | 'fridge'>('meal');
  const toastTimerRef = useRef<number | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const autoSummaryTriggeredDateRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3400);
  }, []);

  useEffect(() => {
    let mounted = true;
    api
      .getDashboard()
      .then((loaded) => {
        if (mounted) {
          setData(loaded);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setIsLoading(false);
          showToast('Helyi gyorsítótár betöltve.');
        }
      });
    return () => {
      mounted = false;
    };
  }, [showToast]);

  // Live 1s ticker while Béres Csepp 2-hour coffee ban is active, 30s otherwise for Europe/Budapest clock & 20:00 trigger
  useEffect(() => {
    const intervalMs = data.beresTakenAt !== null ? 1000 : 30000;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [data.beresTakenAt]);

  const budapestClock = getBudapestClock(new Date(nowMs));
  const coffeeBanStatus = getCoffeeBanStatus(data.beresTakenAt, nowMs);
  const currentHHMM = budapestClock.hhmm;

  useEffect(() => {
    setDailySummary(loadStoredDailySummary(budapestClock.isoDate));
  }, [budapestClock.isoDate]);

  const handleGenerateDailySummary = useCallback(
    async (isAutomatic = false) => {
      setIsGeneratingSummary(true);
      try {
        const record = await api.generateDailyNutritionSummary({
          isoDate: budapestClock.isoDate,
          currentData: data,
        });
        saveStoredDailySummary(record);
        setDailySummary(record);
        if (!isAutomatic) {
          showToast('Napi AI összegzés frissítve (Gemini 3.5 Flash-Lite).');
        }
      } catch {
        if (!isAutomatic) {
          showToast('Nem sikerült elkészíteni a napi összegzést.');
        }
      } finally {
        setIsGeneratingSummary(false);
      }
    },
    [budapestClock.isoDate, data, showToast]
  );

  // Automatic 20:00 (Europe/Budapest) daily nutrition summary trigger (runs at most once per day)
  useEffect(() => {
    if (isLoading) return;
    if (!budapestClock.isPastEightPm) return;
    if (autoSummaryTriggeredDateRef.current === budapestClock.isoDate) return;

    const existing = loadStoredDailySummary(budapestClock.isoDate);
    if (existing) {
      autoSummaryTriggeredDateRef.current = budapestClock.isoDate;
      setDailySummary(existing);
      return;
    }

    autoSummaryTriggeredDateRef.current = budapestClock.isoDate;
    void handleGenerateDailySummary(true);
  }, [
    isLoading,
    budapestClock.isPastEightPm,
    budapestClock.isoDate,
    handleGenerateDailySummary,
  ]);

  const updateDashboard = (updater: (prev: DashboardData) => DashboardData) => {
    setData((prev) => {
      const next = updater(prev);
      saveStoredMockData(next);
      return next;
    });
  };

  const handleSelectModel = (model: ModelOption) => {
    const safe = resolveSafeModel(model);
    setSelectedModel(safe);
    try {
      window.localStorage.setItem(SELECTED_MODEL_STORAGE_KEY, safe);
    } catch {
      // Ignore storage restrictions
    }
    showToast(`Aktív modell: ${safe}`);
  };

  const handleOpenCameraPicker = (mode: 'meal' | 'fridge' = 'meal') => {
    nextCaptureModeRef.current = mode;
    setPendingImageMode(mode);
    setActiveTab('chat');
    cameraInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const captureMode = nextCaptureModeRef.current;
    setPendingImageMode(captureMode);
    setPendingImageFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImagePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
    setActiveTab('chat');
    showToast(
      captureMode === 'fridge'
        ? 'Hűtőfotó csatolva — küldd el az alapanyagok felismeréséhez!'
        : 'Fotó csatolva — küldd el az étel- vagy címkeelemzéshez!'
    );
    e.target.value = '';
  };

  const handleClearPendingImage = () => {
    setPendingImageFile(null);
    setPendingImagePreview(null);
    setPendingImageMode('meal');
  };

  const handleStopChatRequest = () => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
    }
  };

  const handleSendChatMessage = async (
    prompt: string,
    opts?: {
      ticket?: ServerTicket;
      pantryItems?: PantryItem[];
    }
  ) => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
    }

    const controller = new AbortController();
    chatAbortRef.current = controller;

    const hhmm = getCurrentHHMM();
    const activeModel = resolveSafeModel(selectedModel);
    const attachedFile = pendingImageFile;
    const attachedPreview = pendingImagePreview;
    const attachedMode = pendingImageMode;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      role: 'user',
      text: prompt,
      timestamp: hhmm,
      imageUrl: attachedPreview || undefined,
      imageLabel: attachedFile?.name,
    };

    handleClearPendingImage();

    let snapshotData = data;
    updateDashboard((prev) => {
      snapshotData = {
        ...prev,
        messages: [...prev.messages, userMsg],
      };
      return snapshotData;
    });

    setIsSendingChat(true);
    try {
      const { message: aiReply, recognizedPantryItems } = await api.sendChat({
        prompt,
        model: activeModel,
        imageFile: attachedFile,
        imageDataUrl: attachedPreview || undefined,
        imageMode: attachedFile || attachedPreview ? attachedMode : undefined,
        pantryItems: opts?.pantryItems ?? snapshotData.pantry,
        ticket: opts?.ticket,
        currentData: snapshotData,
        signal: controller.signal,
      });

      const addedFromPhoto: PantryItem[] = [];
      if (recognizedPantryItems && recognizedPantryItems.length > 0) {
        for (const rawItem of recognizedPantryItems) {
          const res = await api.updatePantry({ action: 'add', item: rawItem });
          if (res.added) addedFromPhoto.push(res.added);
        }
      }

      updateDashboard((prev) => ({
        ...prev,
        pantry:
          addedFromPhoto.length > 0
            ? [...addedFromPhoto, ...prev.pantry]
            : prev.pantry,
        messages: [...prev.messages, aiReply],
      }));
    } catch (err) {
      const isAborted =
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');

      if (isAborted) {
        const interruptedMsg: ChatMessage = {
          id: `msg-${Date.now()}-aborted`,
          role: 'assistant',
          model: activeModel,
          text: '⏹ A válasz generálása megszakítva.',
          timestamp: getCurrentHHMM(),
          interrupted: true,
        };
        updateDashboard((prev) => ({
          ...prev,
          messages: [...prev.messages, interruptedMsg],
        }));
      } else {
        showToast('Nem sikerült elérni az Agent végpontot.');
      }
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
        setIsSendingChat(false);
      }
    }
  };

  const handleSubmitBrainDump = async (text: string) => {
    try {
      const res = await api.submitBrainDump(text);
      if (res.classification.kind === 'weight' && res.weightEntry) {
        const entry = res.weightEntry;
        updateDashboard((prev) => {
          const existingIdx = prev.weights.findIndex(
            (w) => w.isoDate === entry.isoDate
          );
          const nextWeights =
            existingIdx >= 0
              ? prev.weights.map((w, idx) => (idx === existingIdx ? entry : w))
              : [...prev.weights.slice(-13), entry];
          return {
            ...prev,
            weights: nextWeights,
          };
        });
        showToast(
          `Súlymérés (${entry.weightKg.toFixed(
            1
          )} kg) mentve a Tömegnövelés fülre!`
        );
      } else if (res.classification.kind === 'todo' && res.todoItem) {
        const todo = res.todoItem;
        updateDashboard((prev) => ({
          ...prev,
          todos: [todo, ...prev.todos],
        }));
        showToast(
          `Teendő besorolva (${todo.category}) → Naptár & Jegyzet fül!`
        );
      }
    } catch {
      showToast('Nem sikerült feldolgozni a Brain Dump bejegyzést.');
    }
  };

  const handleAddMealFromCard = async (
    messageId: string,
    card: MealCardPayload
  ) => {
    const hhmm = getCurrentHHMM();
    const lowerName = card.name.toLowerCase();
    const source: MealEntry['source'] = lowerName.includes('turmix')
      ? 'rescue-shake'
      : lowerName.includes('hűtő') || lowerName.includes('kombi')
      ? 'pantry-ai'
      : 'ai-photo';

    const created = await api.addMeal({
      time: hhmm,
      name: card.name,
      calories: card.calories,
      proteinG: card.proteinG,
      carbsG: card.carbsG,
      fatG: card.fatG,
      source,
    });

    updateDashboard((prev) => ({
      ...prev,
      meals: [...prev.meals, created],
      messages: prev.messages.map((m) =>
        m.id === messageId && m.mealCard
          ? { ...m, mealCard: { ...m.mealCard, addedToDay: true } }
          : m
      ),
    }));

    showToast(`+${card.calories} kcal hozzáadva a mai naplóhoz!`);
  };

  const handleAddManualMeal = async (mealInput: Omit<MealEntry, 'id'>) => {
    const created = await api.addMeal(mealInput);
    updateDashboard((prev) => ({
      ...prev,
      meals: [...prev.meals, created],
    }));
    showToast(`${created.name} (${created.calories} kcal) rögzítve!`);
  };

  const handleUpdateMeal = async (meal: MealEntry) => {
    const saved = await api.updateMeal(meal);
    updateDashboard((prev) => ({
      ...prev,
      meals: prev.meals.map((m) => (m.id === saved.id ? saved : m)),
    }));
    showToast(`${saved.name} frissítve (${saved.calories} kcal)!`);
  };

  const handleDeleteMeal = async (mealId: string) => {
    const target = data.meals.find((m) => m.id === mealId);
    await api.deleteMeal(mealId);
    updateDashboard((prev) => ({
      ...prev,
      meals: prev.meals.filter((m) => m.id !== mealId),
    }));
    if (target) {
      showToast(`${target.name} törölve a mai naplóból.`);
    }
  };

  const handlePrefillMealLog = (draft: MealPrefillDraft) => {
    setMealPrefillDraft(draft);
    setActiveTab('bulking');
  };

  const handleClearMealPrefillDraft = useCallback(() => {
    setMealPrefillDraft(null);
  }, []);

  const handleLogWeight = async (weightKg: number) => {
    const entry = await api.logWeight(weightKg);
    updateDashboard((prev) => {
      const existingIdx = prev.weights.findIndex(
        (w) => w.isoDate === entry.isoDate
      );
      const nextWeights =
        existingIdx >= 0
          ? prev.weights.map((w, idx) => (idx === existingIdx ? entry : w))
          : [...prev.weights.slice(-13), entry];
      return {
        ...prev,
        weights: nextWeights,
      };
    });
    showToast(`Testsúly frissítve: ${entry.weightKg.toFixed(1)} kg`);
  };

  const handleSyncHealth = async () => {
    setIsSyncingHealth(true);
    try {
      const updatedHealth = await api.syncSamsungHealth(data.health);
      updateDashboard((prev) => ({
        ...prev,
        health: updatedHealth,
      }));
      showToast(
        `Samsung Health szinkronizálva (${updatedHealth.steps} lépés)`
      );
    } catch {
      showToast('Samsung Health szinkron sikertelen.');
    } finally {
      setIsSyncingHealth(false);
    }
  };

  const handleToggleHabit = async (habitId: string) => {
    const clickedMs = Date.now();
    setNowMs(clickedMs);

    let nextHabits = data.habits;
    let nextBeresTakenAt = data.beresTakenAt;

    nextHabits = data.habits.map((h) => {
      if (h.id !== habitId) return h;
      if (h.type === 'counter') {
        const nextVal = h.current >= h.target ? 0 : h.current + 1;
        return {
          ...h,
          current: nextVal,
          completed: nextVal >= h.target,
        };
      }
      const nextDone = !h.completed;
      if (habitId === 'h-beres') {
        nextBeresTakenAt = nextDone ? clickedMs : null;
      }
      return {
        ...h,
        current: nextDone ? 1 : 0,
        completed: nextDone,
      };
    });

    updateDashboard((prev) => ({
      ...prev,
      habits: nextHabits,
      beresTakenAt: nextBeresTakenAt,
    }));

    if (habitId === 'h-beres') {
      showToast(
        nextBeresTakenAt
          ? 'Béres Csepp + C rögzítve — 2 órás kávé-tilalom elindult!'
          : 'Béres Csepp kávé-tilalom törölve.'
      );
    }

    try {
      await api.updateSupplements({
        habits: nextHabits,
        beresTakenAt: nextBeresTakenAt,
      });
    } catch {
      // Offline fallback already saved locally
    }
  };

  const handleSimulateCoffeeBanExpired = async () => {
    const expiredTs = Date.now() - (COFFEE_BAN_DURATION_MS + 60 * 1000);
    setNowMs(Date.now());
    const nextHabits = data.habits.map((h) =>
      h.id === 'h-beres' ? { ...h, current: 1, completed: true } : h
    );
    updateDashboard((prev) => ({
      ...prev,
      habits: nextHabits,
      beresTakenAt: expiredTs,
    }));
    showToast('Teszt: 2 órás Béres Csepp várakozási idő lejárt — kávé iható!');
    try {
      await api.updateSupplements({
        habits: nextHabits,
        beresTakenAt: expiredTs,
      });
    } catch {
      // Ignore offline error
    }
  };

  const handleResetCoffeeBan = async () => {
    setNowMs(Date.now());
    const nextHabits = data.habits.map((h) =>
      h.id === 'h-beres' ? { ...h, current: 0, completed: false } : h
    );
    updateDashboard((prev) => ({
      ...prev,
      habits: nextHabits,
      beresTakenAt: null,
    }));
    showToast('Kávé-tilalom időzítő visszaállítva.');
    try {
      await api.updateSupplements({
        habits: nextHabits,
        beresTakenAt: null,
      });
    } catch {
      // Ignore offline error
    }
  };

  const handleAddPantryItem = async (item: Omit<PantryItem, 'id'>) => {
    try {
      const res = await api.updatePantry({ action: 'add', item });
      const created: PantryItem = res.added ?? {
        ...item,
        id: `p-${Date.now()}`,
      };
      updateDashboard((prev) => ({
        ...prev,
        pantry: [created, ...prev.pantry],
      }));
      showToast(`${created.name} felvéve a Hűtő & Készételek készletbe!`);
    } catch {
      showToast('Nem sikerült menteni a hűtő tételt.');
    }
  };

  const handleDeletePantryItem = async (id: string) => {
    const target = data.pantry.find((p) => p.id === id);
    try {
      await api.updatePantry({ action: 'delete', id });
      updateDashboard((prev) => ({
        ...prev,
        pantry: prev.pantry.filter((p) => p.id !== id),
      }));
      if (target) {
        showToast(`${target.name} törölve a készletből.`);
      }
    } catch {
      showToast('Nem sikerült törölni a hűtő tételt.');
    }
  };

  const handleComposeFromPantry = async (selectedItems: PantryItem[]) => {
    const summary = calculateCalorieSummary(
      data.meals,
      data.baseCalorieGoal,
      data.health.burnedKcal,
      {
        minGoalKcal: data.minCalorieGoal,
        maxGoalKcal: data.maxCalorieGoal,
      }
    );
    const missingProt = Math.max(
      0,
      data.macroTargets.proteinG - summary.proteinG
    );
    const itemList = selectedItems
      .map((i) => (i.quantity ? `${i.name} (${i.quantity})` : i.name))
      .join(', ');

    setActiveTab('chat');
    await handleSendChatMessage(
      `Állíts össze egy tömegnövelő ételt a meglévő otthoni készletemből (${itemList})! A 2 300–2 600 kcal célzónámhoz még hiányzik ma min. ${formatHuNumber(
        summary.missingToMinKcal
      )} kcal és ${missingProt} g fehérje.`,
      { pantryItems: selectedItems }
    );
  };

  const handleSaveScheduleForDate = async (
    dateIso: string,
    slots: ScheduledMealSlot[]
  ) => {
    updateDashboard((prev) => ({
      ...prev,
      mealSchedules: {
        ...prev.mealSchedules,
        [dateIso]: slots,
      },
    }));
    try {
      await api.saveMealSchedule({ date: dateIso, slots });
    } catch {
      // Offline state kept locally
    }
  };

  const handleCompleteTodayMealSlot = async (slotId: string) => {
    const todayIso = budapestClock.isoDate;
    const currentSlots =
      data.mealSchedules[todayIso] ?? createDefaultMealSchedule();
    const nextSlots = currentSlots.map((s) =>
      s.id === slotId
        ? { ...s, completed: true, completedAt: currentHHMM }
        : s
    );
    const target = currentSlots.find((s) => s.id === slotId);
    await handleSaveScheduleForDate(todayIso, nextSlots);
    if (target) {
      showToast(
        `${target.label} kipipálva az ütemtervben (${currentHHMM})!`
      );
    }
  };

  const handleRequestRescueShake = async () => {
    setActiveTab('chat');
    await handleSendChatMessage(
      'Generálj egy Mentőöv kalóriabomba turmixot a mai hiányzó kalóriám alapján!'
    );
  };

  const handleToggleTodo = (todoId: string) => {
    updateDashboard((prev) => ({
      ...prev,
      todos: prev.todos.map((t) =>
        t.id === todoId ? { ...t, done: !t.done } : t
      ),
    }));
  };

  const handleAddTodo = (text: string, category: TodoCategory) => {
    const hhmm = getCurrentHHMM();
    updateDashboard((prev) => ({
      ...prev,
      todos: [
        {
          id: `td-${Date.now()}`,
          text,
          category,
          done: false,
          createdAt: `Ma ${hhmm}`,
        },
        ...prev.todos,
      ],
    }));
    showToast(`Teendő hozzáadva (${category}).`);
  };

  const handleAddNote = (noteInput: Omit<KnowledgeNote, 'id' | 'updatedAt'>) => {
    const [yyyy, mm, dd] = budapestClock.isoDate.split('-');
    const formattedDate = `${yyyy}.${mm}.${dd}`;
    updateDashboard((prev) => ({
      ...prev,
      notes: [
        {
          ...noteInput,
          id: `nt-${Date.now()}`,
          updatedAt: formattedDate,
        },
        ...prev.notes,
      ],
    }));
    showToast('Új jegyzet elmentve a Tudásbázisba.');
  };

  const handleAnalyzeTicket = async (ticket: ServerTicket) => {
    setActiveTab('chat');
    await handleSendChatMessage(
      `Elemezd a(z) ${ticket.server} "${ticket.title}" (${ticket.id}, ${ticket.severity}) hibajegyet és adj javítási parancsot!`,
      { ticket }
    );
  };

  const handleToggleQuietWindow = () => {
    updateDashboard((prev) => {
      const next = !prev.quietWindowEnabled;
      showToast(
        next
          ? 'Szerveres Csendes Ablak bekapcsolva (csak Critical riasztás).'
          : 'Szerveres Csendes Ablak kikapcsolva.'
      );
      return {
        ...prev,
        quietWindowEnabled: next,
      };
    });
  };

  return (
    <div className="min-h-dvh bg-[#0d1117] text-[#e6edf3] flex flex-col">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileInputChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      <TopHeader
        selectedModel={selectedModel}
        onSelectModel={handleSelectModel}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-15 left-1/2 z-50 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md rounded-xl border border-[#58a6ff]/45 bg-[#161b22]/95 px-3.5 py-2.5 text-xs font-medium text-[#e6edf3] shadow-lg backdrop-blur-md"
        >
          {toastMessage}
        </div>
      )}

      <main className="mx-auto w-full max-w-5xl flex-1 px-3 pt-3.5 pb-24 sm:px-5">
        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="h-36 rounded-2xl border border-[#30363d] bg-[#161b22] animate-pulse" />
            <div className="h-14 rounded-2xl border border-[#30363d] bg-[#161b22] animate-pulse" />
            <div className="h-80 rounded-2xl border border-[#30363d] bg-[#161b22] animate-pulse" />
          </div>
        ) : (
          <>
            {activeTab === 'chat' && (
              <BriefingChatTab
                data={data}
                budapestIsoDate={budapestClock.isoDate}
                currentHHMM={currentHHMM}
                coffeeBanStatus={coffeeBanStatus}
                onSimulateCoffeeBanExpired={handleSimulateCoffeeBanExpired}
                onResetCoffeeBan={handleResetCoffeeBan}
                onCompleteTodayMealSlot={handleCompleteTodayMealSlot}
                isSendingChat={isSendingChat}
                onStopChatRequest={handleStopChatRequest}
                pendingImageFile={pendingImageFile}
                pendingImagePreview={pendingImagePreview}
                pendingImageMode={pendingImageMode}
                onClearPendingImage={handleClearPendingImage}
                onOpenCameraPicker={() => handleOpenCameraPicker('meal')}
                onSendChatMessage={(p) => handleSendChatMessage(p)}
                onSubmitBrainDump={handleSubmitBrainDump}
                onAddMealFromCard={handleAddMealFromCard}
                onNavigateTab={setActiveTab}
              />
            )}

            {activeTab === 'bulking' && (
              <BulkingTab
                data={data}
                budapestIsoDate={budapestClock.isoDate}
                currentHHMM={currentHHMM}
                isPastEightPm={budapestClock.isPastEightPm}
                dailySummary={dailySummary}
                isGeneratingSummary={isGeneratingSummary}
                onGenerateDailySummary={() => handleGenerateDailySummary(false)}
                coffeeBanStatus={coffeeBanStatus}
                onSimulateCoffeeBanExpired={handleSimulateCoffeeBanExpired}
                onResetCoffeeBan={handleResetCoffeeBan}
                isSyncingHealth={isSyncingHealth}
                onSyncHealth={handleSyncHealth}
                onRequestRescueShake={handleRequestRescueShake}
                onLogWeight={handleLogWeight}
                onToggleHabit={handleToggleHabit}
                onAddManualMeal={handleAddManualMeal}
                onUpdateMeal={handleUpdateMeal}
                onDeleteMeal={handleDeleteMeal}
                mealPrefillDraft={mealPrefillDraft}
                onClearMealPrefillDraft={handleClearMealPrefillDraft}
                onPrefillMealLog={handlePrefillMealLog}
                onAddPantryItem={handleAddPantryItem}
                onDeletePantryItem={handleDeletePantryItem}
                onPhotoFridge={() => handleOpenCameraPicker('fridge')}
                onComposeFromPantry={handleComposeFromPantry}
                onSaveScheduleForDate={handleSaveScheduleForDate}
              />
            )}

            {activeTab === 'calendar' && (
              <CalendarNotesTab
                data={data}
                budapestIsoDate={budapestClock.isoDate}
                currentHHMM={currentHHMM}
                dayProgressPercent={budapestClock.dayProgressPercent}
                onToggleTodo={handleToggleTodo}
                onAddTodo={handleAddTodo}
                onAddNote={handleAddNote}
              />
            )}

            {activeTab === 'servers' && (
              <ServersTab
                data={data}
                onAnalyzeTicket={handleAnalyzeTicket}
                onToggleQuietWindow={handleToggleQuietWindow}
              />
            )}
          </>
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onQuickCameraTrigger={() => handleOpenCameraPicker('meal')}
        openTicketsCount={data.tickets.length}
      />
    </div>
  );
}

export default App;
