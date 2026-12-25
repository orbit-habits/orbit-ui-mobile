import { testI18n } from '@/__tests__/support/i18n'
import { PersonalText } from '@/components/ui/personal-text'
import React from "react";
import * as ReactNative from 'react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockProfile } from "@orbit/shared/__tests__/factories";
import { ApiClientError } from "@orbit/shared";
import { type CalendarSyncEvent } from "@orbit/shared/utils";
import en from "@orbit/shared/i18n/en.json";
import ptBR from "@orbit/shared/i18n/pt-BR.json";
import { calendarKeys } from '@orbit/shared/query';
import { advanceAccountGeneration } from '@/lib/session-epoch';
import { expectMotionPress } from '@/__tests__/support/press-feedback';

import { CalendarImportContent } from "@/components/calendar-sync/calendar-import-content";
import AuthCallbackScreen from '@/app/auth-callback';
import { clearPendingGoogleAuthSession } from '@/lib/google-auth-callback';
function CalendarSyncScreen({ start = 'pick' }: Readonly<{ start?: 'list' | 'pick' }>) {
  return <CalendarImportContent start={start} reviewMode={'mode' in mocks.searchParams && mocks.searchParams.mode === "review"} initialEventId={mocks.initialEventId} onClose={(afterClose) => afterClose?.()} onGoToHabits={mocks.goToHabits} />;
}

vi.unmock('@/components/ui/sheet')

vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class TrueSheet extends React.Component<{ children?: React.ReactNode; header?: React.ReactNode; footer?: React.ReactNode }> {
    present = vi.fn(async () => {});
    dismiss = vi.fn(async () => {});
    render() { return <>{this.props.header}{this.props.children}{this.props.footer}</>; }
  },
}));

const TestRenderer = require("react-test-renderer");

const textOf = (node: { props: Record<string, unknown> }) => [node.props.children].flat().join('');
const textNodes = (root: { findAll: (predicate: (node: any) => boolean) => any[] }, value: string) => root.findAll((node) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' && textOf(node) === value);
const headings = (root: { findAll: (predicate: (node: any) => boolean) => any[] }, value: string) => root.findAll((node) => node.type === 'View' && node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === value);
const byLabel = (root: { findAll: (predicate: (node: any) => boolean) => any[] }, label: string) => root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === label);
const pillWith = (root: { findAll: (predicate: (node: any) => boolean) => any[] }, text: string) => root.findAll((node) => typeof node.props.onClick === 'function' && typeof node.props.children === 'string' && node.props.children.includes(text) && node.parent?.props.onClick !== node.props.onClick);
async function mount(element: React.ReactElement): Promise<CalendarSyncTree> {
  let tree!: CalendarSyncTree;
  await TestRenderer.act(async () => { tree = TestRenderer.create(element); await Promise.resolve(); await Promise.resolve(); });
  return tree;
}


type TestNode = {
  props: Record<string, unknown>;
  type?: unknown;
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[];
};

type CalendarSyncTree = {
  root: TestNode & {
    find: (predicate: (node: TestNode) => boolean) => TestNode;
  };
  update: (element: React.ReactElement) => void;
};

const colorProxy: any = new Proxy(
  {},
  {
    get: (_target, prop) => (prop === "white" ? "#ffffff" : "#111111"),
  },
);

const mocks = vi.hoisted(() => {
  const events: CalendarSyncEvent[] = [];
  const initialEventsQueryData = (): { status: "connected"; events: CalendarSyncEvent[] } | { status: "not-connected" } =>
    ({ status: "connected", events });
  const queryClient = {
    invalidateQueries: vi.fn(async () => {}),
  };

  return {
    neverSynced: false,
    apiClient: vi.fn(),
    login: vi.fn(),
    openBrowser: vi.fn(),
    queryClient,
    eventsQuery: {
      data: initialEventsQueryData(),
      isLoading: false,
      isError: false,
      error: null as Error | null,
      refetch: vi.fn(),
    },
    goToHabits: vi.fn(),
    router: {
      push: vi.fn(),
      replace: vi.fn(),
    },
    profile: null as ReturnType<typeof createMockProfile> | null,
    searchParams: {},
    initialEventId: null as string | null,
    suggestions: [] as unknown[],
    isOnline: true,
    hasGoogleConnection: true,
    bulkMutateAsync: vi.fn(),
    dismissMutateAsync: vi.fn(),
    setAutoSyncMutate: vi.fn(),
    runSyncNowMutate: vi.fn(),
    isSetPending: false,
    isRunPending: false,
    showError: vi.fn(),
    startGoogleAuth: vi.fn(),
    autoSyncStatus: "Idle",
    autoSyncError: false,
    refetchAutoSyncState: vi.fn(),
    language: 'en',
    reducedMotion: false,
    realPressTokens: false,
  };
});

vi.mock('@/lib/motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/motion')>(),
  getPrefersReducedMotion: () => Promise.resolve(mocks.reducedMotion),
  usePrefersReducedMotion: () => mocks.reducedMotion,
  toAnimatedEasing: () => (value: number) => value,
}));

vi.mock("expo-router", async () => {
  const React = await import("react");

  return {
    useRouter: () => mocks.router,
    useLocalSearchParams: () => mocks.searchParams,
    useFocusEffect: (callback: () => void | (() => void)) => {
      React.useEffect(() => callback(), [callback]);
    },
  };
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: mocks.language },
    t: (key: string, params?: Record<string, unknown>) =>
      key === 'calendar.calendars.title' ? (mocks.language === 'pt-BR' ? ptBR : en).calendar.calendars.title : key === 'calendar.eventsFound' ? testI18n.getFixedT(mocks.language)(key, params) : params ? `${key}(${JSON.stringify(params)})` : key,
  }),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => mocks.queryClient,
}));

vi.mock("@/hooks/use-profile", () => ({
  useProfile: () => ({
    profile: mocks.profile,
    isLoading: false,
  }),
}));


vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({
    mutateAsync: mocks.bulkMutateAsync,
  }) }
});

vi.mock("@/hooks/use-calendar-auto-sync", () => ({
  useCalendarAutoSyncState: () => ({
    data: {
      enabled: false,
      status: mocks.autoSyncStatus,
      lastSyncedAt: mocks.neverSynced ? null : '2026-09-12T09:12:00Z',
      hasGoogleConnection: mocks.hasGoogleConnection,
    },
    isLoading: false,
    isError: mocks.autoSyncError,
    refetch: mocks.refetchAutoSyncState,
  }),
  useCalendarSyncSuggestions: () => ({
    data: mocks.suggestions,
    isLoading: false,
    isError: false,
    error: null,
  }),
  useSetCalendarAutoSync: () => ({
    mutateAsync: mocks.setAutoSyncMutate,
    isPending: mocks.isSetPending,
  }),
  useRunCalendarSyncNow: () => ({
    mutateAsync: mocks.runSyncNowMutate,
    isPending: mocks.isRunPending,
  }),
  useDismissCalendarSuggestion: () => ({
    mutateAsync: mocks.dismissMutateAsync,
    isPending: false,
  }),
}));

