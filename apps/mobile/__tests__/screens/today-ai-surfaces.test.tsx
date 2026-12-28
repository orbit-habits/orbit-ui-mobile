import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockHabit, createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import type { ProactiveItem } from '@orbit/shared/types/proactive'
import React from 'react'
import { measureSafeArea, type GeometryTree } from '../support/safe-area-geometry'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import en from '@orbit/shared/i18n/en.json'
import { testI18n } from '@/__tests__/support/i18n'
import TodayScreen from '@/app/(tabs)/index'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen } from '@/components/kit/screens'
vi.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))
vi.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({ requestFirstUsePermission: vi.fn(async () => {}) }) }))

const mocks = vi.hoisted(() => ({
  online: true,
  habit: { id: 'habit-1', parentId: null, title: 'Walk' } as NormalizedHabit,
  habitListProps: null as Record<string, unknown> | null,
  routerPush: vi.fn(),
  lastCompletionDate: undefined as string | null | undefined,
  noHabits: false,
  accountHabits: undefined as number | undefined,
  hasData: true,
  isFetching: false,
  isError: false,
  geometry: false,
  profileReady: true,
  profileError: false,
  hasProAccess: true,
  timeZone: 'UTC',
  today: '2026-08-29',
  selectedDay: null as string | null,
  proactiveItem: null as ProactiveItem | null,
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(() => Promise.resolve(null)),
    setItem: vi.fn(() => Promise.resolve()),
    removeItem: vi.fn(() => Promise.resolve()),
  },
}))
vi.mock('expo-router', () => ({
  useRouter: () => ({ push: mocks.routerPush }),
  usePathname: () => '/',
  useLocalSearchParams: () => ({}),
  useFocusEffect: (callback: () => void | (() => void)) => {
    React.useEffect(callback, [callback])
  },
}))
vi.mock('react-i18next', async () => {
  const { testI18n } = await import('@/__tests__/support/i18n')
  return { useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }) }
})
vi.mock('@orbit/shared/utils', async (importOriginal) => ({
  ...await importOriginal<typeof import('@orbit/shared/utils')>(),
  parseShowGeneralOnTodayPreference: () => false,
}))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profileReady ? { timeZone: mocks.timeZone, lastCompletionDate: mocks.lastCompletionDate, hasProAccess: mocks.hasProAccess, aiSummaryEnabled: false, language: 'en' } : undefined, isError: mocks.profileError, refetch: vi.fn() }),
}))
vi.mock('@/hooks/use-proactive-item', () => ({
  useProactiveItem: () => ({ item: mocks.proactiveItem, openItem: vi.fn() }),
}))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('@/hooks/use-summary', () => ({ useSummary: vi.fn() }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/components/ui/orbit-mascot', () => ({ OrbitMascot: () => null, useStateMascotSize: () => 96 }))

vi.mock('@/hooks/use-habit-queries', () => {

return {
  useHabitCountLoaded: () => ({ count: mocks.accountHabits ?? (mocks.noHabits ? 0 : 1), isLoaded: true }),
  useHabits: () => ({
    data: mocks.hasData ? { habitsById: mocks.noHabits ? new Map() : new Map([[mocks.habit.id, mocks.habit]]), childrenByParent: new Map() } : undefined,
    isLoading: !mocks.hasData && mocks.isFetching,
    isFetching: mocks.isFetching,
    isError: mocks.isError,
    refetch: vi.fn(),
  }) }
})
vi.mock('@/components/habit-list', () => ({
  HabitList: React.forwardRef((props: Record<string, unknown>, _ref) => {
    mocks.habitListProps = props
    return React.createElement(
      React.Fragment,
      null,
      React.createElement('HabitList', { testID: 'today-list-surface', style: { height: 68 } }),
    )
  }),
}))
vi.mock('@/components/habits/selection-tray', () => ({ SelectionTray: () => null }))
vi.mock('@/components/shell/shell-header-slot', () => ({ useShellHeaderSlot: () => true }))
vi.mock('@/components/today/today-modals', () => ({ TodayModals: () => null }))
vi.mock('@/components/today/today-ai', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/today/today-ai')>()
  return {
    TodayAi: (props: { today: string; isTodaySelected: boolean; suppressed: boolean }) =>
      React.createElement(React.Fragment, null,
        React.createElement('TodayAiMock', { suppressed: props.suppressed, style: { display: 'none' } }),
        React.createElement(original.TodayAi, props),
      ),
  }
})
vi.mock('@/app/(tabs)/use-today-motion', () => ({
  useTodayMotion: () => ({
    dayAnimatedStyle: {},
    bulkBarAnimatedStyle: {},
    renderBulkActionBar: false,
  }),
}))
vi.mock('@/components/shell/shell-composer-slot', () => ({ useShellComposerSlot: () => {} }))
vi.mock('@/lib/theme', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/theme')>(),
  createTokensV2: () => ({ bg: '#111111', fg1: '#ffffff', fg2: '#eeeeee', fg3: '#aaaaaa' }),
}))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }),
}))
vi.mock('@/app/(tabs)/use-today-date', () => ({
  useCurrentDate: () => mocks.today,
  useTodayDate: () => ({
    dateStr: mocks.selectedDay ?? mocks.today,
    today: mocks.today,
    selectedDate: new Date('2026-08-29T12:00:00Z'),
    dayName: 'Saturday',
    numericDate: '29', rowDate: { weekday: '', date: '29' },
    nextDisabled: true,
    goToPreviousDay: vi.fn(),
    goToToday: vi.fn(),
    goToNextDay: vi.fn(),
  }),
}))
vi.mock('@/app/(tabs)/use-today-selection', () => ({
  useTodaySelection: () => ({
    selectedCount: 0,
    allSelected: false,
    handleSelectAll: vi.fn(),
    handleDeselectAll: vi.fn(),
    handleOpenBulkLog: vi.fn(),
    handleOpenBulkSkip: vi.fn(),
    handleOpenBulkDelete: vi.fn(),
    clearSelection: vi.fn(),
    handleToggleSelectMode: vi.fn(),
  }),
}))

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

