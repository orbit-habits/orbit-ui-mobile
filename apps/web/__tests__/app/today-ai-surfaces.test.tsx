import { createMockHabit, createMockNotification, createMockProactiveItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { ProactiveItem } from '@orbit/shared/types'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render as renderWithoutClient, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToString } from 'react-dom/server'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import type { Profile } from '@orbit/shared/types/profile'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'

function render(ui: React.ReactElement) {
  const client = new QueryClient()
  return renderWithoutClient(ui, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
}

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  animate: vi.fn(
    (_value: unknown, _target: number, _transition?: { duration?: number }) => ({
      stop: vi.fn(),
    }),
  ),
  reducedMotion: false,
  motionSets: [] as number[],
  lastCompletionDate: undefined as string | null | undefined,
  profileReady: true,
  profileError: false,
  checklistProfile: null as Profile | null,
  hasProAccess: true,
  timeZone: 'UTC',
  notifications: [] as NotificationItem[],
  proactiveItem: null as ProactiveItem | null,
  view: {
    isSelectMode: false,
    showCreateModal: false,
    listSurfaceOpen: false,
    data: {
      habitsById: new Map<string, NormalizedHabit>(),
      childrenByParent: new Map<string, string[]>(),
      filters: {},
      hasFetched: true,
      isFetching: false,
      showLoadError: false,
      habitsCount: 1,
    },
    habitListRef: { current: null },
    nav: {
      today: '2026-08-29',
      dateStr: '2026-08-29',
      selectedDate: new Date('2026-08-29T00:00:00'),
      goToNextDay: vi.fn(),
      dateNav: { nextDisabled: false, rowDate: { weekday: '', date: '' } },
    },
    selectedHabitIds: new Set<string>(),
    selection: { handleToggleSelection: vi.fn() },
    setHabitListAllCollapsed: vi.fn(),
    setListSurfaceOpen: vi.fn(),
    setShowCreateModal: vi.fn(),
    showCompleted: false,
    toggleSelectMode: vi.fn(),
  },
}))

vi.mock('@/app/(app)/use-today-page', () => ({ useTodayPage: () => ({ ...mocks.view, activeView: 'today', search: useHabitViewSearch('today') }) }))
vi.mock('@/app/(app)/today-page-view', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/app/(app)/today-page-view')>()),
  TodayHeaderRegion: ({ children }: { children?: React.ReactNode }) => <>{children}<time data-testid="today-date">{mocks.view.nav.today}</time></>,
  TodayOverlays: () => null,
}))
vi.mock('@/components/habits/habit-list', () => ({
  HabitList: () => <div data-testid="today-habit-list" />,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: { days: number }) =>
    values ? `${key}:${values.days}` : key,
}))
vi.mock('@/hooks/use-profile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-profile')>()),
  useProfile: (options?: { initialData?: Profile }) => ({
    profile: options?.initialData ?? mocks.checklistProfile ?? (mocks.profileReady ? { timeZone: mocks.timeZone, lastCompletionDate: mocks.lastCompletionDate, hasCreatedFirstHabit: true, hasProAccess: mocks.hasProAccess, aiSummaryEnabled: false, language: 'en' } : undefined),
    isError: mocks.profileError,
    refetch: vi.fn(),
  }),
}))
vi.mock('@/hooks/use-notifications', () => ({
  useNotifications: () => ({ notifications: mocks.notifications }),
  useMarkNotificationRead: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/hooks/use-proactive-item', () => ({
  useProactiveItem: () => ({ item: mocks.proactiveItem, openItem: vi.fn() }),
}))
vi.mock('@/components/ui/orbit-mascot', () => ({ OrbitMascot: () => null, useStateMascotSize: () => 96 }))
vi.mock('@/components/today/today-ai', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/today/today-ai')>()
  return {
    TodayAi: (props: { today: string; isTodaySelected: boolean; suppressed: boolean }) => (
      <>
        <div data-testid="today-ai" data-suppressed={props.suppressed ? 'true' : 'false'} />
        <original.TodayAi {...props} />
      </>
    ),
  }
})
vi.mock('motion/react', async () => {
  const React = await import('react')
  const MotionDiv = ({
    children,
    style: _style,
    ...props
  }: {
    children?: React.ReactNode
    style?: unknown
    [key: string]: unknown
  }) => <div {...props}>{children}</div>

  return {
    animate: mocks.animate,
    m: { div: MotionDiv },
    motion: { div: MotionDiv },
    useMotionValue: (initial: number) => {
      return React.useMemo(() => {
        let value = initial
        return {
          get: () => value,
          set: (next: number) => {
            value = next
            mocks.motionSets.push(next)
          },
        }
      }, [initial])
    },
    useReducedMotion: () => mocks.reducedMotion,
  }
})

