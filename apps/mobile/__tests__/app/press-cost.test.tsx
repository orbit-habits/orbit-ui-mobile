import React from 'react'
import * as SecureStore from 'expo-secure-store'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { motionPresets } from '@orbit/shared/theme'
import { createMockConfigResponse, createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
// WHY: the aliased theme double has no surfaces for the root layout. This support file, loaded first, restores the real hook https://vitest.dev/config/#alias
import '@/__tests__/support/habit-detail-api'
import RootLayout from '@/app/_layout'
import TabLayout from '@/app/(tabs)/_layout'
import TodayScreen from '@/app/(tabs)/index'
import CalendarScreen from '@/app/(tabs)/calendar'
import ProfileScreen from '@/app/(tabs)/profile'
import ProgressScreen from '@/app/(tabs)/progress'
import HabitCreateRoute from '@/app/habits/new'
import NotificationsScreen from '@/app/notifications'
import SearchScreen from '@/app/search'
import { queryClient } from '@/lib/query-client'
import { useUIStore } from '@/stores/ui-store'

interface Fiber {
  type: unknown
  flags: number
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
}

const probe = vi.hoisted(() => {
  const renders = new Map<string, number>()
  const { expo } = globalThis as unknown as { expo: { modules: Record<string, object> } }
  expo.modules = new Proxy(expo.modules, { get: (modules, name: string) => modules[name] ?? (modules[name] = {}) })
  type Named = { displayName?: string; name?: string; render?: Named; type?: Named }
  const nameOf = ({ type }: Fiber): string | null => {
    if (typeof type !== 'function' && (typeof type !== 'object' || type === null)) return null
    const part = type as Named
    const inner = part.render ?? part.type
    return part.displayName ?? inner?.displayName ?? inner?.name ?? part.name ?? null
  }
  const count = (fiber: Fiber) => {
    const name = nameOf(fiber)
    if (name) renders.set(name, (renders.get(name) ?? 0) + 1)
  }
  const mount = (fiber: Fiber) => {
    count(fiber)
    for (let child = fiber.child; child; child = child.sibling) mount(child)
  }
  // WHY: React marks a fiber that ran with the first flag, and keeps the same child when nothing under it ran. https://github.com/facebook/react/blob/v19.2.0/packages/react-devtools-shared/src/backend/fiber/renderer.js
  const walk = (next: Fiber, previous: Fiber) => {
    if (next === previous) return
    if (next.flags & 1) count(next)
    if (next.child === previous.child) return
    const before = new Set<Fiber>()
    for (let child = previous.child; child; child = child.sibling) before.add(child)
    for (let child = next.child; child; child = child.sibling) {
      if (before.has(child)) continue
      if (child.alternate) walk(child, child.alternate)
      else mount(child)
    }
  }
  const seen = { commits: 0 }
  const read = (_id: number, root: { current: Fiber }) => {
    seen.commits += 1
    if (root.current.alternate) walk(root.current, root.current.alternate)
    else mount(root.current)
  }
  // WHY: React reads this hook only at load, and test-setup.ts loaded react-test-renderer first. https://github.com/aidenybai/bippy
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {}, onCommitFiberRoot: read })
  for (const key of Object.keys(require.cache)) if (key.includes('react-test-renderer')) delete require.cache[key]
  return { renders, seen, TestRenderer: require('react-test-renderer') as typeof import('react-test-renderer') }
})

const nav = vi.hoisted(() => ({
  pathname: '/',
  tab: '/',
  listeners: new Set<() => void>(),
  tabs: {} as Record<string, React.ReactElement>,
  over: {} as Record<string, React.ReactElement>,
}))