const mountedTrees: { unmount: () => void }[] = []
const testClient = new QueryClient()
const inClient = (node: React.ReactElement) => <QueryClientProvider client={testClient}>{node}</QueryClientProvider>

function createTestTree(node: React.ReactElement) {
  const tree = TestRenderer.create(inClient(node))
  mountedTrees.push(tree)
  return tree
}
afterEach(async () => {
  await TestRenderer.act(() => { for (const tree of mountedTrees.splice(0)) tree.unmount() })
})

function isSuppressed(tree: ReturnType<typeof TestRenderer.create>): boolean {
  const ai = tree.root.findAll((node) => String(node.type) === 'TodayAiMock')[0]
  if (!ai) throw new Error('Today Orbit did not render')
  return ai.props.suppressed === true
}

describe('mobile Today Orbit owned surfaces', () => {
  it('asks for the connection, and names no vague error, when Hoje does not load offline', async () => {
    Object.assign(mocks, { profileReady: false, profileError: true, online: false })
    let tree!: ReturnType<typeof TestRenderer.create>
    try {
      await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
      expect(JSON.stringify(tree.toJSON())).toContain(en.offline.description)
    } finally {
      Object.assign(mocks, { profileReady: true, profileError: false, online: true })
      await TestRenderer.act(() => tree.unmount())
    }
  })

  it('stands the stopped Orbit with the load error over the whole of Hoje when the profile fails to load', async () => {
    mocks.profileReady = false
    mocks.profileError = true
    let tree!: ReturnType<typeof TestRenderer.create>
    try {
      await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
      expect(tree.root.findAllByType(MomentScreen)[0]?.props).toMatchObject({ title: en.today.failTitle, line: en.today.loadError })
    } finally {
      mocks.profileReady = true
      mocks.profileError = false
      await TestRenderer.act(() => tree.unmount())
    }
  })
  it.each([false, true])('clears the Orbit slot for completion and restores it on undo, proactive=%s', async (proactive) => {
    mocks.hasProAccess = false
    mocks.proactiveItem = proactive ? createMockProactiveItem({ text: 'Day complete' }) : null
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    const line = () => tree.root.findAll(node => node.props.accessibilityLabel === (proactive ? 'Day complete' : en.summary.guided.freePrompt))
    try {
      expect(line().length).toBeGreaterThan(0)
      const habit = mocks.habit
      mocks.habit = { ...habit, isLoggedInRange: true }
      await TestRenderer.act(() => { tree.update(inClient(<TodayScreen />)) })
      expect(line()).toHaveLength(0)
      mocks.habit = habit
      await TestRenderer.act(() => { tree.update(inClient(<TodayScreen />)) })
      expect(line().length).toBeGreaterThan(0)
    } finally { await TestRenderer.act(() => tree.unmount()) }
  })
  it.each(['past day', 'create', 'edit', 'select', 'list', 'first load', 'load error'])('withholds the reachable daily summary during %s', async (state) => {
    mocks.hasProAccess = false
    let tree!: GeometryTree
    await TestRenderer.act(() => { tree = TestRenderer.create(inClient(<TodayScreen />)) })
    const upgrade = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === en.summary.guided.freePrompt)
    try {
      expect(upgrade()).toHaveLength(1)
      await TestRenderer.act(() => {
        if (state === 'past day') mocks.selectedDay = '2026-08-28'
        if (state === 'create') (mocks.habitListProps?.onCreatePress as () => void)()
        if (state === 'edit') (mocks.habitListProps?.onEditHabit as (habit: NormalizedHabit) => void)(mocks.habit)
        if (state === 'select') useUIStore.setState({ isSelectMode: true })
        if (state === 'list') (mocks.habitListProps?.onSurfaceOpenChange as (open: boolean) => void)(true)
        mocks.hasData = state !== 'first load' && state !== 'load error'
        mocks.isFetching = state === 'first load'
        mocks.isError = state === 'load error'
        tree.update(inClient(<TodayScreen />))
      })
      expect(upgrade()).toHaveLength(0)
    } finally { await TestRenderer.act(() => tree.unmount()) }
  })

  it('gives the unread check-in the only insight slot ahead of the free summary', async () => {
    mocks.hasProAccess = false
    mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
    let tree!: GeometryTree
    await TestRenderer.act(() => { tree = TestRenderer.create(inClient(<TodayScreen />)) })
    try {
      const upgrade = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === en.summary.guided.freePrompt)
      expect(upgrade).toHaveLength(0)
      expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Check in').length).toBeGreaterThan(0)
    } finally { await TestRenderer.act(() => tree.unmount()) }
  })

  it.each([320, 412, 840, 1352].flatMap((width) => [1, 2].map((fontScale) => ({ width, fontScale }))))(
    'keeps the one Orbit line visible, 44 high, inside the margin and clear of the list at $width and $fontScale text scale', async ({ width, fontScale }) => {
      const native = await import('react-native')
      const dimensions = vi.spyOn(native, 'useWindowDimensions').mockReturnValue({ width, height: 915, scale: 1, fontScale })
      mocks.hasProAccess = false
      mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
      let tree!: GeometryTree
      await TestRenderer.act(() => { tree = TestRenderer.create(inClient(<TodayScreen />)) })
      const measure = () => measureSafeArea(tree.toJSON(), (host) => host.props.testID === 'today-ai-slot' ? 'line' : host.props.testID === 'today-list-surface' ? 'list' : undefined, { width, height: 915 })
      const expectSlot = (label: string) => {
        const slots = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'today-ai-slot')
        expect(slots).toHaveLength(1)
        expect(slots[0]!.props.accessibilityLabel).toBe(label)
        const geometry = measure()
        const line = geometry.get('line')!
        expect(line.bottom - line.top).toBeGreaterThanOrEqual(44)
        expect(line.left).toBeGreaterThanOrEqual(0)
        expect(line.left + line.width).toBeLessThanOrEqual(width)
        const list = geometry.get('list')!
        expect(line.top >= list.bottom || line.bottom <= list.top).toBe(true)
      }
      try {
        expectSlot('Check in')
        mocks.proactiveItem = null
        await TestRenderer.act(() => tree.update(inClient(<TodayScreen />)))
        expectSlot(en.summary.guided.freePrompt)
        mocks.hasProAccess = true
        await TestRenderer.act(() => tree.update(inClient(<TodayScreen />)))
        expect(measure().has('line')).toBe(false)
      } finally { await TestRenderer.act(() => tree.unmount()); dimensions.mockRestore() }
    },
  )

  it.each([
    { date: '2026-08-22', boundary: 'lastLoggable' },
    { date: '2026-08-21', boundary: 'readOnly' },
    { date: '2026-08-30', boundary: 'future' },
    { date: '2026-08-28', boundary: null },
    { date: '2026-08-29', boundary: null },
  ] as const)('shows the day boundary sentence that a person reads for $date, above the list and inside the margin', async ({ date, boundary }) => {
    const native = await import('react-native')
    let tree!: GeometryTree
    await TestRenderer.act(() => { tree = TestRenderer.create(inClient(<TodayScreen />)) })
    try {
      await TestRenderer.act(() => {
        mocks.selectedDay = date
        tree.update(inClient(<TodayScreen />))
      })
      const notices = tree.root.findAll((node) => node.type === native.View && node.props.testID === 'capacity-notice')
      expect(notices).toHaveLength(boundary ? 1 : 0)
      if (!boundary) return
      expect(notices[0]!.findAll((node) => node.type === native.Text).map((node) => node.props.children)).toEqual([en.habits.todayBoundary[boundary]])
      const geometry = measureSafeArea(tree.toJSON(), (host) => host.props.testID === 'capacity-notice' ? 'notice' : host.props.testID === 'today-list-surface' ? 'list' : undefined, { width: 412, height: 915 })
      const notice = geometry.get('notice')!
      expect(notice.left).toBeGreaterThanOrEqual(0)
      expect(notice.left + notice.width).toBeLessThanOrEqual(412)
      expect(notice.bottom).toBeLessThanOrEqual(geometry.get('list')!.top)
    } finally { await TestRenderer.act(() => tree.unmount()) }
  })

  beforeEach(() => {
    mocks.habitListProps = null
    mocks.routerPush.mockReset()
    mocks.lastCompletionDate = undefined
    mocks.noHabits = false
    mocks.accountHabits = undefined
    mocks.habit = createMockHabit({ id: 'habit-1', title: 'Walk', scheduledDates: ['2026-08-29'] })
    mocks.hasData = true
    mocks.isFetching = false
    mocks.isError = false
    mocks.geometry = false
    mocks.hasProAccess = true
    mocks.profileReady = true
    mocks.timeZone = 'UTC'
    mocks.today = '2026-08-29'
    mocks.selectedDay = null
    mocks.proactiveItem = null
    useUIStore.setState({
      showCreateModal: false,
      isSelectMode: false,
      selectedHabitIds: new Set(),
    })
  })

  it('clears the line when current returns no item after the owning Today date rolls over', async () => {
    mocks.timeZone = 'America/Sao_Paulo'
    mocks.proactiveItem = createMockProactiveItem({ text: 'Check in', localDate: '2026-08-29' })
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })
    const slots = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'today-ai-slot')
    expect(slots()).toHaveLength(1)

    mocks.today = '2026-08-30'
    mocks.proactiveItem = null
    await TestRenderer.act(() => { tree.update(inClient(<TodayScreen />)) })

    expect(slots()).toHaveLength(0)
  })

  it.each([
    ['create', (props: Record<string, unknown>) => (props.onCreatePress as () => void)()],
    ['edit', (props: Record<string, unknown>) => (props.onEditHabit as (habit: NormalizedHabit) => void)(mocks.habit)],
  ])('stands down while the %s surface is open', async (_surface, openSurface) => {
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })
    expect(isSuppressed(tree)).toBe(false)

    await TestRenderer.act(async () => {
      openSurface(mocks.habitListProps ?? {})
      await Promise.resolve()
    })

    expect(isSuppressed(tree)).toBe(true)
  })

  it('keeps the same proactive line and header geometry throughout a habits refetch', async () => {
    mocks.geometry = true
    mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
    let tree!: GeometryTree
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    const findLine = () => tree.root.findAll((node) => node.props.accessibilityLabel === 'Check in')[0]
    const measure = () => measureSafeArea(tree.toJSON(), (host) => host.props.testID === 'today-date-row'
      ? 'date' : host.props.accessibilityLabel === 'Check in' ? 'line' : undefined)
    const line = findLine()
    expect(line).toBeDefined()
    const resting = measure()
    try {
      mocks.isFetching = true
      await TestRenderer.act(() => { tree.update(inClient(<TodayScreen />)) })

      expect(findLine()).toBe(line)
      expect(measure()).toEqual(resting)

      mocks.isFetching = false
      await TestRenderer.act(() => { tree.update(inClient(<TodayScreen />)) })

      expect(findLine()).toBe(line)
      expect(measure()).toEqual(resting)
    } finally { await TestRenderer.act(() => tree.unmount()) }
  })

  it.each(['first load', 'load error', 'select mode', 'list surface'])(
    'withholds the proactive line during %s', async (state) => {
      mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
      mocks.hasData = state !== 'first load' && state !== 'load error'
      mocks.isFetching = state === 'first load'
      mocks.isError = state === 'load error'
      useUIStore.setState({ isSelectMode: state === 'select mode' })
      let tree!: GeometryTree
      await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
      try {
        if (state === 'list surface') {
          await TestRenderer.act(() => {
            (mocks.habitListProps?.onSurfaceOpenChange as (open: boolean) => void)(true)
          })
        }
        expect(tree.root.findAll((node) => node.props.accessibilityLabel === 'Check in')).toHaveLength(0)
      } finally { await TestRenderer.act(() => tree.unmount()) }
    },
  )

  it.each([
    ['2026-08-26', true],
    [null, false],
    [undefined, false],
  ])('shows the returning screen with its sentence only for a qualifying completion: %s', async (lastCompletionDate, visible) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
    mocks.lastCompletionDate = lastCompletionDate
    useUIPreferencesReadiness.setState({ ready: true })
    useUIStore.setState({ returnAnsweredOn: '' })

    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    const returning = tree.root.findAll((node) =>
      typeof node.type === 'string' && node.props.children === testI18n.t('todayAi.returningElapsed', { days: 3 }),
    )
    expect(returning.length > 0).toBe(visible)
    vi.useRealTimers()
  })

  it('routes detail into the habit flow instead of opening a Today surface', async () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = createTestTree(<TodayScreen />)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      const openDetail = (mocks.habitListProps?.onDetailHabit as (habit: NormalizedHabit) => void)
      openDetail(mocks.habit)
      await Promise.resolve()
    })

    expect(mocks.routerPush).toHaveBeenCalledWith({
      pathname: '/habits/[id]',
      params: { id: 'habit-1', date: '2026-08-29', from: 'today' },
    })
    expect(isSuppressed(tree)).toBe(false)
  })
  it('draws one day skeleton while the profile is pending, announces it once, and mounts no list', async () => {
    mocks.profileReady = false
    mocks.habitListProps = null
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = createTestTree(<TodayScreen />) })
    try {
      expect(tree.root.findAllByType(PageSkeleton)).toHaveLength(1)
      const progressbars = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar')
      expect(progressbars).toHaveLength(1)
      expect(progressbars[0]!.props.accessibilityLabel).toBe(en.profile.loading)
      expect(mocks.habitListProps).toBeNull()
    } finally { await TestRenderer.act(() => tree.unmount()) }
  })
})