describe('web Today Orbit owned surfaces', () => {
  it('asks for the connection, and names no vague error, when Hoje does not load offline', () => {
    mocks.profileReady = false
    mocks.profileError = true
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      render(<TodayPageClient initialToday={mocks.view.nav.today} initialHabits={null} />)
      expect(screen.getByText('offline.description')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'common.retry' })).toBeInTheDocument()
    } finally {
      online.mockRestore()
      mocks.profileReady = true
      mocks.profileError = false
    }
  })

  it('stands Hoje on its own failure page, with a way to try again, when the profile fails to load', () => {
    mocks.profileReady = false
    mocks.profileError = true
    try {
      render(<TodayPageClient initialToday={mocks.view.nav.today} initialHabits={null} />)
      expect(screen.getByText('today.failTitle')).toBeInTheDocument()
      expect(screen.getByText('today.loadError')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'common.retry' })).toBeInTheDocument()
    } finally {
      mocks.profileReady = true
      mocks.profileError = false
    }
  })

  it.each([false, true])('clears the Orbit slot for completion and restores it on undo, proactive=%s', (proactive) => {
    mocks.hasProAccess = false
    mocks.proactiveItem = proactive ? createMockProactiveItem({ text: 'Day complete' }) : null
    const page = render(<TodayPageClient initialToday={mocks.view.nav.today} initialHabits={null} />)
    const line = () => screen.queryByRole(proactive ? 'button' : 'link', { name: proactive ? 'Day complete' : 'summary.guided.freePrompt' })
    expect(line()).toBeInTheDocument()
    const habit = mocks.view.data.habitsById.get('habit-1')!
    mocks.view.data.habitsById = new Map([[habit.id, { ...habit, isLoggedInRange: true }]])
    page.rerender(<TodayPageClient initialToday={mocks.view.nav.today} initialHabits={null} />)
    expect(line()).not.toBeInTheDocument()
    mocks.view.data.habitsById = new Map([[habit.id, habit]])
    page.rerender(<TodayPageClient initialToday={mocks.view.nav.today} initialHabits={null} />)
    expect(line()).toBeInTheDocument()
  })
  it.each(['past day', 'create', 'select', 'list', 'first load', 'load error'])('withholds the reachable daily summary during %s', (state) => {
    mocks.hasProAccess = false
    const page = render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.getByRole('link', { name: 'summary.guided.freePrompt' })).toBeInTheDocument()
    if (state === 'past day') mocks.view.nav.dateStr = '2026-08-28'
    mocks.view.showCreateModal = state === 'create'
    mocks.view.isSelectMode = state === 'select'
    mocks.view.listSurfaceOpen = state === 'list'
    mocks.view.data.hasFetched = state !== 'first load' && state !== 'load error'
    mocks.view.data.isFetching = state === 'first load'
    mocks.view.data.showLoadError = state === 'load error'
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.queryByRole('link', { name: 'summary.guided.freePrompt' })).not.toBeInTheDocument()
  })

  it('gives the unread check-in the only insight slot ahead of the free summary', () => {
    mocks.hasProAccess = false
    mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
    render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.queryByText('summary.guided.freePrompt')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check in' })).toBeInTheDocument()
  })

  beforeEach(() => {
    mocks.view.isSelectMode = false
    mocks.view.showCreateModal = false
    mocks.view.listSurfaceOpen = false
    mocks.view.data.isFetching = false
    mocks.view.data.hasFetched = true
    mocks.view.data.showLoadError = false
    mocks.view.data.habitsCount = 1
    mocks.view.data.habitsById = new Map([['habit-1', createMockHabit({ id: 'habit-1', scheduledDates: ['2026-08-29'] })]])
    mocks.lastCompletionDate = undefined
    mocks.hasProAccess = true
    mocks.profileReady = true
    mocks.checklistProfile = null
    mocks.timeZone = 'UTC'
    mocks.notifications = []
    mocks.proactiveItem = null
    mocks.view.nav.today = '2026-08-29'
    mocks.view.nav.dateStr = '2026-08-29'
    mocks.animate.mockClear()
    mocks.reducedMotion = false
    mocks.motionSets.length = 0
  })

  it('clears the line when current returns no item after the owning Today date rolls over', () => {
    mocks.timeZone = 'America/Sao_Paulo'
    mocks.notifications = [createMockNotification({ url: '/chat', body: 'Check in', createdAtUtc: '2026-08-30T02:59:00Z' })]
    mocks.proactiveItem = createMockProactiveItem({ text: 'Check in', localDate: '2026-08-29' })
    const page = render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.getByRole('button', { name: 'Check in' })).toBeInTheDocument()

    mocks.view.nav.today = '2026-08-30'
    mocks.view.nav.dateStr = '2026-08-30'
    mocks.proactiveItem = null
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument()
    expect(mocks.notifications[0]?.isRead).toBe(false)
  })

  it('withholds Today actions until the account day is known', () => {
    mocks.profileReady = false
    const page = render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.queryByTestId('today-habit-list')).not.toBeInTheDocument()
    mocks.hasProAccess = true
    mocks.profileReady = true
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.getByTestId('today-habit-list')).toBeInTheDocument()
  })

  it('renders Today content in server markup when the account profile is preloaded', () => {
    mocks.profileReady = false

    const markup = renderToString(
      <QueryClientProvider client={new QueryClient()}>
        <TodayPageClient
          initialToday="2026-08-29"
          initialHabits={null}
          initialProfile={profileFixture}
        />
      </QueryClientProvider>,
    )

    expect(markup).toContain('data-testid="today-habit-list"')
  })

  it('drops the preloaded profile after the account changes', () => {
    mocks.profileReady = false
    render(
      <TodayPageClient
        initialToday="2026-08-29"
        initialHabits={null}
        initialProfile={profileFixture}
      />,
    )
    expect(screen.getByTestId('today-habit-list')).toBeInTheDocument()

    act(() => advanceAccountGeneration())

    expect(screen.queryByTestId('today-habit-list')).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
  })

  it('stands down while the create surface is open', () => {
    const page = render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    expect(screen.getByTestId('today-ai')).toHaveAttribute('data-suppressed', 'false')

    mocks.view.showCreateModal = true
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    expect(screen.getByTestId('today-ai')).toHaveAttribute('data-suppressed', 'true')
  })

  it('keeps the same proactive line mounted throughout a habits refetch', () => {
    mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
    const page = render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)
    const line = screen.getByRole('button', { name: 'Check in' })

    mocks.view.data.isFetching = true
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    expect(screen.getByRole('button', { name: 'Check in' })).toBe(line)

    mocks.view.data.isFetching = false
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    expect(screen.getByRole('button', { name: 'Check in' })).toBe(line)
  })

  it.each(['first load', 'load error', 'select mode', 'list surface'])(
    'withholds the proactive line during %s', (state) => {
      mocks.proactiveItem = createMockProactiveItem({ text: 'Check in' })
      mocks.view.data.hasFetched = state !== 'first load' && state !== 'load error'
      mocks.view.data.isFetching = state === 'first load'
      mocks.view.data.showLoadError = state === 'load error'
      mocks.view.isSelectMode = state === 'select mode'
      mocks.view.listSurfaceOpen = state === 'list surface'

      render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

      expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument()
    },
  )

  it.each([
    ['2026-08-26', true],
    [null, false],
    [undefined, false],
  ])('shows the return screen with habits only for a qualifying completion: %s', (lastCompletionDate, visible) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
    mocks.push.mockClear()
    mocks.lastCompletionDate = lastCompletionDate
    useUIPreferencesReadiness.setState({ ready: true })
    useUIStore.setState({ returnAnsweredOn: '' })

    render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    if (visible) {
      expect(screen.getByText('todayAi.returningElapsed:3', { exact: false })).toBeInTheDocument()
      expect(screen.queryByTestId('today-habit-list')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'today.return.seeProgress' }))
      expect(mocks.push).toHaveBeenCalledWith('/progress')
      fireEvent.click(screen.getByRole('button', { name: 'today.return.seeDay' }))
      expect(screen.getByTestId('today-habit-list')).toBeInTheDocument()
    } else {
      expect(screen.queryByRole('button', { name: 'today.return.seeProgress' })).not.toBeInTheDocument()
    }
    vi.useRealTimers()
  })

  it.each([
    ['2026-08-26', true],
    [null, false],
    [undefined, false],
  ])('shows the returning line with zero habits only for a qualifying completion: %s', (lastCompletionDate, visible) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
    mocks.view.data.habitsCount = 0
    mocks.view.data.habitsById = new Map()
    mocks.lastCompletionDate = lastCompletionDate

    render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    if (visible) {
      expect(screen.getByText('todayAi.guided.returning', { exact: false })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'todayAi.guided.returning' })).toHaveAttribute('href', '/progress')
    } else {
      expect(screen.queryByText('todayAi.guided.returning', { exact: false })).not.toBeInTheDocument()
    }
    vi.useRealTimers()
  })

  it('renders the real panel and moves nothing when the habits refetch', () => {
    const page = render(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    expect(screen.getByTestId('today-habit-list')).toBeInTheDocument()
    expect(screen.queryByTestId('today-refetch-motion')).toBeNull()

    mocks.animate.mockClear()
    mocks.motionSets.length = 0
    mocks.view.data.isFetching = true
    page.rerender(<TodayPageClient initialToday="2026-08-29" initialHabits={null} />)

    expect(screen.getByTestId('today-habit-list')).toBeInTheDocument()
    expect(mocks.animate).not.toHaveBeenCalled()
    expect(mocks.motionSets).toEqual([])
  })
})
