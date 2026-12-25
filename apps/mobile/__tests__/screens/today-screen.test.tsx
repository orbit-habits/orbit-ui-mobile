import React from 'react'
import * as Notifications from 'expo-notifications'
import { Shell412 } from '@/components/shell/shell-412'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { RootScrollProvider } from '@/components/shell/root-scroll-context'
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import {
  canNavigateToNextDay,
  formatAPIDate,
  getAccountDay,
  getTodayBoundary,
  buildAccountScopedStorageKey,
  ONBOARDING_PRO_PENDING_KEY,
} from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import type { HabitsFilter, NormalizedHabit } from '@orbit/shared/types/habit'
import * as Menu from '@/components/ui/dropdown-menu'
import type { MenuProps } from '@orbit/shared/contracts/overlay'
import RootTodayScreen from '@/app/(tabs)/index'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { __setNotificationsModuleForTests, PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'
import { setAccountId } from '@/lib/account-scope'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function TodayScreen() {
  return <PushNotificationsProvider><RootTodayScreen /></PushNotificationsProvider>
}

const mountedTrees: { unmount: () => void }[] = []
function createTestTree(node: React.ReactElement) {
  const tree = TestRenderer.create(node)
  mountedTrees.push(tree)
  return tree
}
afterEach(async () => {
  await TestRenderer.act(() => { for (const tree of mountedTrees.splice(0)) tree.unmount() })
  vi.useRealTimers()
})

it('opens the search page from the search button of the top line', async () => {
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
  const searchButton = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === en.habits.search.title)[0]!
  expect(searchButton.props.accessibilityRole).toBe('button')
  await TestRenderer.act(() => { (searchButton.props.onPress as () => void)() })
  expect(mocks.routerPush).toHaveBeenCalledWith('/search')
  expect(tree.root.findAll((node) => String(node.type) === 'TextInput')).toHaveLength(0)
})

const mocks = vi.hoisted(() => ({
  dayDone: false,
  savedDay: false,
  scrollToOffset: vi.fn(),
  logHabitMutateAsync: vi.fn(),
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  routerNavigate: vi.fn(),
  routerSetParams: vi.fn(),
  realDate: false,
  timeZone: 'UTC',
  routeDate: undefined as string | undefined,
  focusCallback: null as null | (() => void | (() => void)),
  clearSelection: vi.fn(),
  composerEnabled: [] as boolean[],
  astraOwnership: [] as boolean[],
  focusCallbacks: [] as (() => void | (() => void))[],
  onboardingComplete: true,
  profileReady: true,
  checklistProfile: null as Profile | null,
  habitsFailed: false,
  habitsFetching: false,
  plan: 'trial',
  habitFilters: [] as HabitsFilter[],
  date: {
    pinnedDateStr: null as string | null,
    today: '2026-04-08',
    selectedDate: new Date('2026-04-08T00:00:00'),
    dateStr: '2026-04-08',
    dayName: 'Wednesday',
    numericDate: '08/04/2026',
    nextDisabled: false,
    goToPreviousDay: vi.fn(),
    goToToday: vi.fn(),
    goToNextDay: vi.fn(),
  },
}))

const listBoundary = vi.hoisted(() => ({
  unmounts: 0,
  editHabit: (_habit: unknown) => {},
  editedHabit: null as { id: string } | null,
  openBulkDelete: () => {},
  bulkDeleteOpen: false,
}))
function useBulkDeleteQuestion() {
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = React.useState(false)
  listBoundary.openBulkDelete = () => setShowBulkDeleteConfirm(true)
  return { showBulkDeleteConfirm, setShowBulkDeleteConfirm }
}
vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))
vi.mock('@/components/ui/sheet', async () => ({
  ...await import('@/__tests__/support/sheet-double'),
  dismissAllSheets: vi.fn(async () => {}),
}))

vi.mock('@/hooks/use-summary', () => ({ useSummary: vi.fn() }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profileReady ? mocks.checklistProfile ?? { hasCompletedOnboarding: mocks.onboardingComplete, timeZone: mocks.timeZone, plan: mocks.plan, hasProAccess: mocks.plan !== 'free', isTrialActive: mocks.plan === 'trial' } : undefined }),
}))

vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }) }))

vi.mock('expo-router', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: mocks.routerPush, replace: mocks.routerReplace, navigate: mocks.routerNavigate, setParams: mocks.routerSetParams }),
  useLocalSearchParams: () => ({ date: mocks.routeDate }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    mocks.focusCallbacks.push(callback)
    mocks.focusCallback = callback
  },
}))

const asyncStorageState = vi.hoisted(() => ({
  values: new Map<string, string>(),
}))

