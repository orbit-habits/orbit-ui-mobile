import type { HabitsFilter, NormalizedHabit } from "../types/habit";
import type { ShellDestinationId } from "../utils/shell-destinations";
import { getAccountDay } from "../utils/dates";
import { getAllDoneOnDate } from "../utils/all-done";
import { isRecord } from "../utils/is-record";
import { parseProgressFigures, type ProgressFigureValues } from "../utils/progress-figures";
import {
  activateNextCelebration,
  clearCelebrationKind,
  createCelebrationItem,
  enqueueCelebrationItem,
  isStreakCelebrationMilestone,
  type CelebrationKind,
  type CelebrationPayloadMap,
  type CelebrationQueueItem,
  type CelebrationState,
} from "./celebration-queue";

export type {
  CelebrationKind,
  CelebrationPayloadMap,
  CelebrationQueueItem,
} from "./celebration-queue";

type UIStoreSet = {
  (
    partial:
      | Partial<UIStoreState>
      | ((state: UIStoreState) => Partial<UIStoreState>),
    replace?: false,
  ): unknown;
  (
    state: UIStoreState | ((state: UIStoreState) => UIStoreState),
    replace: true,
  ): unknown;
};

type UIStoreGet = () => UIStoreState;

export type HabitFrequencyFilter = "Day" | "Week" | "Month" | "Year" | "none";
export type ActiveView = "today" | "all" | "general";
/** How Today shows its habits on this device: the orbit, or a plain list with Orbit above it. */
export type TodayLayout = "orbit" | "list";

function isActiveView(value: unknown): value is ActiveView {
  return (
    value === "today" ||
    value === "all" ||
    value === "general"
  );
}

export interface PersistedUIState {
  allDoneCelebratedDate: string;
  dailyStreakMomentDate: string;
  setupChecklistDismissed: boolean;
  activeFilters: HabitsFilter;
  activeView: ActiveView;
  todayLayout: TodayLayout;
  calendarShowRecurring: boolean;
  progressFiguresSeen: ProgressFigureValues | null;
  returnAnsweredOn: string;
}

export function migratePersistedUIState(
  persistedState: unknown,
): PersistedUIState {
  const state = isRecord(persistedState) ? persistedState : {};
  const activeFilters = isRecord(state.activeFilters)
    ? { ...state.activeFilters }
    : {};
  delete activeFilters.search;
  return {
    allDoneCelebratedDate: typeof state.allDoneCelebratedDate === "string" ? state.allDoneCelebratedDate : "",
    dailyStreakMomentDate: typeof state.dailyStreakMomentDate === "string" ? state.dailyStreakMomentDate : "",
    setupChecklistDismissed: state.setupChecklistDismissed === true,
    activeFilters,
    calendarShowRecurring: typeof state.calendarShowRecurring === "boolean" ? state.calendarShowRecurring : true,
    activeView: isActiveView(state.activeView) ? state.activeView : "today",
    todayLayout: state.todayLayout === "list" ? "list" : "orbit",
    progressFiguresSeen: parseProgressFigures(state.progressFiguresSeen),
    returnAnsweredOn: typeof state.returnAnsweredOn === "string" ? state.returnAnsweredOn : "",
  };
}

export interface UIStoreState {
  setupChecklistDismissed: boolean;
  setSetupChecklistDismissed: (dismissed: boolean) => Promise<void>;
  lastDestination: ShellDestinationId;
  setLastDestination: (destination: ShellDestinationId) => void;
  activeFilters: HabitsFilter;
  setFilters: (filters: Partial<HabitsFilter>) => void;

  calendarShowRecurring: boolean;
  setCalendarShowRecurring: (show: boolean) => void;
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  /** The view of Today that this device keeps. A reset of Today keeps it. */
  todayLayout: TodayLayout;
  setTodayLayout: (layout: TodayLayout) => void;
  /** The Progresso root figures as the person last saw them on this device. */
  progressFiguresSeen: ProgressFigureValues | null;
  setProgressFiguresSeen: (figures: ProgressFigureValues) => void;
  /** The day when the person last answered the page of a return on this device. */
  returnAnsweredOn: string;
  setReturnAnsweredOn: (day: string) => void;
  todayResetVersion: number;
  resetToday: () => void;

