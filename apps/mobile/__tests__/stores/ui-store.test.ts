import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockHabit } from "@orbit/shared/__tests__/factories";
import {
  getPersistedUIState,
} from "@orbit/shared/stores";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { setUIAccountScope, useUIStore } from "@/stores/ui-store";


vi.mock("expo-router", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/hooks/use-profile", () => ({
  useProfile: () => ({ profile: { hasProAccess: true } }),
}));


const asyncStorageState = vi.hoisted(() => ({
  data: new Map<string, string>(),
}));

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn((key: string) =>
      Promise.resolve(asyncStorageState.data.get(key) ?? null),
    ),
    setItem: vi.fn((key: string, value: string) => {
      asyncStorageState.data.set(key, value);
      return Promise.resolve();
    }),
    removeItem: vi.fn((key: string) => {
      asyncStorageState.data.delete(key);
      return Promise.resolve();
    }),
  },
}));

describe("mobile ui store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-06T12:00:00Z"));
    asyncStorageState.data.clear();
    useUIStore.setState({
      setupChecklistDismissed: false,
      activeFilters: {},
      activeView: "today",
      streakCelebration: null,
      activeCelebration: null,
      queuedCelebrations: [],
      allDoneCelebration: false,
      allDoneCelebratedDate: "",
      goalCompletedCelebration: null,
      isSelectMode: false,
      selectedHabitIds: new Set<string>(),
      manuallySelectedIds: new Set<string>(),
      lastCreatedHabitId: null,
      showCreateModal: false,
      aiConversationOpen: false,
      aiEntryPointIntent: undefined,
      searchQuery: "",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    asyncStorageState.data.clear();
  });

  it("keeps an opened create form through first account rehydration and clears it on account replacement", async () => {
    useUIStore.getState().setShowCreateModal(true);
    await setUIAccountScope("first-account");
    expect(useUIStore.getState().showCreateModal).toBe(true);

    await setUIAccountScope("replacement-account");
    expect(useUIStore.getState().showCreateModal).toBe(false);
    useUIStore.persist.setOptions({ name: "orbit-ui-store" });
  });

  it('persists one day completion per account through a later added habit and the next local day', async () => {
    const date = '2026-04-06';
    const habit = createMockHabit({ id: 'first', scheduledDates: [date], isLoggedInRange: true });
    const habits = new Map([[habit.id, habit]]);
    await setUIAccountScope('completion-account');
    useUIStore.getState().checkAllDoneCelebration(habits, new Map(), date);
    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done');
    useUIStore.getState().completeActiveCelebration();
    await setUIAccountScope('another-account');
    expect(useUIStore.getState().allDoneCelebratedDate).toBe('');
    await setUIAccountScope('completion-account');
    expect(useUIStore.getState().allDoneCelebratedDate).toBe(date);
    habits.set('later', { ...habit, id: 'later', isLoggedInRange: false });
    useUIStore.getState().checkAllDoneCelebration(habits, new Map(), date);
    habits.set('later', { ...habit, id: 'later' });
    useUIStore.getState().checkAllDoneCelebration(habits, new Map(), date);
    expect(useUIStore.getState().activeCelebration).toBeNull();
    const next = new Date(`${date}T12:00:00Z`);
    next.setDate(next.getDate() + 1);
    vi.setSystemTime(next);
    const nextDate = next.toISOString().slice(0, 10);
    const nextHabit = { ...habit, scheduledDates: [nextDate] };
    useUIStore.getState().checkAllDoneCelebration(new Map([[habit.id, nextHabit]]), new Map(), nextDate, 'UTC');
    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done');
    useUIStore.persist.setOptions({ name: 'orbit-ui-store' });
  });



  it.each(["all", "general"] as const)("restores the saved %s view on account re-entry", async (activeView) => {
    await setUIAccountScope("saved-view-account");
    useUIStore.getState().setActiveView(activeView);
    await setUIAccountScope(null);
    expect(useUIStore.getState().activeView).toBe("today");

    await setUIAccountScope("saved-view-account");

    expect(useUIStore.getState().activeView).toBe(activeView);
    useUIStore.persist.setOptions({ name: "orbit-ui-store" });
  });

  it("merges filters and updates search state", () => {
    const {
      setFilters,
      setSearchQuery,
      setActiveView,
    } = useUIStore.getState();

    setFilters({ dateFrom: "2026-04-06" });
    setFilters({ dateTo: "2026-04-06" });
    setSearchQuery("focus");
    setActiveView("all");

    expect(useUIStore.getState()).toMatchObject({
      activeFilters: { dateFrom: "2026-04-06", dateTo: "2026-04-06" },
      searchQuery: "focus",
      activeView: "all",
    });
  });

  it("keeps Support intent only while its conversation is open", () => {
    const { setAiConversationOpen } = useUIStore.getState();
    setAiConversationOpen(true, "support");
    expect(useUIStore.getState().aiEntryPointIntent).toBe("support");
    setAiConversationOpen(false);
    setAiConversationOpen(true);
    expect(useUIStore.getState().aiEntryPointIntent).toBeUndefined();
  });

  it("toggles selection mode and cascades descendant selection", () => {
    const { toggleSelectMode, toggleSelectionCascade } = useUIStore.getState();

    toggleSelectMode();
    toggleSelectionCascade(
      "parent",
      () => ["child-1", "child-2"],
    );

    expect(useUIStore.getState().selectedHabitIds).toEqual(
      new Set(["parent", "child-1", "child-2"]),
    );

    toggleSelectionCascade(
      "parent",
      () => ["child-1", "child-2"],
    );

    expect(useUIStore.getState().selectedHabitIds.size).toBe(0);
  });

  it("enters bulk select mode without selecting habits", () => {
    useUIStore.getState().toggleSelectMode();

    expect(useUIStore.getState().isSelectMode).toBe(true);
    expect(useUIStore.getState().selectedHabitIds.size).toBe(0);
  });

  it("enters select mode with the tapped habit and descendants selected", () => {
    const { toggleSelectMode, toggleSelectionCascade } = useUIStore.getState();

    if (!useUIStore.getState().isSelectMode) {
      toggleSelectMode();
    }

    toggleSelectionCascade(
      "habit-1",
      () => ["child-1", "child-2"],
    );

    expect(useUIStore.getState().isSelectMode).toBe(true);
    expect(useUIStore.getState().selectedHabitIds).toEqual(
      new Set(["habit-1", "child-1", "child-2"]),
    );
  });

  it.each([
    ["a logged habit due today", { isLoggedInRange: true }],
    ["a completed habit due today without a range log", { isCompleted: true, isLoggedInRange: false }],
  ])("shows all-done celebration for %s", (_name, completion) => {
    const habit = createMockHabit({ id: 'habit', scheduledDates: ['2026-04-06'], ...completion });
    useUIStore.getState().checkAllDoneCelebration(
      new Map([[habit.id, habit]]), new Map(), '2026-04-06',
    );

    expect(useUIStore.getState().allDoneCelebration).toBe(true);
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 });
  });

  it("celebrates once after the only due flexible habit is logged below its weekly target", () => {
    const habit = createMockHabit({ id: 'flexible', isFlexible: true, frequencyUnit: 'Week',
      flexibleTarget: 2, flexibleCompleted: 1, scheduledDates: ['2026-04-06'] });
    const habits = new Map([[habit.id, habit]]);
    const check = useUIStore.getState().checkAllDoneCelebration;
    check(habits, new Map(), '2026-04-06');
    expect(useUIStore.getState().allDoneCelebration).toBe(false);
    habits.set(habit.id, { ...habit, isLoggedInRange: true });
    check(habits, new Map(), '2026-04-06');
    check(habits, new Map(), '2026-04-06');
    expect(useUIStore.getState().allDoneCelebration).toBe(true);
    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done');
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 });
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0);
  });

  it("clears the last created habit id after the timeout", async () => {
    useUIStore.getState().setLastCreatedHabitId("habit-1");
    expect(useUIStore.getState().lastCreatedHabitId).toBe("habit-1");

    await vi.advanceTimersByTimeAsync(1500);

    expect(useUIStore.getState().lastCreatedHabitId).toBeNull();
  });

  it("rehydrates an existing payload without restoring retired Today controls", async () => {
    asyncStorageState.data.set(
      "orbit-ui-store",
      JSON.stringify({
        state: {
          activeFilters: { search: "focus" },
          activeView: "general",
          searchQuery: "focus",
          selectedFrequency: "Month",
          selectedTagIds: ["tag-2"],
          showCompleted: true,
        },
        version: 4,
      }),
    );

    await useUIStore.persist.rehydrate();

    expect(useUIStore.getState()).toMatchObject({
      activeFilters: {},
      activeView: "general",
      searchQuery: "",
    });
    expect(useUIStore.getState()).not.toHaveProperty("selectedFrequency");
    expect(useUIStore.getState()).not.toHaveProperty("selectedTagIds");
    expect(useUIStore.getState()).not.toHaveProperty("showCompleted");
    expect(asyncStorageState.data.get("orbit-ui-store")).not.toContain(
      "searchQuery",
    );
    expect(asyncStorageState.data.get("orbit-ui-store")).not.toContain(
      "showCompleted",
    );
  });

  it("migrates the retired goals view from the previous persistence version", async () => {
    asyncStorageState.data.set(
      "orbit-ui-store",
      JSON.stringify({
        state: {
          activeFilters: {},
          activeView: "goals",
          selectedFrequency: null,
          selectedTagIds: [],
          showCompleted: false,
        },
        version: 3,
      }),
    );

    await useUIStore.persist.rehydrate();

    expect(useUIStore.getState().activeView).toBe("today");
  });

  it("drops legacy day-selection keys when rehydrating an old snapshot", async () => {
    asyncStorageState.data.set(
      "orbit-ui-store",
      JSON.stringify({
        state: {
          activeFilters: {},
          selectedDate: "2026-04-06",
          followToday: false,
          activeView: "today",
          searchQuery: "",
          selectedFrequency: null,
          selectedTagIds: [],
          showCompleted: false,
        },
        version: 2,
      }),
    );

    await useUIStore.persist.rehydrate();

    const persisted = asyncStorageState.data.get("orbit-ui-store");
    expect(persisted).not.toContain("selectedDate");
    expect(persisted).not.toContain("followToday");
  });

  it("returns cloned persisted ui state snapshots", () => {
    useUIStore.setState({
      activeFilters: { dateFrom: "2026-04-06", includeOverdue: true },
    });

    const snapshot = getPersistedUIState(useUIStore.getState());

    useUIStore.setState({
      activeFilters: { dateFrom: "2026-04-07" },
    });

    expect(snapshot.activeFilters).toEqual({
      dateFrom: "2026-04-06",
      includeOverdue: true,
    });
  });
  it("keeps a replacement account dismissal when an earlier save rejects", async () => {
    await setUIAccountScope("saving-account");
    let rejectSave!: (error: Error) => void;
    vi.mocked(AsyncStorage.setItem).mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectSave = reject; }));
    const pending = useUIStore.getState().setSetupChecklistDismissed(true);
    const outcome = expect(pending).rejects.toThrow("Save failed");
    asyncStorageState.data.set("orbit-ui-store:replacement-checklist-account", JSON.stringify({ state: { setupChecklistDismissed: true }, version: 3 }));
    await setUIAccountScope("replacement-checklist-account");
    rejectSave(new Error("Save failed"));
    await outcome;
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true);
    await useUIStore.persist.rehydrate();
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true);
    useUIStore.persist.setOptions({ name: "orbit-ui-store" });
  });

  it("retains production checklist dismissals within their account", async () => {
    asyncStorageState.data.set("orbit-ui-store:checklist-account", JSON.stringify({ state: { setupChecklistDismissed: true }, version: 3 }));
    await setUIAccountScope("checklist-account");
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true);
    await setUIAccountScope("another-checklist-account");
    expect(useUIStore.getState().setupChecklistDismissed).toBe(false);
    await setUIAccountScope("checklist-account");
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true);
    useUIStore.persist.setOptions({ name: "orbit-ui-store" });
  });

  it("ignores a retired composer collapse choice saved at the current persisted version", async () => {
    asyncStorageState.data.set(
      "orbit-ui-store",
      JSON.stringify({
        state: { activeView: "general", habitComposerCollapsed: true, conversationComposerCollapsed: true },
        version: 9,
      }),
    );
    await useUIStore.persist.rehydrate();
    expect(useUIStore.getState().activeView).toBe("general");
    expect(useUIStore.getState()).not.toHaveProperty("habitComposerCollapsed");
    expect(useUIStore.getState()).not.toHaveProperty("conversationComposerCollapsed");
    expect(useUIStore.getState()).not.toHaveProperty("setHabitComposerCollapsed");
    expect(useUIStore.getState()).not.toHaveProperty("setConversationComposerCollapsed");
    useUIStore.getState().setActiveView("all");
    const persisted = asyncStorageState.data.get("orbit-ui-store");
    expect(persisted).toContain('"activeView":"all"');
    expect(persisted).not.toContain("ComposerCollapsed");
  });
});