vi.mock('expo-router', async () => {
  const { Children, createContext, use, useEffect, useSyncExternalStore } = await import('react')
  const Route = createContext('')
  const pathOf = (name: string) => (name === 'index' ? '/' : `/${name}`)
  const subscribe = (listener: () => void) => { nav.listeners.add(listener); return () => { nav.listeners.delete(listener) } }
  const usePathname = () => useSyncExternalStore(subscribe, () => nav.pathname)
  const go = (path: unknown) => {
    const target = typeof path === 'string' ? path : (path as { pathname: string }).pathname
    const next = target === '/(tabs)' ? '/' : target.split('?')[0]!
    nav.pathname = next
    if (['/', '/calendar', '/progress', '/profile'].includes(next)) nav.tab = next
    nav.listeners.forEach((listener) => listener())
  }
  function Tabs({ children, screenLayout: Layout }: { children: React.ReactNode; screenLayout: (props: { route: { name: string }; children: React.ReactNode }) => React.ReactElement }) {
    usePathname()
    return Children.map(children, (child) => {
      const { name } = (child as React.ReactElement<{ name: string }>).props
      return <Route value={pathOf(name)}><Layout route={{ name }}>{nav.tabs[name]}</Layout></Route>
    })
  }
  function Stack() {
    const pathname = usePathname()
    const over = nav.over[pathname]
    return <>{nav.over.tabs}{over ? <Route value={pathname}>{over}</Route> : null}</>
  }
  const useIsFocused = () => usePathname() === use(Route)
  const params = {}
  const router = { push: go, replace: go, navigate: go, setParams: () => {}, canGoBack: () => true, back: () => go(nav.tab) }
  return {
    DarkTheme: { colors: {} }, DefaultTheme: { colors: {} }, ThemeProvider: ({ children }: { children?: React.ReactNode }) => children,
    Tabs: Object.assign(Tabs, { Screen: () => null }), Stack: Object.assign(Stack, { Protected: () => null, Screen: () => null }),
    useRootNavigationState: () => undefined, useRouter: () => router, usePathname, useIsFocused, useSegments: () => ['(tabs)'],
    useGlobalSearchParams: () => params, useLocalSearchParams: () => params,
    useFocusEffect: (effect: () => void | (() => void)) => {
      const focused = useIsFocused()
      useEffect(() => (focused ? effect() : undefined), [effect, focused])
    },
  }
})

// WHY: with no layout a list draws its first batch, as the real one does before its first measure. https://reactnative.dev/docs/flatlist#initialnumtorender
vi.mock('react-native', async (original) => {
  const native = await original<typeof import('react-native')>()
  const All = native.FlatList as unknown as React.ComponentType<Record<string, unknown>>
  const FlatList = (props: Record<string, unknown>) => <All {...props} data={(props.data as unknown[] | null | undefined)?.slice(0, (props.initialNumToRender as number | undefined) ?? 10)} />
  return { ...native, FlatList }
})
vi.mock('react-native-draggable-flatlist', () => vi.importActual('react-native-draggable-flatlist/src/components/DraggableFlatList'))
vi.mock('react-native-reanimated', async () => ({ ...await import('@/test-mocks/react-native-reanimated'), runOnUI: (work: unknown) => work, useAnimatedReaction: () => {} }))
vi.mock('react-native-gesture-handler', async (original) => {
  const actual = await original<typeof import('react-native-gesture-handler')>()
  const { FlatList, ScrollView } = await import('react-native')
  const gesture: unknown = new Proxy({}, { get: () => () => gesture })
  return { ...actual, FlatList, ScrollView, Gesture: { ...actual.Gesture, Pan: () => gesture } }
})
vi.mock('expo-web-browser', () => ({ WebBrowserResultType: {}, openBrowserAsync: vi.fn(), openAuthSessionAsync: vi.fn(), maybeCompleteAuthSession: vi.fn() }))
vi.mock('@siteed/audio-studio', () => ({ AudioStudioModule: {}, useAudioRecorder: () => ({ isRecording: false, stopRecording: vi.fn(), startRecording: vi.fn() }) }))
vi.mock('react-native-marked', () => ({ default: () => null, Renderer: class {}, MarkedTokenizer: class {} }))
vi.mock('sp-react-native-in-app-updates', () => ({ default: class { checkNeedsUpdate = () => Promise.resolve({ shouldUpdate: false }); addStatusUpdateListener() {} addIntentSelectionListener() {} removeStatusUpdateListener() {} removeIntentSelectionListener() {} }, IAUUpdateKind: {} }))
vi.mock('expo-font', () => ({ useFonts: () => [true, null], isLoaded: () => true }))
vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }))
vi.mock('expo-splash-screen', () => ({ preventAutoHideAsync: async () => {}, hideAsync: async () => {} }))
vi.mock('@expo-google-fonts/geist', () => ({ Geist_400Regular: '', Geist_500Medium: '', Geist_600SemiBold: '' }))
vi.mock('@expo-google-fonts/geist-mono', () => ({ GeistMono_500Medium: '' }))
vi.mock('@expo-google-fonts/space-grotesk', () => ({ SpaceGrotesk_500Medium: '', SpaceGrotesk_600SemiBold: '' }))
vi.mock('@sentry/react-native', () => ({ wrap: (component: unknown) => component, captureException: () => {}, addBreadcrumb: () => {} }))
vi.mock('expo/fetch', () => ({ fetch: (url: string, init: RequestInit) => fetch(url, init) }))