vi.mock("@/hooks/use-calendar-events", () => ({
  useCalendarEvents: () => ({ ...mocks.eventsQuery }),
}));

vi.mock("@/hooks/use-calendars", () => ({
  useCalendars: () => ({ data: [], isLoading: false, isError: false }),
  useSetSelectedCalendars: () => ({ mutate: vi.fn() }),
}));

vi.mock("@react-native-async-storage/async-storage", () => {
  const entries = new Map<string, string>();
  return {
    default: {
      getItem: (key: string) => Promise.resolve(entries.get(key) ?? null),
      setItem: (key: string, value: string) => { entries.set(key, value); return Promise.resolve(); },
      removeItem: (key: string) => { entries.delete(key); return Promise.resolve(); },
    },
  };
});

vi.mock("@/lib/api-client", () => ({
  apiClient: mocks.apiClient,
}));

vi.mock("@/lib/google-auth", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/google-auth")>(),
  startMobileGoogleAuth: mocks.startGoogleAuth,
}));

vi.mock("@/stores/auth-store", () => ({
  getSessionGeneration: () => ({ epoch: 0, credentialVersion: 0 }),
  useAuthStore: (selector: (state: { login: typeof mocks.login }) => unknown) => selector({ login: mocks.login }),
}));
vi.mock("@/components/auth/login-content", () => ({ LoginContent: () => null }));
vi.mock("expo-linking", () => ({ useLinkingURL: () => null }));
vi.mock("expo-crypto", () => ({
  getRandomBytesAsync: () => Promise.resolve(new Uint8Array(32).fill(1)),
  digestStringAsync: () => Promise.resolve("challenge="),
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { BASE64: "base64" },
}));

vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: mocks.openBrowser,
  WebBrowserResultType: { CANCEL: "cancel", DISMISS: "dismiss" },
}));

const tokensV2Proxy: any = new Proxy(
  {},
  {
    get: (_target, prop) => prop === "fgOnPrimary" ? "#ffffff" : prop === 'primary' ? '#ff00ff' : "#111111",
  },
);

vi.mock("@/lib/use-app-theme", () => ({
  useAppTheme: () => ({
    colors: colorProxy,
    currentScheme: "purple",
    currentTheme: "dark",
  }),
}));

vi.mock("@/lib/theme", async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/theme')>();
  return {
    ...actual,
    createColors: () => colorProxy,
    createTokensV2: (...args: Parameters<typeof actual.createTokensV2>) => mocks.realPressTokens ? actual.createTokensV2(...args) : tokensV2Proxy,
  };
});

vi.mock("@/hooks/use-offline", () => ({
  useOffline: () => ({
    isOnline: mocks.isOnline,
  }),
}));

vi.mock("@/hooks/use-app-toast", () => ({
  useAppToast: () => ({
    showError: mocks.showError,
  }),
}));

vi.mock("@/components/ui/offline-unavailable-state", () => ({
  OfflineUnavailableState: () => null,
}));




vi.mock("@/components/ui/list-row", () => ({
  ListRow: ({ title, toggle, readOnly, chevron, textMode, onClick }: React.ComponentProps<typeof import("@/components/ui/list-row")["ListRow"]>) =>
    React.createElement("ListRow", { title, readOnly, chevron, textMode, accessibilityRole: toggle ? "switch" : undefined, onPress: toggle ? () => toggle.onChange(!toggle.checked) : onClick }, title),
}));

vi.mock("@/components/ui/switch", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/ui/switch")>(),
  Switch: ({ onChange, label, checked }: { onChange: (value: boolean) => void; label: string; checked: boolean }) =>
    React.createElement("Switch", { onPress: () => onChange(!checked), accessibilityLabel: label }),
}));

vi.mock("@/components/ui/select-check", () => ({
  RadioGlyph: () => null,
}));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    Switch: (props: Record<string, unknown>) =>
      React.createElement("Switch", props),
  };
});