const pendingHabit = createMockHabit({
  id: 'habit-pending',
  title: 'Exercise',
  isCompleted: false,
})
function loadedHabit() {
  return mocks.dayDone ? createMockHabit({ id: 'habit-done', title: 'Exercise', dueDate: mocks.date.dateStr, scheduledDates: [mocks.date.dateStr], frequencyUnit: null, frequencyQuantity: null, isCompleted: true }) : pendingHabit
}

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn((key: string) => Promise.resolve(asyncStorageState.values.get(key) ?? null)),
    setItem: vi.fn((key: string, value: string) => {
      asyncStorageState.values.set(key, value)
      return Promise.resolve()
    }),
    removeItem: vi.fn((key: string) => {
      asyncStorageState.values.delete(key)
      return Promise.resolve()
    }),
  },
}))

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))

vi.mock('react-i18next', async () => {
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  const translate = (key: string) => {
    let value: unknown = messages
    for (const segment of key.split('.')) {
      if (typeof value !== 'object' || value === null || !(segment in value)) return key
      value = (value as Record<string, unknown>)[segment]
    }
    return typeof value === 'string' ? value : key
  }

  return {
    initReactI18next: { type: '3rdParty', init: () => {} },
    useTranslation: () => ({ t: translate, i18n: { language: 'en' } }),
  }
})



vi.mock('@/hooks/use-habit-queries', () => {

return { EMPTY_HABITS_BY_ID: new Map<string, NormalizedHabit>(),
  useHabitCountLoaded: () => ({ count: 1, isLoaded: true }),
  useHabits: (filters: HabitsFilter) => {
    mocks.habitFilters.push(filters)
    return {
      data: mocks.habitsFailed ? undefined : { habitsById: new Map([[loadedHabit().id, loadedHabit()]]), childrenByParent: new Map() },
      isFetching: mocks.habitsFetching,
      isError: mocks.habitsFailed,
      isSavedDay: mocks.savedDay,
    }
  } }
})

vi.mock('@/components/habit-list', () => ({
  HabitList: React.forwardRef(function MockHabitList(
    props: Record<string, unknown>,
    ref: React.ForwardedRef<unknown>,
  ) {
    React.useEffect(() => () => { listBoundary.unmounts += 1 }, [])
    listBoundary.editHabit = props.onEditHabit as (habit: unknown) => void
    React.useImperativeHandle(ref, () => ({
      scrollToOffset: mocks.scrollToOffset,
      markRecentlyCompleted: vi.fn(),
      checkAndPromptParentLog: vi.fn(),
    }))

    const pressPendingRing = () => {
      const onLogHabit = props.onLogHabit as ((habit: NormalizedHabit) => void) | undefined
      if (onLogHabit) {
        onLogHabit(pendingHabit)
        return
      }

      const selectedDate = props.selectedDate as Date
      void mocks.logHabitMutateAsync({
        habitId: pendingHabit.id,
        date: formatAPIDate(selectedDate),
      })
    }

    return React.createElement(
      React.Fragment,
      null,
      props.listHeader as React.ReactNode,
      React.createElement('HabitListProps', { view: props.view, selectedDate: props.selectedDate, searchQuery: props.searchQuery, showCompleted: props.showCompleted, onScroll: props.onScroll }),
      React.createElement('PendingRing', { onPress: pressPendingRing }),
      props.onSeeUpcoming
        ? React.createElement('UpcomingAction', { onPress: props.onSeeUpcoming })
        : null,
      props.listFooter as React.ReactNode,
    )
  }),
}))

vi.mock('@/components/habits/selection-tray', () => ({
  SelectionTray: () => null,
}))


vi.mock('@/components/today/today-astra', () => ({
  TodayAstra: () => {
    React.useEffect(() => {
      mocks.astraOwnership.push(true)
      return () => {
        mocks.astraOwnership.push(false)
      }
    }, [])
    return React.createElement('TodayAstraOwner')
  },
}))

vi.mock('@/app/(tabs)/use-today-motion', () => ({
  useTodayMotion: () => ({
    dayAnimatedStyle: { transform: [{ translateY: 0 }] },
    bulkBarAnimatedStyle: {},
    renderBulkActionBar: true,
  }),
}))

vi.mock('@/components/today/today-modals', () => ({
  TodayModals: (props: { editHabit: NormalizedHabit | null; showBulkDeleteConfirm: boolean }) => {
    listBoundary.editedHabit = props.editHabit
    listBoundary.bulkDeleteOpen = props.showBulkDeleteConfirm
    return null
  },
}))

vi.mock('@/lib/theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/theme')>()
  return {
    ...actual,
    createTokensV2: () => actual.createTokensV2('orange', 'dark'),
  }
})

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }),
}))