const { TestRenderer, renders } = probe
const FADE_MS = Math.max(motionPresets['tab-switch'].enterDuration, motionPresets['tab-switch'].exitDuration)
type Node = import('react-test-renderer').ReactTestInstance
let tree: import('react-test-renderer').ReactTestRenderer | undefined

nav.tabs = { index: <TodayScreen />, calendar: <CalendarScreen />, progress: <ProgressScreen />, profile: <ProfileScreen /> }
nav.over = { tabs: <TabLayout />, '/habits/new': <HabitCreateRoute />, '/notifications': <NotificationsScreen />, '/search': <SearchScreen /> }

const today = new Date().toISOString().slice(0, 10)
const habitsOf = (count: number) => Array.from({ length: count }, (_, index) => createMockHabitScheduleItem({
  id: `habit-${index}`, title: `Habit ${index}`, position: index, dueDate: today, scheduledDates: [today],
  instances: [{ date: today, status: 'Pending', logId: null }],
}))

const SEARCH_PAGE = 20

function serve(count: number) {
  const habits = habitsOf(count)
  const page = (items: unknown[]) => ({ items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 })
  const bodies: Record<string, () => unknown> = {
    [API.profile.get]: () => createMockProfile({ timeZone: 'UTC', hasProAccess: true, hasCompletedOnboarding: true, hasImportedCalendar: true, hasSeenImportPrompt: true, hasCreatedFirstHabit: true, themePreference: 'dark' }),
    [API.config.get]: () => createMockConfigResponse(),
    [API.habits.list]: () => page(habits),
    [API.habits.count]: () => ({ count }),
    [API.habits.calendarMonth]: () => ({ habits, logs: {} }),
    [API.habits.retrospective]: () => ({ period: 'month', metrics: createMockRetrospectiveMetrics({ completionRate: 82 }), narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }),
    [API.notifications.list]: () => ({ items: [], unreadCount: 0 }),
    [API.tags.list]: () => [],
    [API.calendar.events]: () => [], [API.calendar.calendars]: () => [], [API.calendar.autoSyncSuggestions]: () => [],
    [API.calendar.autoSyncState]: () => ({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: false }),
  }
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const found = url.pathname === API.habits.list && url.searchParams.has('search')
    const body = found ? () => ({ ...page(habits.slice(0, SEARCH_PAGE)), totalCount: count, totalPages: Math.ceil(count / SEARCH_PAGE) }) : bodies[url.pathname]
    return Promise.resolve(body ? Response.json(body()) : Response.json({ error: 'Not stubbed' }, { status: 404 }))
  })
}

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) })
/** WHY: `act` starts again at once each hidden tree that wants to draw, so it never ends with a frozen tab. The real scheduler rests. https://react.dev/reference/react/act */
const run = async (work: () => void) => { work(); await wait(0) }
async function rest() {
  await wait(FADE_MS * 2)
  await vi.waitFor(async () => { await wait(20); expect(queryClient.isFetching()).toBe(0) }, { timeout: 10_000 })
  await wait(100)
}
const pressable = (match: (props: Record<string, unknown>) => boolean): Node => {
  const found = tree!.root.findAll((node) => String(node.type) === 'Pressable' && match(node.props))
  if (!found[0]) throw new Error('The screen has no such control')
  return found[0]
}
const press = async (node: Node) => {
  await run(() => { (node.props.onPressIn as ((event: object) => void) | undefined)?.({}); (node.props.onPressOut as ((event: object) => void) | undefined)?.({}); (node.props.onPress as (event: object) => void)({}) })
}
const tab = (id: string) => press(pressable((props) => String(props.testID).startsWith(`tab-${id}-`)))
const segment = (id: string) => press(pressable((props) => String(props.testID).startsWith(`segment-${id}-`)))
const view = (id: string) => press(pressable((props) => props.accessibilityLabel === `habits.view${id}`))
async function type(text: string) {
  const field = tree!.root.findAll((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === 'habits.search.question')[0]!
  const changeText = field.props.onChangeText as (next: string) => void
  await run(() => changeText(text))
  await vi.waitFor(() => {
    expect(field.props.value).toBe(text)
    const [list] = tree!.root.findAll((node) => String(node.type) === 'ScrollView' && node.props.role === 'list' && node.props.accessibilityState !== undefined)
    expect(list?.props.accessibilityState).toMatchObject({ busy: false })
    expect(list!.findAll((node) => String(node.type) === 'Pressable' && node.props.testID === 'search-result-row')).toHaveLength(SEARCH_PAGE)
  }, { timeout: 10_000 })
}
const back = () => run(() => { nav.pathname = nav.tab; nav.listeners.forEach((listener) => listener()) })
const go = (path: string) => run(() => { nav.pathname = path; nav.listeners.forEach((listener) => listener()) })

const PRESSES_AFTER_ONE_SAME_PRESS: Record<string, { before: () => Promise<void>; press: () => Promise<void> }> = {
  'the calendar tab': { before: async () => { await tab('calendario'); await rest(); await tab('perfil') }, press: () => tab('calendario') },
  'the progress tab': { before: async () => { await tab('progresso'); await rest(); await tab('perfil') }, press: () => tab('progresso') },
  'the profile tab': { before: async () => { await tab('perfil'); await rest(); await tab('hoje') }, press: () => tab('perfil') },
  'the Today tab': { before: async () => { await tab('perfil') }, press: () => tab('hoje') },
  'the Today tab over All': { before: async () => { await run(() => useUIStore.getState().setActiveView('all')); await rest(); await tab('perfil') }, press: () => tab('hoje') },
  'the view All': { before: async () => { await view('All'); await rest(); await view('Today') }, press: () => view('All') },
  'the create button': { before: async () => { await go('/habits/new'); await rest(); await back() }, press: () => go('/habits/new') },
  'the bell': { before: async () => { await go('/notifications'); await rest(); await back() }, press: () => go('/notifications') },
  'the search': { before: async () => { await go('/search'); await rest(); await back() }, press: () => go('/search') },
  'a letter in the search': { before: async () => { await go('/search'); await rest(); await type('H'); await rest() }, press: () => type('Ha') },
  'the week of the calendar': { before: async () => { await tab('calendario'); await rest(); await segment('week'); await rest(); await segment('month') }, press: () => segment('week') },
  'the period of the calendar': { before: async () => { await tab('calendario'); await rest(); await segment('range'); await rest(); await segment('month') }, press: () => segment('range') },
  'the agenda of the calendar': { before: async () => { await tab('calendario'); await rest(); await segment('agenda'); await rest(); await segment('month') }, press: () => segment('agenda') },
}

async function measure(count: number, name: string) {
  serve(count)
  await SecureStore.setItemAsync('auth_token', `e30.${Buffer.from(JSON.stringify({ sub: 'account-a', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`)
  nav.pathname = '/'; nav.tab = '/'
  await run(() => { tree = TestRenderer.create(<RootLayout />) })
  await wait(500)
  await rest()
  await PRESSES_AFTER_ONE_SAME_PRESS[name]!.before()
  await rest()
  renders.clear()
  probe.seen.commits = 0
  await PRESSES_AFTER_ONE_SAME_PRESS[name]!.press()
  await rest()
  return { renders: new Map(renders), commits: probe.seen.commits }
}

afterEach(async () => {
  await run(() => { tree?.unmount() })
  tree = undefined
  queryClient.clear()
  useUIStore.setState(useUIStore.getInitialState(), true)
  await SecureStore.deleteItemAsync('auth_token')
  vi.unstubAllGlobals()
})
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false })
const MOST_COMMITS = 12
const seen = new Map<string, Map<string, number>>()
afterAll(() => { seen.clear() })

describe.each(Object.keys(PRESSES_AFTER_ONE_SAME_PRESS))('a press on %s does not render more for more habits', (name) => {
  it.each([30, 1000])('with %i habits', async (count) => {
    const { renders: drawn, commits } = await measure(count, name)
    expect(commits).toBeLessThanOrEqual(MOST_COMMITS)
    const few = seen.get(name)
    seen.set(name, drawn)
    // WHY: React joins two updates in one commit or not, as the machine is fast or slow, so a screen can draw one more time. A part that draws for each habit passes this limit by hundreds. https://react.dev/learn/queueing-a-series-of-state-updates
    if (few) expect(Object.fromEntries([...drawn].filter(([key, value]) => value > 2 * (few.get(key) ?? 0) + 10))).toEqual({})
  }, 40_000)
})