  activeCelebration: CelebrationQueueItem | null;
  queuedCelebrations: CelebrationQueueItem[];
  enqueueCelebration: <TKind extends CelebrationKind>(
    kind: TKind,
    payload: CelebrationPayloadMap[TKind],
  ) => void;
  completeActiveCelebration: (id?: string) => void;
  hasCelebrationInFlight: () => boolean;

  dailyStreakMomentDate: string;
  showStreakMoment: (
    streak: number,
    previousStreak: number | null | undefined,
    log: { date?: string; timeZone?: string | null; intent: "log" | "unlog"; countsTowardStreak: boolean },
  ) => void;
  streakCelebration: { streak: number } | null;
  allDoneCelebration: boolean;
  allDoneCelebratedDate: string;
  goalCompletedCelebration: { name: string; count: number; unit: string } | null;
  setStreakCelebration: (data: { streak: number } | null) => void;
  setAllDoneCelebration: (value: boolean, count?: number) => void;
  setGoalCompletedCelebration: (
    data: { name: string; count: number; unit: string } | null,
  ) => void;
  checkAllDoneCelebration: (
    habitsById: Map<string, NormalizedHabit>,
    childrenByParent: Map<string, string[]>,
    date: string,
    timeZone?: string | null,
    confirmedSkippedIds?: ReadonlySet<string>,
  ) => void;
  reconcileAllDoneCelebration: (
    habitsById: Map<string, NormalizedHabit>,
    childrenByParent: Map<string, string[]>,
    date: string,
    timeZone?: string | null,
  ) => void;

  /** How many open moments ask the tab bar to leave. The bar shows again at zero. */
  barHolds: number;
  holdBarOff: () => void;
  releaseBar: () => void;
  isSelectMode: boolean;
  selectedHabitIds: Set<string>;
  manuallySelectedIds: Set<string>;
  lastCreatedHabitId: string | null;
  toggleSelectMode: () => void;
  toggleHabitSelection: (id: string) => void;
  toggleSelectionCascade: (
    habitId: string,
    getDescendantIds: (id: string) => string[],
  ) => void;
  selectAllHabits: (allIds: string[]) => void;
  deselectAllHabits: () => void;
  clearSelection: () => void;
  setLastCreatedHabitId: (id: string | null) => void;

  showCreateModal: boolean;
  setShowCreateModal: (show: boolean) => void;
  /** While an opener is registered, a create request calls it inside the press and `showCreateModal` stays false, so no subscriber renders. A request made before that stays raised until the opener registers. Returns the unregister. */
  registerHabitCreateOpener: (open: () => void) => () => void;
  openOverlayIds: string[];
  registerOpenOverlay: (id: string) => void;
  unregisterOpenOverlay: (id: string) => void;
  tryReservePromptOverlay: (id: string) => boolean;

  /** Transient shell state. These values are deliberately excluded from persistence. */
  calendarHasError: boolean;
  setCalendarHasError: (hasError: boolean) => void;
  aiConversationOpen: boolean;
  aiEntryPointIntent: 'support' | undefined;
  setAiConversationOpen: (open: boolean, entryPointIntent?: 'support') => void;
  /** The press that opened the conversation also asked the question. The answer keeps the whole screen, so no keyboard opens over it. */
  aiConversationOpenedToRead: boolean;
  openAiConversationToRead: () => void;

  searchQuery: string;
  setSearchQuery: (query: string) => void;

  /** A bulk action of the selection tray. While it runs, the rows change with no motion of their own, and the list plays one settle for each generation. */
  bulkMotionGeneration: number;
  bulkMotionActive: boolean;
  beginBulkMotion: () => void;
  endBulkMotion: () => void;
}

export function hasOpenPromptBlockingOverlay(state: UIStoreState): boolean {
  return state.showCreateModal || state.aiConversationOpen || state.openOverlayIds.length > 0;
}