vi.mock('@/app/(tabs)/use-today-date', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/app/(tabs)/use-today-date')>()
  return { useTodayDate: () => mocks.realDate ? original.useTodayDate() : mocks.date }
})

vi.mock('@/app/(tabs)/use-today-selection', () => ({
  useTodaySelection: () => ({
    selectedCount: 0,
    allSelected: false,
    handleSelectAll: vi.fn(),
    handleDeselectAll: vi.fn(),
    handleOpenBulkLog: vi.fn(),
    handleOpenBulkSkip: vi.fn(),
    handleOpenBulkDelete: vi.fn(),
    clearSelection: mocks.clearSelection,
    ...useBulkDeleteQuestion(),
    confirmBulkDelete: vi.fn(),
  }),
}))

vi.mock('@/components/shell/shell-composer-slot', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/shell/shell-composer-slot')>()),
  useShellComposerSlot: (enabled: boolean) => {
    mocks.composerEnabled.push(enabled)
  },
}))

function flattenText(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(flattenText).join('')
  if (typeof node === 'object' && 'children' in node) {
    return flattenText((node as { children?: unknown }).children)
  }
  if (typeof node === 'object' && 'props' in node) {
    return flattenText((node as { props: { children?: unknown } }).props.children)
  }
  return ''
}

async function openTodayMenu(tree: import('react-test-renderer').ReactTestRenderer) {
  const trigger = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === en.habits.listOptions)[0]!
  await TestRenderer.act(() => { (trigger.props.onPress as () => void)() })
}

async function selectTodayMenuItem(tree: import('react-test-renderer').ReactTestRenderer, id: string) {
  const label = todayMenu(tree).items!.find((item) => item.id === id)!.label
  const row = tree.root.findAll((node) => String(node.type) === 'Pressable'
    && ['menuitem', 'checkbox'].includes(node.props.accessibilityRole as string)
    && node.findAll((child) => String(child.type) === 'Text' && child.props.children === label).length > 0)[0]!
  await TestRenderer.act(() => { (row.props.onPress as () => void)() })
}

function todayMenu(tree: import('react-test-renderer').ReactTestRenderer): MenuProps {
  return tree.root.findAll((node) => node.type === Menu.Content)[0]!.props
}

const TODAY_VIEWS = ['today', 'all', 'general'] as const