describe("CalendarSyncScreen", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  beforeEach(() => {
    ReactNative.Platform.OS = 'android';
    mocks.reducedMotion = false;
    mocks.realPressTokens = false;
    vi.clearAllMocks();
    mocks.profile = createMockProfile({ hasProAccess: true });
    mocks.language = 'en';
    mocks.apiClient.mockResolvedValue([]);
    mocks.eventsQuery.data = { status: "connected", events: [] };
    mocks.eventsQuery.isLoading = false;
    mocks.eventsQuery.isError = false;
    mocks.eventsQuery.error = null;
    mocks.searchParams = {};
    mocks.initialEventId = null;
    mocks.suggestions = [];
    mocks.isOnline = true;
    mocks.hasGoogleConnection = true;
    mocks.bulkMutateAsync.mockReset();
    mocks.dismissMutateAsync.mockReset();
    mocks.setAutoSyncMutate.mockReset();
    mocks.runSyncNowMutate.mockReset();
    mocks.startGoogleAuth.mockReset();
    mocks.autoSyncStatus = "Idle";
    mocks.neverSynced = false;
    mocks.autoSyncError = false;
    mocks.isSetPending = false;
    mocks.isRunPending = false;
  });


  it.each([['pt-BR'], ['en']])('names the calendars page once in its title in %s', async (language) => {
    mocks.language = language;
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(2) };
    const tree = await mount(<CalendarSyncScreen start="list" />);
    expect(headings(tree.root, 'calendar.listTitle')).toHaveLength(1);
  });

  it.each([['pt-BR', 2], ['pt-BR', 100], ['en', 2], ['en', 100]])('names the %s events in the title of the pick page and keeps select all in the top line: %s', async (language, count) => {
    mocks.language = language;
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(count) };
    const tree = await mount(<CalendarSyncScreen />);
    expect(headings(tree.root, `calendar.pickTitle({"count":${count}})`)).toHaveLength(1);
    expect(pillWith(tree.root, 'calendar.deselectAll')).toHaveLength(1);
  });

  it.each([false, true])('omits select all when every event has an import issue, review: %s', async (review) => {
    const events = buildEvents(2).map((event) => ({ ...event, isRecurring: true, recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20260701T043000Z', startDate: '2026-01-01', startTime: '00:30', startUtc: '2026-01-01T05:30:00Z', recurrenceTimeZone: null }));
    mocks.eventsQuery.data = { status: 'connected', events };
    if (review) {
      mocks.searchParams = { mode: 'review' };
      mocks.suggestions = events.map((event) => ({ id: `suggestion-${event.id}`, event }));
    }
    const tree = await mount(<CalendarSyncScreen />);
    expect(pillWith(tree.root, 'calendar.selectAll')).toHaveLength(0);
    expect(pillWith(tree.root, 'calendar.deselectAll')).toHaveLength(0);
    expect(textNodes(tree.root, 'calendar.importIssue.utcUntilOffsetShift')).toHaveLength(2);
  });

  it.each([['pt-BR', 'sex., 16 de out.'], ['en', 'Fri, Oct 16']])('localizes calendar dates in %s west of UTC', async (language, expected) => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(new Date(2026, 9, 16).getTimezoneOffset()).toBeGreaterThan(0);
    mocks.language = language;
    mocks.eventsQuery.data = { status: 'connected', events: [{ ...buildEvents(1)[0]!, startDate: '2026-10-16' }] };
    const tree = await mount(<CalendarSyncScreen />);
    expect(textNodes(tree.root, `${expected}, Work`)).toHaveLength(1);
    expect(tree.root.findAll((node) => node.type === 'Text' && textOf(node).includes('2026-10-16'))).toHaveLength(0);
    vi.unstubAllEnvs();
  });

  it('preselects only the event opened from the day card', async () => {
    mocks.initialEventId = 'ev-1';
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(3) };
    mocks.bulkMutateAsync.mockResolvedValue({ results: [] });
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />); await Promise.resolve(); });
    const action = tree.root.find((node) => node.props.children === 'calendar.importButton({"count":1})' && typeof node.props.onClick === 'function');
    await TestRenderer.act(async () => { (action.props.onClick as () => void)(); await Promise.resolve(); });
    expect(mocks.bulkMutateAsync.mock.calls[0]![0].habits).toHaveLength(1);
    expect(mocks.bulkMutateAsync.mock.calls[0]![0].habits[0].title).toBe('Event 1');
  });

  it('opens an event beyond the first page in place', async () => {
    mocks.initialEventId = 'ev-25';
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(45) };
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />); await Promise.resolve(); });
    expect(tree.root.findAll((node) => node.type === PersonalText && node.props.children === 'Event 25' && node.props.expanded === true)).toHaveLength(1);
    expect(tree.root.find((node) => node.props.children === 'calendar.importButton({"count":1})' && typeof node.props.onClick === 'function').props.disabled).toBe(false);
  });

  it('discloses an imported event title without selecting other events', async () => {
    const title = 'Already imported event ' + 'long title '.repeat(30);
    mocks.initialEventId = 'ev-0';
    mocks.eventsQuery.data = { status: 'connected', events: [{ ...buildEvents(2)[0]!, title, isImported: true }, buildEvents(2)[1]!] };
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />); await Promise.resolve(); });
    const fullTitle = tree.root.find((node) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.children === title);
    expect(fullTitle.props.numberOfLines).toBe(1);
    expect(tree.root.findAll((node) => node.type === PersonalText && node.props.children === title && node.props.expanded === true)).toHaveLength(1);
    expect(tree.root.find((node) => node.props.children === 'calendar.importButton({"count":0})' && typeof node.props.onClick === 'function').props.disabled).toBe(true);
    expect(mocks.bulkMutateAsync).not.toHaveBeenCalled();
  });

  it('keeps one title in place and hides the provider description', async () => {
    const event = { ...buildEvents(1)[0]!, description: 'Event Name / Interview Calendar / Location: Google Meet' };
    mocks.eventsQuery.data = { status: 'connected', events: [event] };
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />); await Promise.resolve(); });
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.children === event.description)).toHaveLength(0);
    const disclosure = tree.root.find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'contextMenu.viewDetails');
    TestRenderer.act(() => { (disclosure.props.onPress as () => void)(); });
    expect(tree.root.findAll((node) => node.type === PersonalText && node.props.children === event.title)).toHaveLength(1);
  });

  it.each([false, true])('presses every icon action through MotionPressable on the shared press timing, as the web icon buttons do (reduced motion %s)', async (reducedMotion) => {
    mocks.reducedMotion = reducedMotion;
    mocks.searchParams = { mode: 'review' };
    mocks.suggestions = buildEvents(2).map((event) => ({ id: `suggestion-${event.id}`, event }));
    const pick = await mount(<CalendarSyncScreen />);
    const controls: [ReturnType<typeof byLabel>[number], number][] = [
      [byLabel(pick.root, 'contextMenu.viewDetails')[0]!, 0.95],
      [byLabel(pick.root, 'calendar.autoSync.dismissSuggestion')[0]!, 0.95],
    ];
    for (const [control, scale] of controls) expectMotionPress(control, reducedMotion, scale);
  });

  it('shows the Pro gate before attempting any mutation when the account has no Pro', async () => {
    mocks.profile = createMockProfile({ hasProAccess: false });
    const tree = await mount(<CalendarSyncScreen start="list" />);
    expect(headings(tree.root, 'calendar.proTitle')).toHaveLength(1);
    expect(byLabel(tree.root, 'calendar.autoSync.syncNow')).toHaveLength(0);
    expect(mocks.runSyncNowMutate).not.toHaveBeenCalled();
    expect(mocks.setAutoSyncMutate).not.toHaveBeenCalled();
  });

  it('shows a Pro gate if access expires during sync', async () => {
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(1) };
    mocks.runSyncNowMutate.mockRejectedValueOnce(new ApiClientError(403, 'Calendar integration is a Pro feature.', { code: 'PAY_GATE' }));
    const tree = await mount(<CalendarSyncScreen start="list" />);
    await TestRenderer.act(async () => { (byLabel(tree.root, 'calendar.autoSync.syncNow')[0]!.props.onPress as () => void)(); await Promise.resolve(); });
    expect(textNodes(tree.root, 'calendar.autoSync.proRequired')).toHaveLength(1);
    expect(tree.root.findAll((node) => node.type === 'ListRow' && node.props.accessibilityRole === 'switch')).toHaveLength(0);
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert' && node.props.children !== '')).toHaveLength(0);
  });

  it('keeps a never-synced conflict retryable and prevents another sync while pending', async () => {
    mocks.neverSynced = true;
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(1) };
    let rejectSync!: (failure: Error) => void;
    mocks.runSyncNowMutate.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSync = reject; }));
    const tree = await mount(<CalendarSyncScreen start="list" />);
    expect(textNodes(tree.root, 'calendar.autoSync.lastSyncedNever')).toHaveLength(1);
    const press = () => (byLabel(tree.root, 'calendar.autoSync.syncNow')[0]!.props.onPress as () => void)();
    await TestRenderer.act(async () => { press(); await Promise.resolve(); });
    expect(textNodes(tree.root, 'calendar.autoSync.syncing')).toHaveLength(1);
    await TestRenderer.act(async () => { press(); await Promise.resolve(); });
    expect(mocks.runSyncNowMutate).toHaveBeenCalledTimes(1);
    await TestRenderer.act(async () => { rejectSync(new ApiClientError(409, 'Concurrent update', { code: 'CONCURRENT_UPDATE_CONFLICT' })); await Promise.resolve(); });
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert' && node.props.children === 'toast.errors.conflict')).toHaveLength(1);
    await TestRenderer.act(async () => { press(); await Promise.resolve(); });
    expect(mocks.runSyncNowMutate).toHaveBeenCalledTimes(2);
  });

  it('shows that a sync runs from the empty import, starts no second one, and says that there are no events', async () => {
    mocks.isRunPending = true;
    mocks.eventsQuery.data = { status: 'connected', events: [] };
    const tree = await mount(<CalendarSyncScreen />);
    const sync = tree.root.findAll((node) => node.type === 'Pressable' && (node.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true)[0]!;
    expect(sync, 'the button that runs').toBeDefined();
    await TestRenderer.act(async () => { (sync.props.onPress as (() => void) | undefined)?.(); await Promise.resolve(); });
    expect(mocks.runSyncNowMutate).not.toHaveBeenCalled();
    expect(textNodes(tree.root, 'calendar.noEvents')).toHaveLength(1);
    expect(textNodes(tree.root, 'calendar.autoSync.automaticImportDescription')).toHaveLength(0);
  });

  it('keeps the way back while the events load', async () => {
    mocks.eventsQuery.isLoading = true;
    const onClose = vi.fn();
    const tree = await mount(<CalendarImportContent start="pick" reviewMode={false} initialEventId={null} onClose={onClose} onGoToHabits={mocks.goToHabits} />);
    expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'calendar.fetchingEvents')).not.toHaveLength(0);
    const back = byLabel(tree.root, 'common.goBack').concat(byLabel(tree.root, 'common.back'), byLabel(tree.root, 'common.close')).find((node) => typeof node.props.onPress === 'function')!;
    await TestRenderer.act(async () => { (back.props.onPress as () => void)(); await Promise.resolve(); });
    expect(onClose).toHaveBeenCalledOnce();
    expect(mocks.router.push).not.toHaveBeenCalled();
  });

  it('reads the events once for each focus, and not again for each check of an event', async () => {
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(3) };
    const tree = await mount(<CalendarSyncScreen start="pick" />);
    const reads = mocks.eventsQuery.refetch.mock.calls.length;
    expect(reads).toBeLessThanOrEqual(1);
    const check = tree.root.findAll((node) => node.props.accessibilityRole === 'checkbox' && typeof node.props.onPress === 'function')[0]!;
    await TestRenderer.act(async () => { (check.props.onPress as () => void)(); await Promise.resolve(); });
    expect(mocks.eventsQuery.refetch).toHaveBeenCalledTimes(reads);
  });

  it('owns dated sync controls and keeps sync failures on the page', async () => {
    mocks.eventsQuery.data = { status: 'connected', events: buildEvents(1) };
    mocks.runSyncNowMutate.mockRejectedValueOnce(new ApiClientError(403, 'Forbidden'));
    const tree = await mount(<CalendarSyncScreen start="list" />);
    expect(tree.root.findAll((node) => node.type === 'Text' && /^calendar\.dayDetail\.lastSynced/.test(textOf(node)) && /2026|Sep|set/.test(textOf(node)))).toHaveLength(1);
    const toggle = tree.root.find((node) => node.type === 'ListRow' && node.props.accessibilityRole === 'switch' && typeof node.props.onPress === 'function');
    await TestRenderer.act(async () => { (toggle.props.onPress as () => void)(); await Promise.resolve(); });
    expect(mocks.setAutoSyncMutate).toHaveBeenCalledWith({ enabled: true });
    const sync = () => byLabel(tree.root, 'calendar.autoSync.syncNow')[0]!;
    await TestRenderer.act(async () => { (sync().props.onPress as () => void)(); await Promise.resolve(); });
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert' && node.props.children === 'errors.api.edgeBlockedRetry')).toHaveLength(1);
    expect(mocks.showError).not.toHaveBeenCalled();
    await TestRenderer.act(async () => { (sync().props.onPress as () => void)(); await Promise.resolve(); });
    expect(mocks.runSyncNowMutate).toHaveBeenCalledTimes(2);
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert' && node.props.children !== '')).toHaveLength(0);
  });

  it.each([[false, false], [true, false], [true, true]])('exposes all long event text before import, review: %s, blocked: %s', async (review, blocked) => {
    const event = {
      ...buildEvents(1)[0]!,
      ...(blocked ? { isRecurring: true, recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20260701T043000Z', startDate: '2026-01-01', startTime: '00:30', startUtc: '2026-01-01T05:30:00Z', recurrenceTimeZone: null } : {}),
      title: `Planning the weekly training schedule ${'UnbrokenTitle'.repeat(20)}`,
      calendarName: `The shared calendar for family routines ${'UnbrokenCalendar'.repeat(20)}`,
      description: `Review the complete agenda. ${'Include every preparation step and follow-up commitment. '.repeat(30)}`,
    };
    const events = [event, { ...buildEvents(1)[0]!, id: 'short-event', title: 'Short event' }];
    if (review) {
      mocks.searchParams = { mode: 'review' };
      mocks.suggestions = events.map((entry) => ({ id: `suggestion-${entry.id}`, event: entry }));
    } else {
      mocks.eventsQuery.data = { status: 'connected', events };
    }
    const tree = await mount(<CalendarSyncScreen />);
    const titleOf = () => tree.root.findAll((node) => node.type === PersonalText && node.props.children === event.title);
    expect(titleOf()).toHaveLength(1);
    expect(titleOf()[0]!.props.expanded).toBe(false);
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.children === event.description)).toHaveLength(0);
    const row = tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox')[0]!;
    expect(row.props.accessibilityState).toEqual({ checked: !blocked, disabled: blocked });
    expect(String(row.props.accessibilityLabel)).toContain(event.title);
    expect(String(row.props.accessibilityLabel)).toContain(event.calendarName);
    const disclosure = byLabel(tree.root, 'contextMenu.viewDetails')[0]!;
    TestRenderer.act(() => { (disclosure.props.onPress as () => void)(); });
    expect(disclosure.props.accessibilityState).toEqual({ expanded: true });
    expect(titleOf()[0]!.props.expanded).toBe(true);
    expect(tree.root.findAll((node) => node.type === 'Text' && textOf(node).includes(event.calendarName))).not.toHaveLength(0);
    if (blocked) {
      expect(row.props.disabled).toBe(true);
      expect(row.props.accessibilityHint).toBe('calendar.importIssue.utcUntilOffsetShift');
    } else {
      TestRenderer.act(() => { (row.props.onPress as () => void)(); });
      expect(row.props.accessibilityState).toEqual({ checked: false, disabled: false });
      TestRenderer.act(() => { (row.props.onPress as () => void)(); });
      expect(row.props.accessibilityState).toEqual({ checked: true, disabled: false });
    }
    if (review) {
      const dismiss = byLabel(tree.root, 'calendar.autoSync.dismissSuggestion')[0]!;
      await TestRenderer.act(async () => { await (dismiss.props.onPress as () => Promise<void>)(); });
      expect(mocks.dismissMutateAsync).toHaveBeenCalledWith({ id: 'suggestion-ev-0' });
      expect(row.props.accessibilityState).toEqual({ checked: !blocked, disabled: blocked });
    }
    expect(mocks.bulkMutateAsync).not.toHaveBeenCalled();
  });

  it("refetches calendar events through the cached query once the screen settles", async () => {
    await TestRenderer.act(async () => {
      TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.eventsQuery.refetch).toHaveBeenCalledTimes(1);
  });

  it('leaves the import body bottom inset to its sheet', async () => {
    let tree: CalendarSyncTree;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />) as CalendarSyncTree;
      await Promise.resolve();
    });
    const body = tree!.root.findAll((node) => node.type === 'View')[0];
    const style = (StyleSheet.flatten(body!.props.style) as ViewStyle | undefined) ?? {};
    expect(style.paddingBottom ?? style.paddingVertical ?? style.padding ?? 0).toBe(0);
  });

  async function pressConnect() {
    let tree: CalendarSyncTree;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />) as CalendarSyncTree;
      await Promise.resolve();
    });
    const connect = tree!.root.find((node: TestNode) =>
      node.props.children === "calendar.notConnectedTitle" && typeof node.props.onClick === "function");
    await TestRenderer.act(async () => {
      (connect.props.onClick as () => void)();
      await Promise.resolve();
    });
    return tree!;
  }

  it("starts Google calendar consent and leaves callback navigation to the App Link", async () => {
    mocks.eventsQuery.data = { status: "not-connected" };
    mocks.startGoogleAuth.mockResolvedValue({ type: "success", url: "https://app.useorbit.org/auth-callback?code=google-code" });

    const tree = await pressConnect();

    expect(mocks.startGoogleAuth).toHaveBeenCalledWith({ returnUrl: "/calendar?import=1", forceConsent: true });
    expect(tree.root.findAll((node) => node.type === 'Switch')).toHaveLength(0);
    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(mocks.router.replace).not.toHaveBeenCalledWith("/login?googleError=1");
  });

  it("shows retry when connection status fails instead of claiming disconnection", async () => {
    mocks.autoSyncError = true;
    mocks.hasGoogleConnection = false;
    let tree: CalendarSyncTree;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />) as CalendarSyncTree;
      await Promise.resolve();
    });

    expect(tree!.root.findAll((node) => node.props.children === "calendar.errorTitle")).not.toHaveLength(0);
    expect(tree!.root.findAll((node) => node.props.children === "calendar.notConnectedTitle")).toHaveLength(0);
    const retry = tree!.root.find((node) => node.props.children === "calendar.retry" && typeof node.props.onClick === "function");
    await TestRenderer.act(async () => {
      (retry.props.onClick as () => void)();
      await Promise.resolve();
    });
    expect(mocks.refetchAutoSyncState).toHaveBeenCalled();
  });

  it("exchanges calendar consent once when the App Link mounts two callback screens", async () => {
    vi.stubEnv("EXPO_PUBLIC_GOOGLE_CLIENT_ID", "web-client-id");
    await clearPendingGoogleAuthSession();
    const { startMobileGoogleAuth } = await vi.importActual<typeof import("@/lib/google-auth")>("@/lib/google-auth");
    mocks.startGoogleAuth.mockImplementation(startMobileGoogleAuth);
    mocks.eventsQuery.data = { status: "not-connected" };
    mocks.login.mockResolvedValue(() => true);
    mocks.apiClient.mockResolvedValue({
      token: "access", refreshToken: "refresh", userId: "calendar-user",
      name: "Calendar", email: "calendar@example.com",
    });
    const callbacks: ReturnType<typeof TestRenderer.create>[] = [];
    mocks.openBrowser.mockImplementation((authorizeUrl: string, redirect: string) => {
      const url = new URL(authorizeUrl);
      expect(url.searchParams.get("prompt")).toBe("consent");
      expect(url.searchParams.get("scope")).toContain("calendar.readonly");
      callbacks.push(TestRenderer.create(<AuthCallbackScreen />));
      callbacks.push(TestRenderer.create(<AuthCallbackScreen />));
      return Promise.resolve({ type: "success", url: `${redirect}?code=calendar-code&state=${url.searchParams.get("state")}` });
    });
    try {
      callbacks.push(await pressConnect());
      await vi.waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith("/calendar?import=1"));
      expect(mocks.apiClient.mock.calls.filter(([endpoint]) => endpoint === "/api/auth/google/code")).toHaveLength(1);
      expect(mocks.login).toHaveBeenCalledTimes(1);
      expect(mocks.router.replace).toHaveBeenCalledTimes(1);
      expect(mocks.router.replace).not.toHaveBeenCalledWith("/login?googleError=1");
    } finally {
      TestRenderer.act(() => {
        callbacks.forEach((callback) => callback.unmount());
      });
      await clearPendingGoogleAuthSession();
      vi.unstubAllEnvs();
    }
  });

  it("completes iOS calendar consent once from only the native promise callback", async () => {
    ReactNative.Platform.OS = 'ios';
    vi.stubEnv("EXPO_PUBLIC_GOOGLE_CLIENT_ID", "web-client-id");
    await clearPendingGoogleAuthSession();
    const { startMobileGoogleAuth } = await vi.importActual<typeof import("@/lib/google-auth")>("@/lib/google-auth");
    mocks.startGoogleAuth.mockImplementation(startMobileGoogleAuth);
    mocks.eventsQuery.data = { status: "not-connected" };
    mocks.login.mockResolvedValue(() => true);
    mocks.apiClient.mockResolvedValue({ token: "access", refreshToken: "refresh", userId: "calendar-user",
      name: "Calendar", email: "calendar@example.com" });
    const callbacks: ReturnType<typeof TestRenderer.create>[] = [];
    mocks.router.replace.mockImplementation((route: string) => {
      if (route === '/auth-callback') {
        callbacks.push(TestRenderer.create(<AuthCallbackScreen />));
        callbacks.push(TestRenderer.create(<AuthCallbackScreen />));
      }
    });
    mocks.openBrowser.mockImplementation((authorizeUrl: string, redirect: string) => Promise.resolve({
      type: "success", url: `${redirect}?code=calendar-code&state=${new URL(authorizeUrl).searchParams.get("state")}`,
    }));
    try {
      callbacks.push(await pressConnect());
      await vi.waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith("/calendar?import=1"));
      expect(mocks.router.replace.mock.calls).toEqual([['/auth-callback'], ['/calendar?import=1']]);
      expect(mocks.apiClient.mock.calls.filter(([endpoint]) => endpoint === "/api/auth/google/code")).toHaveLength(1);
      expect(mocks.login).toHaveBeenCalledOnce();
    } finally {
      TestRenderer.act(() => { callbacks.forEach((callback) => callback.unmount()); });
      mocks.router.replace.mockReset();
      await clearPendingGoogleAuthSession();
    }
  });

  it.each(["cancel", "dismiss"])("keeps the calendar open when consent returns %s", async (type) => {
    mocks.eventsQuery.data = { status: "not-connected" };
    mocks.startGoogleAuth.mockResolvedValue({ type });

    await pressConnect();

    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it("keeps the calendar open when Google declines consent in the redirect URL", async () => {
    mocks.eventsQuery.data = { status: "not-connected" };
    mocks.startGoogleAuth.mockResolvedValue({
      type: "denied",
      url: "https://app.useorbit.org/auth-callback?error=access_denied&state=oauth-state",
    });

    await pressConnect();

    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it("keeps the review return path and sends failed authorization to login", async () => {
    mocks.searchParams = { mode: "review" };
    mocks.hasGoogleConnection = false;
    mocks.autoSyncStatus = "ReconnectRequired";
    mocks.startGoogleAuth.mockRejectedValue(new Error("Google denied access"));

    let tree: CalendarSyncTree;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />) as CalendarSyncTree;
      await Promise.resolve();
    });
    const reconnect = tree!.root.find((node: TestNode) =>
      node.props.children === "calendar.autoSync.reconnectCta" && typeof node.props.onClick === "function");
    await TestRenderer.act(async () => {
      (reconnect.props.onClick as () => void)();
      await Promise.resolve();
    });

    expect(mocks.startGoogleAuth).toHaveBeenCalledWith({ returnUrl: "/calendar?mode=review", forceConsent: true });
    expect(mocks.router.replace).toHaveBeenCalledWith("/login?googleError=1");
    expect(mocks.router.replace).not.toHaveBeenCalledWith("/auth-callback");
  });

  it("shows the Pro gate without navigating when a free account opens the sheet", async () => {
    mocks.profile = createMockProfile({ hasProAccess: false });

    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.router.replace).not.toHaveBeenCalled();
    expect(headings(tree.root, 'calendar.proTitle')).toHaveLength(1);
    expect(mocks.router.push).not.toHaveBeenCalledWith("/upgrade");
    expect(mocks.eventsQuery.refetch).not.toHaveBeenCalled();
  });

  function buildEvents(count: number) {
    return Array.from({ length: count }, (_value, index) => ({
      id: `ev-${index}`,
      title: `Event ${index}`,
      description: null,
      startDate: "2026-07-01",
      startTime: null,
      endTime: null,
      isRecurring: false,
      recurrenceRule: null,
      reminders: [],
      calendarName: "Work",
    }));
  }

  it.each([
    ['pt-BR', false, '7:30 PM - 8:15 PM'],
    ['en', true, '19:30 - 20:15'],
  ])('shows imported event times with %s and the saved clock', async (language, uses24HourClock, expected) => {
    mocks.language = language;
    mocks.profile = createMockProfile({ hasProAccess: true, uses24HourClock });
    mocks.eventsQuery.data = { status: 'connected', events: [{ ...buildEvents(1)[0]!, startTime: '19:30', endTime: '20:15' }] };
    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tree.root.findAll((node: TestNode) => typeof node.props.children === 'string' && node.props.children.includes(expected)).length).toBeGreaterThan(0);
  });

  function countEventTitles(root: {
    findAll: (
      predicate: (node: { props: Record<string, unknown>; type?: unknown }) => boolean,
    ) => unknown[];
  }) {
    return root.findAll(
      (node) =>
        typeof node.type === "string" && node.props.importantForAccessibility !== 'no-hide-descendants' && /^Event \d+$/.test(String(node.props.children)),
    ).length;
  }

  it.each([false, true])("shows the pager and reveals the next page (reduced motion: %s)", async (reducedMotion) => {
    mocks.reducedMotion = reducedMotion;
    mocks.realPressTokens = true;
    mocks.eventsQuery.data = { status: "connected", events: buildEvents(45) };

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(countEventTitles(tree.root)).toBe(20);

    const showMore = pillWith(tree.root, 'calendar.showMore');
    expect(showMore).not.toHaveLength(0);
    expect(textNodes(tree.root, 'calendar.showingCount({"shown":20,"total":45})')).toHaveLength(1);
    await TestRenderer.act(async () => {
      (showMore[0]!.props.onClick as () => void)();
      await Promise.resolve();
    });

    expect(countEventTitles(tree.root)).toBe(40);
    mocks.reducedMotion = false;
    mocks.realPressTokens = false;
  });

  it("does not show the pager when events fit on one page", async () => {
    const events: CalendarSyncEvent[] = buildEvents(8);
    events[0] = { ...events[0]!, isImported: true, importedHabitId: '4a16a8be-cd9b-4baf-bcaf-ec0ce6d59dfa' };
    mocks.eventsQuery.data = { status: "connected", events };

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(countEventTitles(tree.root)).toBe(7);
    expect(tree.root.findAll((node: TestNode) => node.props.children === 'Event 0')).toHaveLength(0);
    expect(pillWith(tree.root, 'calendar.showMore')).toHaveLength(0);

    const toggleAll = (label: string) => TestRenderer.act(() => { (pillWith(tree.root, label)[0]!.props.onClick as () => void)(); });
    toggleAll('calendar.deselectAll');
    expect(pillWith(tree.root, 'calendar.selectAll')).toHaveLength(1);
    expect(pillWith(tree.root, 'calendar.deselectAll')).toHaveLength(0);
    toggleAll('calendar.selectAll');
    expect(pillWith(tree.root, 'calendar.deselectAll')).toHaveLength(1);
  });

  it("shows the source calendar name in each event's meta", async () => {
    mocks.eventsQuery.data = { status: "connected", events: buildEvents(1) };

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const metaNodes = tree.root.findAll(
      (node: { props: Record<string, unknown> }) =>
        typeof node.props.children === "string" &&
        (node.props.children).includes("Work"),
    );
    expect(metaNodes.length).toBeGreaterThan(0);
  });

  it("shows text-bearing recovery when importing an event is blocked", async () => {
    mocks.eventsQuery.data = { status: "connected", events: buildEvents(1) };
    mocks.bulkMutateAsync.mockRejectedValue(new ApiClientError(403, "Forbidden"));

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const importPill = tree.root.find(
      (node: TestNode) =>
        typeof node.props.onClick === "function" &&
        typeof node.props.children === "string" &&
        node.props.children.includes("calendar.importButton"),
    );

    await TestRenderer.act(async () => {
      (importPill.props.onClick as () => void)();
      await Promise.resolve();
    });

    expect(mocks.bulkMutateAsync.mock.calls[0]?.[0].habits[0].title).toBe("Event 0");
    expect(tree.root.findAll(
      (node: TestNode) => node.props.children === "errors.api.edgeBlocked",
    ).length).toBeGreaterThan(0);
  });

  it("shows retry recovery when loading calendars is blocked", async () => {
    mocks.eventsQuery.isError = true;
    mocks.eventsQuery.error = new ApiClientError(403, "Forbidden");

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(tree.root.findAll(
      (node: TestNode) => node.props.children === "errors.api.edgeBlockedRetry",
    ).length).toBeGreaterThan(0);
  });

  it("shows text-bearing recovery when importing a review suggestion is blocked", async () => {
    mocks.searchParams = { mode: "review" };
    mocks.suggestions = [{ id: "suggestion-1", event: buildEvents(1)[0] }];
    mocks.bulkMutateAsync.mockRejectedValue(new ApiClientError(403, "Forbidden"));

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const importPill = tree.root.find(
      (node: TestNode) =>
        typeof node.props.onClick === "function" &&
        typeof node.props.children === "string" &&
        node.props.children.includes("calendar.importButton"),
    );
    await TestRenderer.act(async () => {
      (importPill.props.onClick as () => void)();
      await Promise.resolve();
    });

    expect(mocks.bulkMutateAsync.mock.calls[0]?.[0].habits[0].title).toBe("Event 0");
    expect(tree.root.findAll(
      (node: TestNode) => node.props.children === "errors.api.edgeBlocked",
    ).length).toBeGreaterThan(0);
  });

  it("shows retry recovery when dismissing a suggestion is blocked", async () => {
    mocks.searchParams = { mode: "review" };
    mocks.suggestions = [{ id: "suggestion-1", event: buildEvents(1)[0] }];
    mocks.dismissMutateAsync.mockRejectedValue(new ApiClientError(403, "Forbidden"));

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const dismiss = tree.root.find(
      (node: TestNode) =>
        node.props.accessibilityLabel === "calendar.autoSync.dismissSuggestion" &&
        typeof node.props.onPress === "function",
    );
    await TestRenderer.act(async () => {
      (dismiss.props.onPress as () => void)();
      await Promise.resolve();
    });

    expect(mocks.dismissMutateAsync).toHaveBeenCalledWith({ id: "suggestion-1" });
    expect(tree.root.findAll((node: TestNode) => node.type === "Text" && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.accessibilityRole === "alert" && node.props.children === "errors.api.edgeBlockedRetry")).toHaveLength(1);
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it("shows the offline state without a retry chip when disconnected", async () => {
    mocks.isOnline = false;

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      tree.root.findAll(
        (node: TestNode) => node.props.children === "offline.calendar.title",
      ).length,
    ).toBeGreaterThan(0);
    expect(
      tree.root.findAll(
        (node: TestNode) => node.props.children === "offline.calendar.reason",
      ).length,
    ).toBeGreaterThan(0);
    expect(
      tree.root.findAll(
        (node: TestNode) => node.props.label === "calendar.retry",
      ),
    ).toHaveLength(0);
  });

  it("dismisses a suggestion from the review list", async () => {
    mocks.searchParams = { mode: "review" };
    mocks.suggestions = [{ id: "sug-0", event: buildEvents(1)[0] }];
    mocks.dismissMutateAsync.mockResolvedValue(undefined);

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const dismiss = tree.root.find(
      (node: TestNode) =>
        node.props.accessibilityLabel === "calendar.autoSync.dismissSuggestion" &&
        typeof node.props.onPress === "function",
    );

    await TestRenderer.act(async () => {
      (dismiss.props.onPress as () => void)();
      await Promise.resolve();
    });

    expect(mocks.dismissMutateAsync).toHaveBeenCalledWith({ id: "sug-0" });
  });

  it('drops a previous account suggestion error', async () => {
    mocks.searchParams = { mode: 'review' };
    mocks.suggestions = [{ id: 'sug-0', event: buildEvents(1)[0] }];
    let failDismiss!: (error: Error) => void;
    mocks.dismissMutateAsync.mockImplementationOnce(() => new Promise((_resolve, reject) => { failDismiss = reject; }));
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />) as CalendarSyncTree; await Promise.resolve(); });
    const dismiss = tree.root.find((node: TestNode) => node.props.accessibilityLabel === 'calendar.autoSync.dismissSuggestion');
    await TestRenderer.act(async () => { (dismiss.props.onPress as () => void)(); await Promise.resolve(); });
    await TestRenderer.act(async () => { advanceAccountGeneration(); failDismiss(new Error('old failure')); await Promise.resolve(); });
    expect(mocks.showError).not.toHaveBeenCalled();
  });

  it("enables and imports an alternating weekday suggestion", async () => {
    const event = {
      ...buildEvents(1)[0]!,
      title: "Alternate week training",
      isRecurring: true,
      recurrenceRule: "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE",
    };
    mocks.searchParams = { mode: "review" };
    mocks.suggestions = [{ id: "sug-interval", event }];

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const eventRow = tree.root.find(
      (node: TestNode) =>
        node.props.accessibilityRole === "checkbox",
    );
    expect(eventRow.props.disabled).toBe(false);
    expect(eventRow.props.accessibilityState).toEqual({
      checked: true,
      disabled: false,
    });
    const importPill = tree.root.find(
      (node: TestNode & { type?: unknown }) =>
        typeof node.props.onClick === "function" &&
        typeof node.props.children === "string" &&
        node.props.children.includes("calendar.importButton"),
    );
    expect(importPill.props.disabled).toBe(false);
    await TestRenderer.act(async () => {
      (importPill.props.onClick as () => void)();
      await Promise.resolve();
    });
    expect(mocks.bulkMutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      habits: [expect.objectContaining({
        days: ["Monday", "Wednesday"],
        frequencyUnit: "Day",
        frequencyQuantity: 1,
        intervalWeeks: 2,
      })],
    }));
  });

  it.each([
    ["a monthly weekday interval", "RRULE:FREQ=MONTHLY;INTERVAL=2;BYDAY=MO", "2026-09-21", 1],
    ["a weekday interval above the API bound", "RRULE:FREQ=WEEKLY;INTERVAL=53;BYDAY=MO", "2026-09-21", 1],
    ["a different active-week partition", "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO;WKST=MO", "2026-09-27", 0],
  ])("adapts %s in review", async (_name, recurrenceRule, startDate, weekStartDay) => {
    mocks.profile = createMockProfile({ hasProAccess: true, weekStartDay: weekStartDay as 0 | 1 });
    mocks.searchParams = { mode: "review" };
    mocks.suggestions = [{ id: "sug-unsupported", event: {
      ...buildEvents(1)[0]!, title: "Unsupported training", startDate,
      isRecurring: true, recurrenceRule,
    } }];

    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />) as CalendarSyncTree;
      await Promise.resolve();
    });

    const eventRow = tree.root.find((node: TestNode) => node.props.accessibilityRole === "checkbox");
    expect(eventRow.props.disabled).toBe(false);
    expect(eventRow.props.accessibilityHint).toBeUndefined();
    const importPill = tree.root.find((node: TestNode) =>
      typeof node.props.onClick === "function" &&
      typeof node.props.children === "string" &&
      node.props.children.includes("calendar.importButton"),
    );
    expect(importPill.props.disabled).toBe(false);
    await TestRenderer.act(async () => { (importPill.props.onClick as () => void)(); await Promise.resolve(); });
    const expected = recurrenceRule.includes('MONTHLY')
      ? { frequencyUnit: 'Month', frequencyQuantity: 2, days: null }
      : recurrenceRule.includes('53')
        ? { frequencyUnit: 'Week', frequencyQuantity: 53, days: null }
        : { frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Sunday', 'Monday'], intervalWeeks: 2 };
    expect(mocks.bulkMutateAsync).toHaveBeenCalledWith(expect.objectContaining({ habits: [expect.objectContaining(expected)] }));
  });

  it.each([
    ['second Monday', 'RRULE:FREQ=MONTHLY;BYDAY=2MO', '2026-09-14', null],
    ['finite month end', 'RRULE:FREQ=MONTHLY;COUNT=3', '2026-01-31', '2026-03-31'],
  ])('adapts and imports a %s suggestion as a monthly habit', async (_name, recurrenceRule, startDate, endDate) => {
    const event = { ...buildEvents(1)[0]!, startDate, startTime: null, isRecurring: true, recurrenceRule };
    mocks.searchParams = { mode: 'review' };
    mocks.suggestions = [{ id: 'sug-monthly', event }];
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />); await Promise.resolve(); });
    const row = tree.root.find((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox');
    expect(row.props.accessibilityState).toEqual({ checked: true, disabled: false });
    expect(row.props.accessibilityHint).toBeUndefined();
    expect(tree.root.findAll((node) => node.type === 'Text' && textOf(node).includes('calendar.recurrenceMonthly'))).toHaveLength(1);
    const importPill = tree.root.find((node) => typeof node.props.onClick === 'function' && typeof node.props.children === 'string' && node.props.children.includes('calendar.importButton'));
    expect(importPill.props.disabled).toBe(false);
    await TestRenderer.act(async () => { (importPill.props.onClick as () => void)(); await Promise.resolve(); });
    expect(mocks.bulkMutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      habits: [expect.objectContaining({ frequencyUnit: 'Month', frequencyQuantity: 1, dueDate: startDate, days: null, endDate })],
    }));
  });

  it.each([
    ["shows the done moment after a full success", [{ status: "Success", habitId: "h1", title: "Event 0", error: null }, { status: "Success", habitId: "h2", title: "Event 1", error: null }]],
    ["keeps a partial failure on the done moment", [{ status: "Success", habitId: "h1", title: "Event 0", error: null }, { status: "Failed", habitId: null, title: "Event 1", error: "boom" }]],
  ] as const)("%s", async (_case, results) => {
    mocks.eventsQuery.data = { status: "connected", events: buildEvents(2) };
    mocks.bulkMutateAsync.mockResolvedValue({ results });
    let tree!: CalendarSyncTree;
    await TestRenderer.act(async () => { tree = TestRenderer.create(<CalendarSyncScreen />); await Promise.resolve(); await Promise.resolve(); });
    const importPill = tree.root.find((node) => typeof node.props.onClick === "function" && typeof node.props.children === "string" && node.props.children.includes("calendar.importButton"));
    await TestRenderer.act(async () => { (importPill.props.onClick as () => void)(); await Promise.resolve(); await Promise.resolve(); });
    expect(headings(tree.root, 'calendar.doneTitle').length).toBeGreaterThan(0);
  });

  it("lists imported habits and keeps partial failures visible", async () => {
    const habitName = 'Caminhar pelo bairro depois do trabalho e conversar com todos os amigos durante os encontros da semana';
    mocks.eventsQuery.data = { status: "connected", events: buildEvents(3).map((event, index) => index === 0 ? { ...event, title: habitName } : event) };
    mocks.bulkMutateAsync.mockResolvedValue({
      results: [
        { status: "Success", habitId: "h1", title: habitName, error: null },
        { status: "Success", habitId: "h2", title: "Event 2", error: null },
        { status: "Failed", habitId: null, title: "Event 1", error: "boom" },
      ],
    });

    let tree: any;
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CalendarSyncScreen />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const importPill = tree.root.find(
      (node: TestNode) =>
        typeof node.props.onClick === "function" &&
        typeof node.props.children === "string" &&
        (node.props.children).includes("calendar.importButton"),
    );

    await TestRenderer.act(async () => {
      (importPill.props.onClick as () => void)();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(tree.root.findAll((node: TestNode) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants' && node.props.accessibilityRole === 'alert' && node.props.children === 'calendar.importPartialFailure({"count":1})')).toHaveLength(1);
    expect(mocks.showError).not.toHaveBeenCalled();
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: [...calendarKeys.all, 'manual-fetch'],
    });
    expect(headings(tree.root, 'calendar.doneTitle')).toHaveLength(1);
    const doneRows = tree.root.findAll(
      (node: TestNode & { type?: unknown }) =>
        node.type === "ListRow" && node.props.children === habitName,
    );
    expect(doneRows).toHaveLength(1);
    expect(doneRows[0]!.props.chevron).toBe(false);
    expect(doneRows[0]!.props.textMode).toBe("personal");
    const goToHabits = tree.root.find(
      (node: TestNode) =>
        typeof node.props.onClick === "function" &&
        node.props.children === "calendar.goToHabits",
    );
    await TestRenderer.act(() => {
      (goToHabits.props.onClick as () => void)();
    });
    expect(mocks.goToHabits).toHaveBeenCalledExactlyOnceWith();
    expect(
      tree.root.findAll(
        (node: TestNode & { type?: unknown }) =>
          node.type === "ListRow" && node.props.children === "Event 1",
      ),
    ).toHaveLength(0);
  });
});