export function getPersistedUIState(state: UIStoreState): PersistedUIState {
  const activeFilters = { ...state.activeFilters };
  delete activeFilters.search;
  return {
    allDoneCelebratedDate: state.allDoneCelebratedDate,
    dailyStreakMomentDate: state.dailyStreakMomentDate,
    activeFilters,
    activeView: state.activeView,
    todayLayout: state.todayLayout,
    calendarShowRecurring: state.calendarShowRecurring,
    setupChecklistDismissed: state.setupChecklistDismissed,
    progressFiguresSeen: state.progressFiguresSeen,
    returnAnsweredOn: state.returnAnsweredOn,
  };
}

export function createUIStoreState(
  set: UIStoreSet,
  get: UIStoreGet,
  getAccountGeneration: () => number = () => 0,
): UIStoreState {
  let createdHabitTimer: ReturnType<typeof setTimeout> | undefined;
  let celebrationSequence = 0;
  let habitCreateOpener: (() => void) | undefined;

  function nextCelebrationSequence(): number {
    const sequence = celebrationSequence;
    celebrationSequence += 1;
    return sequence;
  }

  function createCelebrationSetter<TKind extends "streak" | "goal-completed">(
    kind: TKind,
    clearedLegacyState: Partial<CelebrationState>,
  ): (payload: CelebrationPayloadMap[TKind] | null) => void {
    return (payload) =>
      set((state) => {
        if (payload) {
          if (
            kind === "streak" &&
            !isStreakCelebrationMilestone(
              (payload as CelebrationPayloadMap["streak"]).streak,
            )
          ) {
            return {};
          }
          return enqueueCelebrationItem(
            state,
            createCelebrationItem(kind, payload, nextCelebrationSequence()),
          );
        }

        return clearCelebrationKind(state, kind, clearedLegacyState);
      });
  }

  return {
    setupChecklistDismissed: false,
    setSetupChecklistDismissed: async (setupChecklistDismissed) => {
      const previous = get().setupChecklistDismissed;
      const accountGeneration = getAccountGeneration();
      try {
        await set({ setupChecklistDismissed });
      } catch (error) {
        if (getAccountGeneration() !== accountGeneration) throw error;
        try {
          await set({ setupChecklistDismissed: previous });
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError]);
        }
        throw error;
      }
    },
    lastDestination: "hoje",
    setLastDestination: (lastDestination) => set({ lastDestination }),
    activeFilters: {},
    setFilters: (filters) =>
      set((state) => ({
        activeFilters: { ...state.activeFilters, ...filters },
      })),

    calendarShowRecurring: true,
    setCalendarShowRecurring: (calendarShowRecurring) => set({ calendarShowRecurring }),
    activeView: "today",
    setActiveView: (view) => set({ activeView: view }),
    todayLayout: "orbit",
    setTodayLayout: (todayLayout) => set({ todayLayout }),
    progressFiguresSeen: null,
    setProgressFiguresSeen: (progressFiguresSeen) => set({ progressFiguresSeen }),
    returnAnsweredOn: "",
    setReturnAnsweredOn: (returnAnsweredOn) => set({ returnAnsweredOn }),
    todayResetVersion: 0,
    resetToday: () => set((state) => ({
      todayResetVersion: state.todayResetVersion + 1,
      activeView: "today",
      activeFilters: Object.keys(state.activeFilters).length === 0 ? state.activeFilters : {},
      isSelectMode: false,
      selectedHabitIds: state.selectedHabitIds.size === 0 ? state.selectedHabitIds : new Set<string>(),
      manuallySelectedIds: state.manuallySelectedIds.size === 0 ? state.manuallySelectedIds : new Set<string>(),
      showCreateModal: false,
      aiConversationOpen: false,
    })),

    dailyStreakMomentDate: "",
    showStreakMoment: (streak, previousStreak, log) => {
      const today = getAccountDay(new Date(), log.timeZone);
      if (log.intent !== "log" || !log.countsTowardStreak || (log.date && log.date !== today)) return;
      if (previousStreak === undefined || previousStreak === null || streak !== previousStreak + 1) return;
      set((state) => {
        if (state.dailyStreakMomentDate === today) return {};
        const kind = isStreakCelebrationMilestone(streak) ? "streak" : "daily-streak";
        const moment = enqueueCelebrationItem(
          state,
          createCelebrationItem(kind, { streak }, nextCelebrationSequence()),
        );
        return { ...moment, dailyStreakMomentDate: today };
      });
    },
    activeCelebration: null,
    queuedCelebrations: [],
    streakCelebration: null,
    allDoneCelebration: false,
    allDoneCelebratedDate: "",
    goalCompletedCelebration: null,

    enqueueCelebration: (kind, payload) => {
      if (
        kind === "streak" &&
        !isStreakCelebrationMilestone(
          (payload as CelebrationPayloadMap["streak"]).streak,
        )
      ) {
        return;
      }
      set((state) =>
        enqueueCelebrationItem(
          state,
          createCelebrationItem(kind, payload, nextCelebrationSequence()),
        ),
      );
    },

    completeActiveCelebration: (id) =>
      set((state) => {
        if (!state.activeCelebration) return {};
        if (id && state.activeCelebration.id !== id) return {};
        return activateNextCelebration(state.queuedCelebrations);
      }),

    hasCelebrationInFlight: () => {
      const state = get();
      return (
        state.activeCelebration !== null || state.queuedCelebrations.length > 0
      );
    },

    setStreakCelebration: createCelebrationSetter("streak", {
      streakCelebration: null,
    }),

    setAllDoneCelebration: (value, count = 1) =>
      set((state) => {
        if (value) {
          return enqueueCelebrationItem(
            state,
            createCelebrationItem("all-done", { count }, nextCelebrationSequence()),
          );
        }

        return clearCelebrationKind(state, "all-done", {
          allDoneCelebration: false,
        });
      }),

    setGoalCompletedCelebration: createCelebrationSetter("goal-completed", {
      goalCompletedCelebration: null,
    }),

    checkAllDoneCelebration: (habitsById, childrenByParent, date, timeZone, confirmedSkippedIds) => {
      const { allDoneCelebratedDate } = get();
      const today = getAccountDay(new Date(), timeZone);

      if (date !== today) return;
      if (allDoneCelebratedDate === today) return;
      const { allDone, count } = getAllDoneOnDate(habitsById, childrenByParent, today, confirmedSkippedIds);
      if (allDone) {
        set((state) => {
          const withoutDaily = clearCelebrationKind(state, "daily-streak", {});
          const next = { ...state, ...withoutDaily };
          return {
            ...withoutDaily,
            ...enqueueCelebrationItem(next, createCelebrationItem("all-done", { count }, nextCelebrationSequence())),
            allDoneCelebratedDate: today,
          };
        });
      }
    },

    reconcileAllDoneCelebration: (habitsById, childrenByParent, date, timeZone) => {
      const today = getAccountDay(new Date(), timeZone);
      if (date !== today) return;
      if (getAllDoneOnDate(habitsById, childrenByParent, today).allDone) return;
      set((state) => {
        const shown =
          state.activeCelebration?.kind === "all-done" ||
          state.queuedCelebrations.some((item) => item.kind === "all-done");
        if (!shown && state.allDoneCelebratedDate !== today) return {};
        return {
          ...clearCelebrationKind(state, "all-done", { allDoneCelebration: false }),
          allDoneCelebratedDate: "",
        };
      });
    },

    barHolds: 0,
    holdBarOff: () => set((state) => ({ barHolds: state.barHolds + 1 })),
    releaseBar: () => set((state) => ({ barHolds: Math.max(0, state.barHolds - 1) })),
    isSelectMode: false,
    selectedHabitIds: new Set<string>(),
    manuallySelectedIds: new Set<string>(),
    lastCreatedHabitId: null,

    toggleSelectMode: () =>
      set((state) => ({
        isSelectMode: !state.isSelectMode,
        selectedHabitIds: state.isSelectMode
          ? new Set<string>()
          : state.selectedHabitIds,
        manuallySelectedIds: state.isSelectMode
          ? new Set<string>()
          : state.manuallySelectedIds,
      })),

    toggleHabitSelection: (id) =>
      set((state) => {
        const next = new Set(state.selectedHabitIds);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return { selectedHabitIds: next };
      }),

    toggleSelectionCascade: (habitId, getDescendantIds) =>
      set((state) => {
        const selected = new Set(state.selectedHabitIds);
        const manual = new Set(state.manuallySelectedIds);
        const descendants = getDescendantIds(habitId);

        if (selected.has(habitId)) {
          selected.delete(habitId);
          manual.delete(habitId);
          for (const id of descendants) {
            if (!manual.has(id)) selected.delete(id);
          }
        } else {
          selected.add(habitId);
          manual.add(habitId);
          for (const id of descendants) selected.add(id);
        }

        return { selectedHabitIds: selected, manuallySelectedIds: manual };
      }),

    selectAllHabits: (allIds) =>
      set({
        selectedHabitIds: new Set(allIds),
        manuallySelectedIds: new Set(allIds),
      }),

    deselectAllHabits: () =>
      set((state) => state.selectedHabitIds.size === 0 && state.manuallySelectedIds.size === 0 ? state : {
        selectedHabitIds: new Set<string>(),
        manuallySelectedIds: new Set<string>(),
      }),

    clearSelection: () =>
      set({
        isSelectMode: false,
        selectedHabitIds: new Set<string>(),
        manuallySelectedIds: new Set<string>(),
      }),

    setLastCreatedHabitId: (id) => {
      if (createdHabitTimer) clearTimeout(createdHabitTimer);
      set({ lastCreatedHabitId: id });
      if (id) {
        createdHabitTimer = setTimeout(
          () => set({ lastCreatedHabitId: null }),
          1500,
        );
      }
    },

    showCreateModal: false,
    setShowCreateModal: (show) => {
      if (show && habitCreateOpener) habitCreateOpener();
      else set({ showCreateModal: show });
    },
    registerHabitCreateOpener: (open) => {
      habitCreateOpener = open;
      if (get().showCreateModal) {
        set({ showCreateModal: false });
        open();
      }
      return () => {
        if (habitCreateOpener === open) habitCreateOpener = undefined;
      };
    },
    openOverlayIds: [],
    registerOpenOverlay: (id) => set((state) => ({
      openOverlayIds: state.openOverlayIds.includes(id)
        ? state.openOverlayIds
        : [...state.openOverlayIds, id],
    })),
    unregisterOpenOverlay: (id) => set((state) => ({
      openOverlayIds: state.openOverlayIds.filter((openId) => openId !== id),
    })),
    tryReservePromptOverlay: (id) => {
      if (hasOpenPromptBlockingOverlay(get())) return false;
      get().registerOpenOverlay(id);
      return true;
    },
    calendarHasError: false,
    setCalendarHasError: (calendarHasError) => set({ calendarHasError }),
    aiConversationOpen: false,
    aiEntryPointIntent: undefined,
    setAiConversationOpen: (open, entryPointIntent) => set({
      aiConversationOpen: open,
      aiEntryPointIntent: open ? entryPointIntent : undefined,
      aiConversationOpenedToRead: false,
    }),
    aiConversationOpenedToRead: false,
    openAiConversationToRead: () => set({ aiConversationOpen: true, aiEntryPointIntent: undefined, aiConversationOpenedToRead: true }),

    searchQuery: "",
    setSearchQuery: (query) => set({ searchQuery: query }),

    bulkMotionGeneration: 0,
    bulkMotionActive: false,
    beginBulkMotion: () => set((state) => ({ bulkMotionGeneration: state.bulkMotionGeneration + 1, bulkMotionActive: true })),
    endBulkMotion: () => set({ bulkMotionActive: false }),
  };
}