describe('Hoje date boundaries', () => {
  it.each(['all', 'general'] as const)('removes the stale date when choosing %s', async (activeView) => {
    mocks.date.pinnedDateStr = '2026-04-01'
    let tree!: import('react-test-renderer').ReactTestRenderer & { unmount: () => void }
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    const radio = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tab')[TODAY_VIEWS.indexOf(activeView)]!
    await TestRenderer.act(() => { (radio.props.onPress as () => void)() })
    expect(mocks.routerReplace).toHaveBeenCalledWith('/(tabs)')
    expect(useUIStore.getState().activeView).toBe(activeView)
    await TestRenderer.act(() => tree.unmount())
    mocks.date.pinnedDateStr = null
  })

  it.each(['all', 'general'] as const)('offers the saved %s view above a hidden date pager', async (activeView) => {
    useUIStore.setState({ activeView })
    let tree!: import('react-test-renderer').ReactTestRenderer & { unmount: () => void }
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    const radios = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tab')
    expect(radios).toHaveLength(3)
    expect(radios[TODAY_VIEWS.indexOf(activeView)]?.props.accessibilityState).toMatchObject({ selected: true })
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'today-date-row')).toHaveLength(0)
    const list = tree.root.findAll((node) => String(node.type) === 'HabitListProps')[0]!
    expect(list.props.view).toBe(activeView)
    expect(list.props.selectedDate).toBeUndefined()
    await TestRenderer.act(() => { (radios[0]!.props.onPress as () => void)() })
    expect(useUIStore.getState().activeView).toBe('today')
    await TestRenderer.act(() => tree.unmount())
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.realDate = false
    mocks.focusCallback = null
    mocks.composerEnabled.length = 0
    mocks.astraOwnership.length = 0
    mocks.profileReady = true
    mocks.checklistProfile = null
    mocks.habitsFailed = false
    mocks.dayDone = false
    mocks.savedDay = false
    mocks.date.today = '2026-04-08'
    mocks.habitsFetching = false
    mocks.onboardingComplete = true
    mocks.focusCallbacks.length = 0
    mocks.plan = 'trial'
    mocks.habitFilters.length = 0
    setAccountId(null)
    asyncStorageState.values.clear()
    useUIStore.setState({
      activeView: 'today',
      activeFilters: {},
      isSelectMode: false,
      selectedHabitIds: new Set<string>(),
      showCreateModal: false,
    })
    mocks.date.selectedDate = new Date('2026-04-08T00:00:00')
    mocks.date.pinnedDateStr = null
    mocks.date.dateStr = '2026-04-08'
    mocks.date.nextDisabled = false
  })

  it.each(['today', 'all', 'general'].flatMap((view) => ['/', '/calendar', '/progress', '/profile', '/habit/example'].map((from) => ({ view, from }))))(
    'resets the Android Hoje screen from $from with $view selected, including a second press', async ({ view, from }) => {
      vi.setSystemTime(new Date('2026-09-12T01:30:00Z'))
      const expectedDate = getAccountDay(new Date(), mocks.timeZone)
      expect(expectedDate).toBe('2026-09-12')
      expect(getAccountDay(new Date(), 'America/Sao_Paulo')).toBe('2026-09-11')
      mocks.realDate = true
      mocks.routeDate = '2026-04-01'
      mocks.routerNavigate.mockImplementation(() => { mocks.routeDate = undefined })
      mocks.routerReplace.mockImplementation(() => { mocks.routeDate = undefined })
      mocks.routerSetParams.mockImplementation(() => { mocks.routeDate = undefined })
      listBoundary.unmounts = 0
      let pathname = from
      const surface = () => <RootScrollProvider><TodayScreen /><DestinationTabBar pathname={pathname} /></RootScrollProvider>
      let tree!: ReturnType<typeof TestRenderer.create>
      await TestRenderer.act(() => { tree = createTestTree(surface()) })
      try {
        for (let activation = 0; activation < 2; activation++) {
          if (view !== 'today') {
            const radio = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'tab')[TODAY_VIEWS.indexOf(view as (typeof TODAY_VIEWS)[number])]!
            await TestRenderer.act(() => { (radio.props.onPress as () => void)() })
          }
          const pressable = (label: string) => tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === label)[0]!
          await openTodayMenu(tree)
          await selectTodayMenuItem(tree, 'completed')
          await openTodayMenu(tree)
          await TestRenderer.act(() => { useUIStore.setState({ activeFilters: { frequencyUnit: 'Week' }, isSelectMode: true,
            selectedHabitIds: new Set(['habit']), manuallySelectedIds: new Set(['habit']) }) })
          const list = () => tree.root.findAll((node) => String(node.type) === 'HabitListProps')[0]!
          expect(list().props.showCompleted).toBe(false)
          const tab = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === en.nav.today)[0]!
          await TestRenderer.act(() => { (tab.props.onPress as () => void)() })
          pathname = '/'
          await TestRenderer.act(() => tree.update(surface()))
          expect.soft(listBoundary.unmounts).toBe(0)
          expect.soft(list().props.view).toBe('today')
          const selectedDate = list().props.selectedDate as Date | undefined
          expect.soft(selectedDate && formatAPIDate(selectedDate)).toBe(expectedDate)
          expect.soft(list().props.searchQuery).toBe('')
          expect.soft(list().props.showCompleted).toBe(true)
          expect.soft(tree.root.findAll((node) => String(node.type) === 'TextInput')).toHaveLength(0)
          expect.soft(pressable(en.habits.listOptions).props.accessibilityState).toMatchObject({ expanded: false })
          expect.soft(useUIStore.getState().activeFilters).toEqual({})
          expect.soft(useUIStore.getState().isSelectMode).toBe(false)
          expect.soft(useUIStore.getState().selectedHabitIds.size).toBe(0)
          expect.soft(useUIStore.getState().manuallySelectedIds.size).toBe(0)
          expect.soft(mocks.scrollToOffset).toHaveBeenCalledWith(0, false)
          if (list().props.searchQuery !== '' || list().props.showCompleted !== true) break
        }
      } finally {
        await TestRenderer.act(() => tree.unmount())
        mocks.realDate = false
        mocks.routerNavigate.mockReset()
        mocks.routerReplace.mockReset()
        mocks.routerSetParams.mockReset()
      }
    },
  )

  it('closes the open editor and the bulk delete question on a Hoje tap, with no remount', async () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    listBoundary.unmounts = 0
    await TestRenderer.act(() => { listBoundary.editHabit(pendingHabit) })
    await TestRenderer.act(() => { listBoundary.openBulkDelete() })
    expect(listBoundary.editedHabit).toBe(pendingHabit)
    expect(listBoundary.bulkDeleteOpen).toBe(true)
    await TestRenderer.act(() => { useUIStore.getState().resetToday() })
    expect(listBoundary.editedHabit).toBeNull()
    expect(listBoundary.bulkDeleteOpen).toBe(false)
    expect(listBoundary.unmounts).toBe(0)
    await TestRenderer.act(() => tree.unmount())
  })

  it('applies frequency choices to the day query and retains them across date and screen changes', async () => {
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(<TodayScreen />) })
    for (const unit of ['Day', 'Week', 'Month', 'Year', 'none'] as const) {
      await openTodayMenu(tree)
      await selectTodayMenuItem(tree, 'frequency')
      const frequencies = todayMenu(tree)
      expect(frequencies.title).toBe(en.habits.frequencyFilter)
      expect(frequencies.items).toHaveLength(6)
      await selectTodayMenuItem(tree, unit)
      expect(mocks.habitFilters.at(-1)?.frequencyUnit).toBe(unit)
    }
    mocks.date.dateStr = '2026-04-07'
    await TestRenderer.act(() => { tree.update(<TodayScreen />) })
    expect(mocks.habitFilters.at(-1)).toMatchObject({ dateFrom: '2026-04-07', frequencyUnit: 'none', includeOverdue: false })
    await TestRenderer.act(() => { tree.update(<></>) })
    await TestRenderer.act(() => { tree = TestRenderer.create(<TodayScreen />) })
    expect(mocks.habitFilters.at(-1)?.frequencyUnit).toBe('none')
    await openTodayMenu(tree)
    await selectTodayMenuItem(tree, 'frequency')
    const frequencies = todayMenu(tree)
    expect(frequencies.items?.find((item) => item.id === 'none')?.checked).toBe(true)
    await selectTodayMenuItem(tree, 'all')
    expect(mocks.habitFilters.at(-1)?.frequencyUnit).toBeUndefined()
    await TestRenderer.act(() => { tree.update(<></>) })
  })

  it.each([false, true])('allows clearing the filter after a query error with fetching=%s', async (isFetching) => {
    mocks.habitsFailed = true
    mocks.habitsFetching = isFetching
    useUIStore.getState().setFilters({ frequencyUnit: 'Week' })
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(() => { tree = TestRenderer.create(<TodayScreen />) })
    expect(todayMenu(tree).items?.find((item) => item.id === 'refresh')?.disabled).toBe(isFetching)
    await openTodayMenu(tree)
    await selectTodayMenuItem(tree, 'frequency')
    const frequencies = todayMenu(tree)
    expect(frequencies.items?.every((item) => !item.disabled)).toBe(true)
    await selectTodayMenuItem(tree, 'all')
    expect(mocks.habitFilters.at(-1)?.frequencyUnit).toBeUndefined()
    await TestRenderer.act(() => { tree.update(<></>) })
  })

  describe('first-use notification permission', () => {
    const signedOut = useAuthStore.getState()
    beforeEach(() => {
      __setNotificationsModuleForTests(Notifications)
      useAuthStore.setState({ isAuthenticated: true })
      vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ items: [], max: 5 }))))
    })
    afterEach(() => {
      __setNotificationsModuleForTests(null)
      useAuthStore.setState(signedOut, true)
      vi.unstubAllGlobals()
    })

    async function focusToday({ leaveAtOnce = false } = {}) {
      await TestRenderer.act(async () => {
        const cleanups = mocks.focusCallbacks.map((focus) => focus())
        if (leaveAtOnce) for (const cleanup of cleanups) cleanup?.()
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
    }

    it.each(['loading', 'onboarding', 'left', 'today'])('starts only on loaded and focused Today: %s', async (state) => {
      mocks.profileReady = state !== 'loading'
      mocks.onboardingComplete = state !== 'onboarding'
      await TestRenderer.act(() => { createTestTree(<TodayScreen />) })
      await focusToday({ leaveAtOnce: state === 'left' })
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(state === 'today' ? 1 : 0)
    })

    it('waits until the introduction closes on this device', async () => {
      const accountId = 'introduction-open'
      setAccountId(accountId)
      asyncStorageState.values.set(buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, accountId), '1')
      await TestRenderer.act(async () => { createTestTree(<TodayScreen />); await Promise.resolve() })
      await focusToday()
      expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled()
      await TestRenderer.act(() => setOnboardingProPending(accountId, false))
      await focusToday()
      expect(Notifications.requestPermissionsAsync).toHaveBeenCalledOnce()
    })
  })

  it.each(['trial', 'free', 'pro'])('keeps the plan line off Hoje for a %s account', async (plan) => {
    mocks.plan = plan
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    expect(tree.root.findAll((node) => node.props.testID === 'trial-banner')).toHaveLength(0)
  })

  it('withholds Today actions until the account day is known', async () => {
    mocks.profileReady = false
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    expect(tree.root.findAll((node) => String(node.type) === 'PendingRing')).toHaveLength(0)
    const headings = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'header')
    const progressbar = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar')[0]
    expect(headings).toHaveLength(1)
    expect(progressbar?.findAll((node) => node.props.accessibilityRole === 'header')).toHaveLength(0)
    mocks.profileReady = true
    mocks.plan = 'trial'
    await TestRenderer.act(() => { tree.update(<TodayScreen />) })
    expect(tree.root.findAll((node) => String(node.type) === 'PendingRing')).toHaveLength(1)
  })

  it('loads the preference of each account on Today', async () => {
    setAccountId('account-a')
    asyncStorageState.values.set('orbit_show_general_on_today:account-a', 'false')
    asyncStorageState.values.set('orbit_show_general_on_today:account-b', 'true')
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    expect(mocks.habitFilters.at(-1)?.includeGeneral).toBeUndefined()

    await TestRenderer.act(async () => {
      setAccountId('account-b')
      tree.update(<TodayScreen />)
      await Promise.resolve()
    })

    expect(mocks.habitFilters.at(-1)?.includeGeneral).toBe(true)
  })

  it('keeps seven days back loggable and marks the next day read only', () => {
    expect(getTodayBoundary('2026-04-01', '2026-04-08')).toBe('last-loggable')
    expect(getTodayBoundary('2026-03-31', '2026-04-08')).toBe('read-only')
  })

  it('wraps the list in the date slide alone, with no refetch dim or move', async () => {
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    const motionViews = tree.root.findAll((node) => node.type === Animated.View).filter((node) => {
      const styles = Array.isArray(node.props.style) ? node.props.style : [node.props.style]
      return styles.some((style: unknown) => (
        typeof style === 'object' && style !== null && 'transform' in style
      ))
    })

    expect(motionViews).toHaveLength(1)
  })

  it('registers the selection tray only while Today is focused', async () => {
    useUIStore.setState({
      isSelectMode: true,
      selectedHabitIds: new Set(['habit-pending']),
    })

    await TestRenderer.act(async () => {
      createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    expect(mocks.composerEnabled.at(-1)).toBe(false)
    let blur: void | (() => void)
    await TestRenderer.act(async () => {
      blur = mocks.focusCallback?.()
      await Promise.resolve()
    })
    expect(mocks.composerEnabled.at(-1)).toBe(true)

    await TestRenderer.act(async () => {
      blur?.()
      await Promise.resolve()
    })
    expect(mocks.clearSelection).toHaveBeenCalledTimes(1)
    expect(mocks.composerEnabled.at(-1)).toBe(false)
  })

  it('gives the whole window to the Today column so the dial centres Orbit on a large screen', async () => {
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })
    const contentColumn = tree.root.findAll(
      (node) => node.props.testID === 'today-content-column',
    )[0]
    expect(contentColumn).toBeDefined()
    const column = StyleSheet.flatten(contentColumn?.props.style)
    expect(column).toMatchObject({ flex: 1 })
    expect(column).not.toHaveProperty('maxWidth')
  })

  it('releases the Astra composer and conversation owner when Today blurs', async () => {
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    expect(tree.root.findAll((node) => String(node.type) === 'TodayAstraOwner')).toHaveLength(0)
    let blur: void | (() => void)
    await TestRenderer.act(async () => {
      blur = mocks.focusCallback?.()
      await Promise.resolve()
    })
    expect(tree.root.findAll((node) => String(node.type) === 'TodayAstraOwner')).toHaveLength(1)
    expect(mocks.astraOwnership).toEqual([true])

    await TestRenderer.act(async () => {
      blur?.()
      await Promise.resolve()
    })
    expect(tree.root.findAll((node) => String(node.type) === 'TodayAstraOwner')).toHaveLength(0)
    expect(mocks.astraOwnership).toEqual([true, false])
  })

  it('marks future days without blocking navigation', () => {
    expect(getTodayBoundary('2026-04-09', '2026-04-08')).toBe('future')
  })

  it('stops the forward control at the API horizon', () => {
    expect(canNavigateToNextDay('2026-07-06', '2026-04-08')).toBe(true)
    expect(canNavigateToNextDay('2026-07-07', '2026-04-08')).toBe(false)
  })

  it('renders the resolved read-only boundary notice', async () => {
    mocks.date.selectedDate = new Date('2026-03-31T00:00:00')
    mocks.date.dateStr = '2026-03-31'
    let tree: import('react-test-renderer').ReactTestRenderer

    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    expect(flattenText(tree!.root)).toContain(en.habits.todayBoundary.readOnly)
    expect(en.habits.todayBoundary.readOnly).toBe('Logging stops 7 days back. You can still edit, move and delete here.')
  })

  it('ignores an upgraded showCompleted true payload when rendering Today', async () => {
    asyncStorageState.values.set(
      'orbit-ui-store',
      JSON.stringify({
        state: { activeFilters: {}, activeView: 'today', showCompleted: false },
        version: 4,
      }),
    )
    await useUIStore.persist.rehydrate()
    let tree: import('react-test-renderer').ReactTestRenderer

    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    const habitListProps = tree!.root.findAll(
      (node) => String(node.type) === 'HabitListProps',
    )[0]
    expect(habitListProps?.props.showCompleted).toBe(true)
    expect(useUIStore.getState()).not.toHaveProperty('showCompleted')
  })

  it('persists a pending ring log with the selected date', async () => {
    let tree: import('react-test-renderer').ReactTestRenderer

    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      const pendingRing = tree!.root.findAll((node) => String(node.type) === 'PendingRing')[0]
      const onPress = pendingRing?.props.onPress
      if (typeof onPress !== 'function') throw new Error('Pending ring press handler is missing')
      onPress()
      await Promise.resolve()
    })

    expect(mocks.logHabitMutateAsync).toHaveBeenCalledOnce()
    expect(mocks.logHabitMutateAsync).toHaveBeenCalledWith({
      habitId: 'habit-pending',
      date: '2026-04-08',
    })
  })

  const buttonOf = (tree: import('react-test-renderer').ReactTestRenderer, label: string) => tree.root.findAll((node) => typeof node.props.onClick === 'function' && node.props.children === label)[0]
  const momentShown = (tree: import('react-test-renderer').ReactTestRenderer) => tree.root.findAll((node) => String(node.type) === 'HabitListProps').length === 0

  it('neither finishes nor counts the saved day before the list with the overdue habits is there', async () => {
    mocks.dayDone = true
    mocks.savedDay = true
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => { tree = createTestTree(<TodayScreen />); await Promise.resolve() })
    expect(momentShown(tree)).toBe(false)
    expect(flattenText(tree.toJSON())).not.toContain(en.habits.rowProgress)
    mocks.savedDay = false
    mocks.dayDone = false
    await TestRenderer.act(() => { tree.update(<TodayScreen />) })
    expect(flattenText(tree.toJSON())).toContain(en.habits.rowProgress)
    mocks.dayDone = true
    await TestRenderer.act(() => { tree.update(<TodayScreen />) })
    expect(momentShown(tree)).toBe(true)
  })

  it('omits the way to the next day on the moment of the finished day at the instance horizon', async () => {
    mocks.dayDone = true
    mocks.date.selectedDate = new Date('2026-07-07T00:00:00')
    mocks.date.dateStr = '2026-07-07'
    mocks.date.today = '2026-07-07'
    mocks.date.nextDisabled = true
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => { tree = createTestTree(<TodayScreen />); await Promise.resolve() })
    expect(momentShown(tree)).toBe(true)
    expect(buttonOf(tree, en.habits.seeUpcoming)).toBeUndefined()
    expect(buttonOf(tree, en.today.return.seeDay)).toBeDefined()
    expect(mocks.date.goToNextDay).not.toHaveBeenCalled()
  })

  it('does not announce the finished day while a frequency filter shows only a subset of it', async () => {
    mocks.dayDone = true
    mocks.date.selectedDate = new Date('2026-07-06T00:00:00')
    mocks.date.dateStr = '2026-07-06'
    mocks.date.today = '2026-07-06'
    useUIStore.getState().setFilters({ frequencyUnit: 'Month' })
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => { tree = createTestTree(<TodayScreen />); await Promise.resolve() })
    expect(momentShown(tree)).toBe(false)
    expect(buttonOf(tree, en.habits.seeUpcoming)).toBeUndefined()
  })

  it('keeps the way to the next day on the moment of the finished day below the instance horizon', async () => {
    mocks.dayDone = true
    mocks.date.selectedDate = new Date('2026-07-06T00:00:00')
    mocks.date.dateStr = '2026-07-06'
    mocks.date.today = '2026-07-06'
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => { tree = createTestTree(<TodayScreen />); await Promise.resolve() })
    await TestRenderer.act(() => { (buttonOf(tree, en.habits.seeUpcoming)!.props.onClick as () => void)() })
    expect(mocks.date.goToNextDay).toHaveBeenCalledOnce()
  })

  it('gives the scene slot of the finished day the party act of Orbit, with its words and its options', async () => {
    mocks.dayDone = true
    mocks.date.selectedDate = new Date('2026-07-06T00:00:00')
    mocks.date.dateStr = '2026-07-06'
    mocks.date.today = '2026-07-06'
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => { tree = createTestTree(<TodayScreen />); await Promise.resolve() })
    expect(momentShown(tree)).toBe(true)
    const slots = tree.root.findAll((node) => typeof node.props.scene === 'object' && node.props.scene !== null && 'act' in node.props.scene)
    expect(slots.length).toBeGreaterThan(0)
    for (const slot of slots) {
      expect(slot.props.scene).toEqual({ act: 'system', options: { party: true, size: 1.4 } })
      expect(slot.props.talk).toBe(true)
    }
    const texts = tree.root.findAll((node) => typeof node.props.children === 'string').map((node) => node.props.children)
    expect(texts).toContain(en.today.done.title)
    expect(texts).toContain(en.habits.allDoneHint)
  })

  it('opens the dial from the quiet way of the finished day, and brings the moment back at the next finish after an undo', async () => {
    mocks.dayDone = true
    mocks.date.selectedDate = new Date('2026-07-06T00:00:00')
    mocks.date.dateStr = '2026-07-06'
    mocks.date.today = '2026-07-06'
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(async () => { tree = createTestTree(<TodayScreen />); await Promise.resolve() })
    expect(momentShown(tree)).toBe(true)
    await TestRenderer.act(() => { (buttonOf(tree, en.today.return.seeDay)!.props.onClick as () => void)() })
    expect(momentShown(tree)).toBe(false)
    mocks.dayDone = false
    await TestRenderer.act(() => { tree.update(<TodayScreen />) })
    expect(momentShown(tree)).toBe(false)
    mocks.dayDone = true
    await TestRenderer.act(() => { tree.update(<TodayScreen />) })
    expect(momentShown(tree)).toBe(true)
  })

  it('shows the Hoje pill only beyond a viewport while scrolling up, and both entries return to the top', async () => {
    let tree!: import('react-test-renderer').ReactTestRenderer
    await TestRenderer.act(() => { tree = createTestTree(<Shell412 tabBar={<DestinationTabBar pathname="/" />}><TodayScreen /></Shell412>) })
    let blur: void | (() => void)
    await TestRenderer.act(() => { blur = mocks.focusCallback?.() })
    let accessibilityTarget: unknown = null
    const focusEvent = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation((handle, eventType) => {
      if (eventType === 'focus') accessibilityTarget = handle
    })
    const selectedDate = mocks.date.dateStr
    const column = tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'today-content-column')[0]!
    await TestRenderer.act(() => (column.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 500 } } }))
    const scroll = async (offset: number) => TestRenderer.act(() => (tree.root.findAll((node) => String(node.type) === 'HabitListProps')[0]!.props.onScroll as (offset: number) => void)(offset))
    const pills = () => tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityLabel === en.common.backToTop)
    await scroll(900)
    expect(pills()).toHaveLength(0)
    await scroll(700)
    expect(pills()).toHaveLength(1)
    expect(pills()[0]!.props.accessibilityLabel).toBe(en.common.backToTop)
    accessibilityTarget = { __nativeTag: pills()[0]!.props.__nativeTag }
    expect(accessibilityTarget).toEqual({ __nativeTag: pills()[0]!.props.__nativeTag })
    await TestRenderer.act(() => (pills()[0]!.props.onPress as () => void)())
    const heading = tree.root.findAll((node) => String(node.type) === 'Text' && node.props.accessibilityRole === 'header' && node.props.children === en.nav.today)[0]!
    expect(accessibilityTarget).toMatchObject({ __nativeTag: heading.props.__nativeTag })
    expect(focusEvent).toHaveBeenCalledOnce()
    expect(mocks.scrollToOffset).toHaveBeenCalledWith(0, false)
    expect(pills()).toHaveLength(0)
    await scroll(900)
    await scroll(600)
    expect(pills()).toHaveLength(1)
    await scroll(0)
    expect(pills()).toHaveLength(0)
    await scroll(400)
    await scroll(300)
    expect(pills()).toHaveLength(0)
    await scroll(900)
    await scroll(600)
    const focusCallbackCount = mocks.focusCallbacks.length
    await TestRenderer.act(() => { (tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.testID === 'tab-hoje-current')[0]!.props.onPress as () => void)() })
    expect(mocks.scrollToOffset).toHaveBeenCalledTimes(2)
    expect(mocks.date.dateStr).toBe(selectedDate)
    expect(mocks.date.goToToday).not.toHaveBeenCalled()
    expect(pills()).toHaveLength(0)
    await TestRenderer.act(() => {
      const cleanups = mocks.focusCallbacks.slice(focusCallbackCount).map((focus) => focus())
      blur = () => { for (const cleanup of cleanups) cleanup?.() }
      const resetColumn = tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'today-content-column')[0]!
      ;(resetColumn.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 500 } } })
    })
    await scroll(900)
    await scroll(600)
    expect(pills()).toHaveLength(1)
    await TestRenderer.act(() => { if (blur) blur() })
    expect(pills()).toHaveLength(0)
    await TestRenderer.act(() => tree.update(<></>))
  })

})
