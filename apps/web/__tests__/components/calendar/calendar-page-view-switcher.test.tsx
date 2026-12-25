import { afterEach, describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import React from 'react'
import { pressRadioKey } from '@/__tests__/support/radio-key'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { motionDurations, motionLayerTiming } from '@orbit/shared/theme'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import type { CalendarMonthResponse } from '@orbit/shared/types/habit'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createHermeticFixtureRequest } from '@/test-support/hermetic/fixture-request'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { expectSmallSheetActions } from '@/__tests__/support/sheet-slots'
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useNotificationInbox: () => ({ visibleUnreadCount: 0 }), useVisibleUnreadCount: () => 0 }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null }))
vi.mock('@/hooks/use-keyboard-shortcuts', () => ({ useKeyboardShortcuts: () => {} }))
const heldQueries = vi.hoisted((): { enabled: boolean; realDayDetail: boolean; profileRequest: Promise<Profile> | null; calendarRequest: Promise<CalendarMonthResponse> | null; calendarResponse: unknown } => ({ enabled: false, realDayDetail: false, profileRequest: null, calendarRequest: null, calendarResponse: undefined }))
vi.mock('@/lib/throttle-fetch', () => ({ fetchWithThrottle: async () => new Response(JSON.stringify(await (heldQueries.calendarRequest ?? heldQueries.calendarResponse))) }))
vi.mock('@/lib/api-fetch', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/api-fetch')>(), fetchJson: () => heldQueries.profileRequest }))
vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ syncThemeFromProfile: () => {}, detectAndSaveThemeIfNeeded: () => {} }) }))
const toastError = vi.hoisted(() => vi.fn())
const toastSuccess = vi.hoisted(() => vi.fn())
import { clearAppNavigationHistory, readAppNavigationHistory } from '@/lib/app-navigation-history'
import { NavigationHistoryTracker } from '@/components/navigation/navigation-history-tracker'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useBackLabel } from '@/hooks/use-back-label'
import { useRouter } from 'next/navigation'
import { getBackLabel } from '@orbit/shared/utils/back-label'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import {
  buildCalendarMonthModel,
  formatAPIDate,
  formatAPIDateInTimeZone,
} from '@orbit/shared/utils'
import type { CalendarSyncEvent } from '@orbit/shared'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarAutoSyncState } from '@orbit/shared/types/calendar'

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)
beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => { vi.useRealTimers(); Reflect.deleteProperty(navigator, 'onLine') })

const MOCK_ACCOUNT_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

function getMockAccountDateKey(): string {
  return formatAPIDateInTimeZone(new Date(), MOCK_ACCOUNT_TIME_ZONE)
}

let calendarLocale = 'en'
let isWideDesktopValue = false
const wideShellSubscribers = new Set<() => void>()
let calendarRouteSearch = ''
let calendarRoutePath = '/calendar'
const routeListeners = new Set<() => void>()
const routerBack = vi.fn()
let calendarGridSelectionDate = '2026-01-05'
const calendarGridProps: Record<string, unknown> & {
  currentMonth?: Date
  dayMap?: Map<string, CalendarDayEntry[]>
  selectedDateStr?: string | null
  todayKey?: string
} = {}
const calendarStatsProps: Record<string, unknown> = {}
let autoSyncState: CalendarAutoSyncState = {
  enabled: true,
  status: 'Idle',
  lastSyncedAt: '2026-09-12T09:12:00Z',
  hasGoogleConnection: true,
}
let autoSyncQueryOptions: {
  enabled?: boolean
  initialData?: CalendarAutoSyncState
} | undefined
const setAutoSync = vi.fn(async ({ enabled }: { enabled: boolean }) => {
  autoSyncState = { ...autoSyncState, enabled }
})
const monthQueryState: {
  dayMap: Map<string, CalendarDayEntry[]>
  error: string | null
  isLoading: boolean
  isFetching: boolean
  refresh: ReturnType<typeof vi.fn>
} = {
  dayMap: new Map(),
  error: null,
  isLoading: false,
  isFetching: false,
  refresh: vi.fn(),
}
const profileQueryState: {
  profile: {
    weekStartDay: number
    timeZone: string | null
    hasProAccess: boolean
    hasGoogleConnection?: boolean
    googleCalendarAutoSyncEnabled?: boolean
    googleCalendarAutoSyncStatus?: 'Idle' | 'ReconnectRequired' | 'TransientError'
    googleCalendarLastSyncedAt?: string | null
  } | undefined
  error: Error | null
  refetch: ReturnType<typeof vi.fn>
} = {
  profile: { weekStartDay: 1, timeZone: MOCK_ACCOUNT_TIME_ZONE, hasProAccess: false },
  error: null,
  refetch: vi.fn(),
}
const calendarDataCalls = vi.fn()
const logHabitMutateAsync = vi.fn(async () => {})
const routerPush = vi.fn()
const routerReplace = vi.fn()
const calendarDayDetailProps: {
  dateStr?: string | null
  loadingLabel?: string
  calendarEvents?: CalendarSyncEvent[]
  autoSyncState?: CalendarAutoSyncState
  calendarEventsState?: string
  onRetryCalendarEvents?: () => void
  onReconnectCalendarEvents?: () => void
  onOpenEvents?: () => void
  onOpenHabit?: (title: string) => void
  onViewPro?: () => void
  loggable?: boolean
  onEntryChange?: (entry: CalendarDayEntry, checked: boolean) => Promise<void>
  onCalendarAutoSyncChange?: (enabled: boolean) => Promise<void>
  onShowRecurringChange?: (value: boolean) => void
  showRecurring?: boolean
} = {}
const calendarEventsQueryState: {
  data: { status: 'connected'; events: CalendarSyncEvent[] } | { status: 'not-connected' } | undefined
  isPending: boolean
  error: Error | null
  refetch: ReturnType<typeof vi.fn>
} = {
  data: { status: 'connected', events: [] },
  isPending: false,
  error: null,
  refetch: vi.fn(),
}
let calendarEventsEnabled: boolean | undefined
let calendarEventsTimeZone: string | null | undefined
const agendaViewProps: {
  dayMap?: ReadonlyMap<string, CalendarDayEntry[]>
} = {}
let rangeLoading = false
let rangeFetching = false
let rangeDayMap = new Map<string, CalendarDayEntry[]>()
const calendarRangeViewProps: { current: Record<string, unknown> | null } = { current: null }

vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: toastError, showSuccess: toastSuccess }) }))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { start: string; end: string }) => key === 'calendar.range.label'
    ? (calendarLocale === 'pt-BR' ? ptBR : en).calendar.range.label.replace('{start}', values!.start).replace('{end}', values!.end)
    : key,
  useLocale: () => calendarLocale,
}))

vi.mock('@/hooks/use-is-desktop', () => ({
  useIsWideDesktop: () => React.useSyncExternalStore((notify) => {
    wideShellSubscribers.add(notify)
    return () => { wideShellSubscribers.delete(notify) }
  }, () => isWideDesktopValue, () => false),
}))

vi.mock('@/hooks/use-calendar-data', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-calendar-data')>()
  return ({
  useCalendarData: (month: Date) => {
    if (heldQueries.enabled) return actual.useCalendarData(month)
    calendarDataCalls(month)
    return ({
    dayMap: monthQueryState.dayMap,
    isLoading: monthQueryState.isLoading,
    isFetching: monthQueryState.isFetching,
    error: monthQueryState.error,
    refresh: monthQueryState.refresh,
    })
  },
  useCalendarRange: (...args: Parameters<typeof actual.useCalendarRange>) => heldQueries.enabled ? actual.useCalendarRange(...args) : ({
    dayMap: rangeDayMap,
    isLoading: rangeLoading,
    isFetching: rangeFetching,
    error: null,
    refresh: vi.fn(),
  }),
})
})

vi.mock('next/navigation', () => ({
  usePathname: () => calendarRoutePath,
  useParams: () => ({}),
  useRouter: () => ({ push: routerPush, replace: routerReplace, back: routerBack }),
  useSearchParams: () => new URLSearchParams(calendarRouteSearch),
}))

vi.mock('@/components/calendar-sync/calendar-import-content', () => ({
  CalendarImportContent: ({ reviewMode, initialEventId, onClose }: { reviewMode: boolean; initialEventId: string | null; onClose: () => void }) => <div data-testid="calendar-import-content" data-review={String(reviewMode)} data-initial-event={initialEventId}><button type="button" onClick={onClose}>close-overlay</button></div>,
}))

vi.mock('@/hooks/use-calendar-events', () => ({
  useCalendarEvents: (options?: { enabled?: boolean; timeZone?: string | null }) => {
    calendarEventsEnabled = options?.enabled
    calendarEventsTimeZone = options?.timeZone
    return calendarEventsQueryState
  },
}))

vi.mock('@/hooks/use-calendar-auto-sync', () => ({
  useCalendarAutoSyncState: (options?: {
    enabled?: boolean
    initialData?: CalendarAutoSyncState
  }) => {
    autoSyncQueryOptions = options
    return { data: autoSyncState }
  },
  useSetCalendarAutoSync: () => ({ mutateAsync: setAutoSync }),
  useRunCalendarSyncNow: () => ({ mutateAsync: vi.fn(async () => {}) }),
}))

vi.mock('@/hooks/use-habits', () => ({
  useLogHabit: () => ({ mutateAsync: logHabitMutateAsync }),
}))

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutateAsync: logHabitMutateAsync }) }
})

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (time: string) => time }),
}))

vi.mock('@/hooks/use-profile', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-profile')>()
  return { useProfile: () => heldQueries.enabled ? actual.useProfile() : ({ ...profileQueryState, profile: profileQueryState.profile ? { ...createMockProfile(), ...profileQueryState.profile } : undefined }) }
})

vi.mock('@/app/(app)/today-provider', () => ({
  useToday: (timeZone?: string | null) => {
    const today = new Date()
    return timeZone === undefined
      ? formatAPIDate(today)
      : formatAPIDateInTimeZone(today, timeZone)
  },
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/app/(app)/calendar/_components/calendar-shell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/(app)/calendar/_components/calendar-shell')>()
  return {
    ...actual,
    CalendarTurn: (props: React.ComponentProps<typeof actual.CalendarTurn>) => <>
      <actual.CalendarTurn {...props} />
      {!props.period ? <button type="button" data-testid="calendar-header" onClick={props.onNextMonth} /> : null}
    </>,
    CalendarLegend: () => <div data-testid="calendar-legend" />,
  }
})

vi.mock('@/components/calendar/calendar-grid', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/calendar/calendar-grid')>()
  const ActualCalendarGrid = actual.CalendarGrid
  return {
    CalendarGrid: (props: {
      onSelectDay?: (dateStr: string) => void
      selectedDateStr?: string | null
      [key: string]: unknown
    }) => {
      Object.assign(calendarGridProps, props)
      return (
        <>
          <ActualCalendarGrid {...(props as React.ComponentProps<typeof ActualCalendarGrid>)} />
          <button
            type="button"
            data-testid="month-view"
            onClick={() => props.onSelectDay?.(calendarGridSelectionDate)}
          />
        </>
      )
    },
  }
})

vi.mock('@/components/calendar/calendar-stats', () => ({
  CalendarStats: (props: Record<string, unknown>) => {
    Object.assign(calendarStatsProps, props)
    const stats = props.stats as readonly { key: string; value: string | number }[]
    return (
      <div data-testid="month-stats" data-loading={String(props.loading)}>
        {stats.map((stat) => <span key={stat.key}>{`${stat.key}:${stat.value}`}</span>)}
      </div>
    )
  },
}))

vi.mock('@/components/calendar/calendar-day-detail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/calendar/calendar-day-detail')>()
  return { CalendarDayDetail: (props: React.ComponentProps<typeof actual.CalendarDayDetail> & typeof calendarDayDetailProps) => {
    Object.assign(calendarDayDetailProps, props)
    if (heldQueries.realDayDetail) return <actual.CalendarDayDetail {...props} />
    if (props.loadingLabel) return <div data-testid="calendar-day-skeleton" role="progressbar" aria-label={props.loadingLabel} data-variant="settings" />
    const displayedAutoSyncState = props.autoSyncState
    return (
      <div data-testid="day-detail">
        <button onClick={props.onOpenEvents}>open-events</button>
        <button onClick={() => props.onOpenHabit?.('habit-1')}>open-habit</button>
        {displayedAutoSyncState?.hasGoogleConnection ? (
          <button
            type="button"
            role="switch"
            aria-checked={displayedAutoSyncState.enabled}
            aria-label="calendar.dayDetail.autoSync"
            onClick={() => void props.onCalendarAutoSyncChange?.(!displayedAutoSyncState.enabled)}
          />
        ) : null}
      </div>
    )
  },
  }
})

vi.mock('@/components/calendar/calendar-week-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/calendar/calendar-week-view')>()
  return {
    CalendarWeekView: (props: React.ComponentProps<typeof actual.CalendarWeekView>) => <>
      <actual.CalendarWeekView {...props} />
      <button type="button" data-testid="week-view" />
      <button type="button" data-testid="week-day" onClick={() => props.onSelectDay('2026-09-12')} />
      <button type="button" data-testid="visible-week-day" onClick={() => props.onSelectDay(props.columns[3]!.dateStr)} />
    </>,
  }
})

vi.mock('@/components/calendar/calendar-range-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/calendar/calendar-range-view')>()
  return {
    ...actual,
    CalendarRangeView: (props: React.ComponentProps<typeof actual.CalendarRangeView>) => {
      calendarRangeViewProps.current = props
      return (
        <div data-testid="range-view">
          <actual.CalendarRangeView {...props} />
        </div>
      )
    },
  }
})

vi.mock('@/components/calendar/calendar-agenda-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/calendar/calendar-agenda-view')>()
  return {
    CalendarAgendaView: (props: React.ComponentProps<typeof actual.CalendarAgendaView>) => {
      agendaViewProps.dayMap = props.dayMap
      return <div data-testid="agenda-view"><actual.CalendarAgendaView {...props} /></div>
    },
  }
})

import CalendarPage from '@/app/(app)/calendar/page'
import { DestinationShell } from '@/components/shell/destination-shell'
import { useUIStore } from '@/stores/ui-store'
import {
  holdAccount,
  recoverSameAccount,
  replaceAccountWith,
} from '@/__tests__/support/account-change'

function monthEntry(habitId: string, status: CalendarDayEntry['status']): CalendarDayEntry {
  return {
    habitId,
    title: 'Habit',
    status,
    isBadHabit: false,
    dueTime: null,
    isOneTime: false,
  }
}

function setBoundaryEntries(firstDay: string, secondDay: string) {
  monthQueryState.dayMap = new Map([
    [firstDay, [monthEntry('first', 'completed')]],
    [secondDay, [monthEntry('second', 'completed'), monthEntry('missed', 'upcoming')]],
  ])
}

function defaultMonthMap() {
  return new Map<string, CalendarDayEntry[]>(['2026-01-05', '2026-02-03', '2026-07-10', '2026-08-15', '2026-09-12'].map((day) => [day, [monthEntry('base', 'upcoming')]]))
}

function pickGridDay() {
  fireEvent.click(screen.getByTestId('month-view'))
  const back = screen.queryByRole('button', { name: 'common.goBack' })
  if (back) fireEvent.click(back)
}

function periodTurn() {
  return document.querySelector<HTMLElement>('[data-testid$="-navigation"]')!
}

class CalendarRenderBoundary extends React.Component<{ children: React.ReactNode; onError: (error: Error) => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { this.props.onError(error) }
  render() { return this.state.failed ? null : this.props.children }
}

function CalendarNavigationHarness() {
  React.useSyncExternalStore((listener) => { routeListeners.add(listener); return () => { routeListeners.delete(listener) } }, () => `${calendarRoutePath}?${calendarRouteSearch}`)
  const router = useRouter()
  const goBack = useGoBackOrFallback()
  const backLabel = useBackLabel('/calendar')
  return <><NavigationHistoryTracker />{calendarRoutePath === '/calendar' ? <>
    <CalendarPage />
    <button onClick={() => router.push('/habits/habit-1')}>open-habit-route</button>
    <button onClick={() => router.push('/search')}>open-search-route</button>
  </> : <><h1>{calendarRoutePath}</h1><button onClick={() => goBack('/calendar')}>{backLabel}</button></>}</>
}

describe('CalendarPage view switcher', () => {
  let requestFixture: Awaited<ReturnType<typeof createHermeticFixtureRequest>>
  beforeAll(async () => { requestFixture = await createHermeticFixtureRequest() })
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) { return new DOMRect(0, 0, this.hasAttribute('data-segmented-control') ? 600 : 0, 20) })
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('keeps a cached completed week habit noninteractive until the range logs arrive', async () => {
    const day = '2026-09-12'
    const habit = makeHabitScheduleItem({ id: 'completed-habit', title: 'Already logged habit', children: [], hasSubHabits: false, dueDate: day, scheduledDates: [day], isCompleted: true, instances: [{ date: day, status: 'Completed', logId: 'completed-log' }] })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    client.setQueryData(habitKeys.list({ dateFrom: day, dateTo: day, completeDay: true, includeOverdue: true }), [habit])
    client.setQueryData(profileKeys.detail(), { ...profileFixture, timeZone: 'UTC', hasProAccess: true })
    heldQueries.enabled = true
    heldQueries.realDayDetail = true
    heldQueries.profileRequest = Promise.resolve(profileFixture)
    let release!: (response: CalendarMonthResponse) => void
    heldQueries.calendarRequest = new Promise((resolve) => { release = resolve })
    calendarRouteSearch = 'view=week'
    const page = render(<QueryClientProvider client={client}><CalendarPage /></QueryClientProvider>)
    try {
      expect(await screen.findByRole('progressbar', { name: 'calendar.loading' })).toBeInTheDocument()
      expect(screen.getAllByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toHaveLength(1)
      expect(logHabitMutateAsync).not.toHaveBeenCalled()
      await act(async () => { release({ habits: [habit], logs: { [habit.id]: [{ id: 'completed-log', date: day, value: 1, createdAtUtc: `${day}T09:00:00Z` }] } }) })
      await screen.findByRole('radio', { name: 'calendar.view.week' })
      fireEvent.click(screen.getByTestId('week-day'))
      const sheet = screen.getByRole('dialog')
      await waitFor(() => expect(within(sheet).getByRole('button', { name: habit.title })).toHaveAttribute('aria-pressed', 'true'))
      expect(within(sheet).getByRole('button', { name: habit.title })).toBeEnabled()
      expect(within(sheet).queryByRole('status')).toBeNull()
      expect(logHabitMutateAsync).not.toHaveBeenCalled()
    } finally {
      page.unmount()
      client.clear()
      heldQueries.enabled = false
      heldQueries.realDayDetail = false
      heldQueries.calendarRequest = null
    }
  })

  describe('month slide motion', () => {
    const shownOffset = (element: HTMLElement) => {
      const match = /translateX\((-?[\d.]+)px\)/.exec(element.style.transform)
      return match ? Number(match[1]) : 0
    }
    const pause = (milliseconds: number) => act(async () => { for (let elapsed = 0; elapsed < milliseconds; elapsed += 16) await vi.advanceTimersByTimeAsync(16) })
    const preferReducedMotion = (reduce: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({
      matches: reduce && query === '(prefers-reduced-motion: reduce)', media: query, onchange: null,
      addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }))
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(PINNED_TEST_TIME) })
    afterEach(() => { vi.unstubAllGlobals() })

    it('enters from the step side, retargets a repeated tap and settles on the shared route timing', async () => {
      preferReducedMotion(false)
      render(<CalendarPage />)
      const slide = screen.getByTestId('month-view').parentElement as HTMLElement
      fireEvent.click(screen.getByRole('button', { name: 'common.previousMonth' }))
      await pause(48)
      const beforeRepeat = shownOffset(slide)
      expect(beforeRepeat).toBeLessThan(0)
      expect(beforeRepeat).toBeGreaterThan(-motionLayerTiming.routeShift)
      expect(screen.getByTestId('month-view').parentElement).toBe(slide)
      fireEvent.click(screen.getByRole('button', { name: 'common.previousMonth' }))
      await pause(0)
      const afterRepeat = shownOffset(slide)
      expect(afterRepeat).toBeLessThan(0)
      expect(afterRepeat).toBeGreaterThanOrEqual(beforeRepeat)
      await pause(motionDurations.route + 120)
      expect(shownOffset(slide)).toBe(0)
      fireEvent.click(screen.getByRole('button', { name: 'common.nextMonth' }))
      await pause(16)
      expect(shownOffset(slide)).toBeGreaterThan(0)
    })

    it('shows the new month at once under reduced motion', async () => {
      preferReducedMotion(true)
      render(<CalendarPage />)
      const slide = screen.getByTestId('month-view').parentElement as HTMLElement
      fireEvent.click(screen.getByRole('button', { name: 'common.previousMonth' }))
      await pause(16)
      expect(shownOffset(slide)).toBe(0)
      expect(Number(slide.style.opacity || 1)).toBe(1)
    })
  })

  it.each([false, true])('keeps the header controls mounted and focused through keyboard view changes at wide=%s', async (wide) => {
    isWideDesktopValue = wide
    render(<CalendarPage />)
    const selector = screen.getByRole('radiogroup', { name: 'calendar.view.switchLabel' })
    const radios = ['month', 'week', 'range', 'agenda'].map((view) => screen.getByRole('radio', { name: `calendar.view.${view}` }))
    const previous = screen.getByRole('button', { name: 'common.previousMonth' })
    const next = screen.getByRole('button', { name: 'common.nextMonth' })
    const title = previous.nextElementSibling!
    radios[0]!.focus()

    for (const [from, to, key] of [[0, 1, 'ArrowRight'], [1, 2, 'ArrowRight'], [2, 1, 'ArrowLeft'], [1, 0, 'ArrowLeft'], [0, 3, 'ArrowLeft'], [3, 0, 'ArrowRight']] as const) {
      await pressRadioKey(radios[from]!, key)
      expect(screen.getByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toBe(selector)
      expect(selector.isConnected).toBe(true)
      screen.getAllByRole('radio').forEach((radio, index) => expect(radio === radios[index]).toBe(true))
      expect(radios[to]!.isConnected).toBe(true)
      expect(radios[to]).toHaveAttribute('aria-checked', 'true')
      expect(radios[to]).toHaveFocus()
      expect(previous.isConnected).toBe(true)
      expect(next.isConnected).toBe(true)
      expect(title.isConnected).toBe(true)
    }
  })






  it('returns Semana to profile today across a device week boundary', () => {
    const previousZone = process.env.TZ
    process.env.TZ = 'UTC'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-05T00:30:00Z'))
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'America/Sao_Paulo', hasProAccess: true }
    try {
      calendarRouteSearch = 'view=week'
      render(<CalendarPage />)
      const current = () => screen.getByRole('button', { name: /^calendar.period.goToCurrent/ })
      expect.soft(current()).toHaveTextContent('Sep 28 to Oct 4')
      fireEvent.click(screen.getByRole('button', { name: 'common.nextWeek' }))
      expect.soft(current()).toHaveTextContent('5 to 11')
      fireEvent.click(current())
      expect(current()).toHaveTextContent('Sep 28 to Oct 4')
    } finally {
      if (previousZone === undefined) Reflect.deleteProperty(process.env, 'TZ')
      else process.env.TZ = previousZone
      vi.useRealTimers()
    }
  })

  it.each([false, true])('keeps the UTC account-day fallback for a null profile time zone, delayed: %s', (delayed) => {
    const previousZone = process.env.TZ
    process.env.TZ = 'America/Sao_Paulo'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-05T00:30:00Z'))
    const profile = { weekStartDay: 1 as const, timeZone: null, hasProAccess: false }
    profileQueryState.profile = delayed ? undefined : profile
    try {
      calendarRouteSearch = 'view=week'
      const page = render(<CalendarPage />)
      profileQueryState.profile = profile
      page.rerender(<CalendarPage />)
      expect(screen.getByRole('button', { name: /^calendar.period.goToCurrent/ })).toHaveTextContent('5 to 11')
    } finally {
      if (previousZone === undefined) Reflect.deleteProperty(process.env, 'TZ')
      else process.env.TZ = previousZone
      vi.useRealTimers()
    }
  })

  it('uses profile today once the profile has loaded', () => {
    const previousZone = process.env.TZ
    process.env.TZ = 'UTC'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-05T00:30:00Z'))
    profileQueryState.profile = undefined
    try {
      calendarRouteSearch = 'view=week'
      const page = render(<CalendarPage />)
      const current = () => screen.getByRole('button', { name: /^calendar.period.goToCurrent/ })
      profileQueryState.profile = { weekStartDay: 1, timeZone: 'America/Sao_Paulo', hasProAccess: true }
      page.rerender(<CalendarPage />)
      expect(current()).toHaveTextContent('Sep 28 to Oct 4')
    } finally {
      if (previousZone === undefined) Reflect.deleteProperty(process.env, 'TZ')
      else process.env.TZ = previousZone
      vi.useRealTimers()
    }
  })

  it('pages the week from its own controls and keeps the week view while paging', () => {
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    const pager = [screen.getByRole('button', { name: 'common.previousWeek' }), screen.getByRole('button', { name: 'common.nextWeek' }), screen.getByRole('button', { name: /^calendar.period.goToCurrent/ })]
    for (const control of pager) expect(periodTurn()).toContainElement(control)
    const label = pager[2]!.textContent
    fireEvent.click(pager[1]!)
    expect(screen.getByRole('button', { name: /^calendar.period.goToCurrent/ }).textContent).not.toBe(label)
    fireEvent.click(pager[0]!)
    expect(screen.getByRole('button', { name: /^calendar.period.goToCurrent/ }).textContent).toBe(label)
    expect(screen.getByRole('radio', { name: 'calendar.view.week' })).toHaveAttribute('aria-checked', 'true')
  })
  it.each([
    ['en', 1, ['M', 'T', 'W', 'T', 'F', 'S', 'S']],
    ['en', 0, ['S', 'M', 'T', 'W', 'T', 'F', 'S']],
    ['pt-BR', 1, ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']],
    ['pt-BR', 0, ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']],
  ] as const)('renders the month weekday letters in %s starting on %i', (locale, weekStartDay, labels) => {
    calendarLocale = locale
    profileQueryState.profile = { weekStartDay, timeZone: MOCK_ACCOUNT_TIME_ZONE, hasProAccess: true }
    render(<CalendarPage />)
    expect(Array.from(screen.getByTestId('calendar-grid').querySelectorAll('small'), (child) => child.textContent)).toEqual(labels)
  })

  it.each(['month', 'week', 'range', 'agenda'] as const)('routes %s without losing the selected date or range', (view) => {
    render(<CalendarPage />)
    pickGridDay()
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.range' }))
    const span = calendarRangeViewProps.current!.model as ReturnType<typeof import('@orbit/shared/utils')['buildCalendarRangeModel']>
    fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${view}` }))
    expect(screen.getByTestId(`${view}-view`)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.range' }))
    expect(calendarRangeViewProps.current!.model).toMatchObject({ start: span.start })
    expect(calendarRangeViewProps.current!.model).toMatchObject({ end: span.end })
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe(calendarGridSelectionDate)
  })

  it.each(['month', 'week', 'range', 'agenda'] as const)('restores the %s view and selected date after a route remount', (selectedView) => {
    const page = render(<CalendarPage />)
    pickGridDay()
    fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${selectedView}` }))
    expect(routerReplace.mock.lastCall?.[1]).toEqual({ scroll: false })
    const lastHref = routerReplace.mock.lastCall?.[0] as string | undefined
    expect(lastHref).toBeDefined()
    const savedSearch = new URL(lastHref!, 'https://example.test').searchParams
    expect(savedSearch.get('view')).toBe(selectedView)
    expect(savedSearch.get('date')).toBe(calendarGridSelectionDate)
    calendarRouteSearch = savedSearch.toString()
    page.unmount()
    render(<CalendarPage />)
    expect(screen.getByRole('radio', { name: `calendar.view.${selectedView}` })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe(calendarGridSelectionDate)
  })

  it.each(['range', 'agenda'].flatMap((selectedView) => ['/upgrade', '/habits/habit-1', '/notifications', '/search'].map((destination) => [selectedView, destination])))('keeps %s and its date in history through %s', (selectedView, destination) => {
    clearAppNavigationHistory()
    globalThis.history.replaceState(null, '', '/calendar')
    const route = (href: string, action: 'push' | 'replace' | 'pop') => {
      const url = new URL(href, globalThis.location.origin)
      if (action === 'push') globalThis.history.pushState(null, '', href)
      else globalThis.history.replaceState(null, '', href)
      if (action === 'pop') globalThis.dispatchEvent(new PopStateEvent('popstate'))
      calendarRoutePath = url.pathname
      calendarRouteSearch = url.searchParams.toString()
      routeListeners.forEach((listener) => listener())
    }
    routerReplace.mockImplementation((href: string) => route(href, 'replace'))
    routerPush.mockImplementation((href: string) => route(href, 'push'))
    routerBack.mockImplementation(() => {
      const history = readAppNavigationHistory()
      route(history.entries[history.index - 1]!, 'pop')
    })
    render(<CalendarNavigationHarness />)
    pickGridDay()
    fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${selectedView}` }))
    if (destination === '/upgrade') {
      act(() => calendarDayDetailProps.onViewPro?.())
    } else if (destination === '/notifications') fireEvent.click(screen.getByRole('button', { name: 'notifications.bell' }))
    else fireEvent.click(screen.getByRole('button', { name: destination === '/search' ? 'open-search-route' : 'open-habit-route' }))
    expect(routerPush).toHaveBeenCalledWith(destination)
    expect(screen.getByRole('heading', { name: destination })).toBeInTheDocument()
    const history = readAppNavigationHistory()
    expect(history.entries).toHaveLength(2)
    expect(history.entries[history.index]).toBe(destination)
    const returnHref = history.entries[history.index - 1]!
    expect(getBackLabel(returnHref, (key, values) => values?.destination ?? key)).toBe('nav.calendar')
    fireEvent.click(screen.getByRole('button', { name: 'common.backToDestination' }))
    expect(routerBack).toHaveBeenCalledOnce()
    expect(screen.getByRole('radio', { name: `calendar.view.${selectedView}` })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe(calendarGridSelectionDate)
  })

  it('accepts a new date URL after an account binds to a bare calendar route', () => {
    const page = render(<CalendarPage />)
    act(() => holdAccount('new-calendar-account'))
    calendarRouteSearch = 'view=agenda&date=2026-01-05'
    page.rerender(<CalendarPage />)
    expect(screen.getByRole('radio', { name: 'calendar.view.agenda' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe('2026-01-05')
  })

  it('passes the route event to the existing calendar import sheet on its first render', () => {
    holdAccount('user-1')
    profileQueryState.profile = { weekStartDay: 1, timeZone: MOCK_ACCOUNT_TIME_ZONE, hasProAccess: true }
    calendarRouteSearch = 'import=1&event=event%20%2Fone'
    render(<CalendarPage />)
    expect(screen.getByTestId('calendar-import-content')).toHaveAttribute('data-initial-event', 'event /one')
    fireEvent.click(screen.getByRole('button', { name: 'close-overlay' }))
    const closedSearch = new URL(routerReplace.mock.lastCall![0], 'https://example.test').searchParams
    expect(closedSearch.has('event')).toBe(false)
    expect(closedSearch.has('import')).toBe(false)
  })

  it('keeps selection when closing a review route and clears both account-bound requests together', () => {
    holdAccount('user-1')
    profileQueryState.profile = { weekStartDay: 1, timeZone: MOCK_ACCOUNT_TIME_ZONE, hasProAccess: true }
    calendarRouteSearch = 'mode=review&view=agenda&date=2026-01-05&agenda=-2'
    const page = render(<CalendarPage />)
    expect(screen.getByTestId('calendar-import-content')).toHaveAttribute('data-review', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'close-overlay' }))
    const closedSearch = new URL(routerReplace.mock.lastCall![0], 'https://example.test').searchParams
    expect(closedSearch.has('mode')).toBe(false)
    expect(closedSearch.get('view')).toBe('agenda')
    expect(closedSearch.get('date')).toBe('2026-01-05')
    expect(closedSearch.get('agenda')).toBe('-2')
    calendarRouteSearch = 'import=1&view=agenda&date=2026-01-05&agenda=-2'
    page.rerender(<CalendarPage />)
    routerReplace.mockClear()
    act(() => holdAccount('user-2'))
    for (const [href] of routerReplace.mock.calls) {
      const cleaned = new URL(href as string, 'https://example.test').searchParams
      expect(cleaned.has('mode')).toBe(false)
      expect(cleaned.has('import')).toBe(false)
      expect(cleaned.get('view')).toBe('agenda')
      expect(cleaned.get('date')).toBe(formatAPIDate(new Date()))
      expect(cleaned.has('agenda')).toBe(false)
    }
    expect(routerReplace).toHaveBeenCalled()
    calendarRouteSearch = new URL(routerReplace.mock.lastCall![0], 'https://example.test').searchParams.toString()
    page.rerender(<CalendarPage />)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe(formatAPIDate(new Date()))
  })

  it.each(['month', 'week'] as const)('keeps %s and its date after the day-card upgrade', (selectedView) => {
    const page = render(<CalendarPage />)
    pickGridDay()
    fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${selectedView}` }))
    if (selectedView === 'week') fireEvent.click(screen.getByTestId('week-day'))
    const savedHref = routerReplace.mock.lastCall![0] as string
    act(() => calendarDayDetailProps.onViewPro!())
    expect(routerPush).toHaveBeenCalledWith('/upgrade')
    calendarRouteSearch = new URL(savedHref, 'https://example.test').searchParams.toString()
    const savedDate = new URLSearchParams(calendarRouteSearch).get('date')
    page.unmount()
    render(<CalendarPage />)
    expect(screen.getByRole('radio', { name: `calendar.view.${selectedView}` })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe(savedDate)
  })

  it.each(['week', 'range', 'agenda'] as const)('restores a paged %s after leaving the page', (selectedView) => {
    const page = render(<CalendarPage />)
    pickGridDay()
    fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${selectedView}` }))
    const previous = selectedView === 'range' ? 'calendar.range.previous' : 'common.previousWeek'
    fireEvent.click(screen.getByRole('button', { name: previous }))
    const period = periodTurn().textContent
    calendarRouteSearch = new URL(routerReplace.mock.lastCall![0], 'https://example.test').searchParams.toString()
    page.unmount()
    render(<CalendarPage />)
    expect(periodTurn().textContent).toBe(period)
    expect(screen.getByRole('radio', { name: `calendar.view.${selectedView}` })).toHaveAttribute('aria-checked', 'true')
  })

  it.each([
    'view=invalid&date=2026-02-30',
    'view=WEEK&date=2026-1-5',
    'view=&date=unusable',
    'view=month&date=0000-01-01',
  ])('uses the defaults for an invalid link: %s', (search) => {
    calendarRouteSearch = search
    render(<CalendarPage />)
    expect(screen.getByRole('radio', { name: 'calendar.view.month' })).toHaveAttribute('aria-checked', 'true')
    expect(calendarGridProps.selectedDateStr).toBe(formatAPIDate(new Date()))
  })

  it('reacts to back and forward URL snapshots without replacing history', () => {
    const page = render(<CalendarPage />)
    calendarRouteSearch = 'view=agenda&date=2026-01-05&agenda=-2'
    page.rerender(<CalendarPage />)
    expect(screen.getByRole('radio', { name: 'calendar.view.agenda' })).toHaveAttribute('aria-checked', 'true')
    calendarRouteSearch = 'view=month&date=2026-02-03'
    page.rerender(<CalendarPage />)
    expect(calendarGridProps.selectedDateStr).toBe('2026-02-03')
    expect(routerReplace).not.toHaveBeenCalled()
  })

  it.each(['week', 'range', 'agenda'] as const)('loads a direct %s link with its selected date', (selectedView) => {
    calendarRouteSearch = `view=${selectedView}&date=2026-01-05`
    render(<CalendarPage />)
    expect(screen.getByRole('radio', { name: `calendar.view.${selectedView}` })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(calendarGridProps.selectedDateStr).toBe('2026-01-05')
  })

  beforeEach(() => {
    useUIStore.setState({ calendarShowRecurring: true });
    calendarLocale = 'en'
    isWideDesktopValue = false
    calendarRouteSearch = ''
    calendarRoutePath = '/calendar'
    clearAppNavigationHistory()
    routerBack.mockReset()
    calendarGridSelectionDate = '2026-01-05'
    calendarGridProps.selectedDateStr = undefined
    calendarDayDetailProps.calendarEvents = undefined
    calendarDayDetailProps.autoSyncState = undefined
    autoSyncState = {
      enabled: true,
      status: 'Idle',
      lastSyncedAt: '2026-09-12T09:12:00Z',
      hasGoogleConnection: true,
    }
    autoSyncQueryOptions = undefined
    setAutoSync.mockClear()
    toastError.mockClear()
    toastSuccess.mockClear()
    calendarGridProps.dayMap = undefined
    calendarGridProps.todayKey = undefined
    calendarStatsProps.loading = undefined
    monthQueryState.dayMap = defaultMonthMap()
    monthQueryState.error = null
    monthQueryState.isLoading = false
    monthQueryState.isFetching = false
    monthQueryState.refresh = vi.fn()
    profileQueryState.profile = {
      weekStartDay: 1,
      timeZone: MOCK_ACCOUNT_TIME_ZONE,
      hasProAccess: false,
    }
    profileQueryState.error = null
    profileQueryState.refetch = vi.fn()
    calendarDataCalls.mockClear()
    logHabitMutateAsync.mockClear()
    routerPush.mockReset()
    routerReplace.mockReset()
    calendarEventsQueryState.data = { status: 'connected', events: [] }
    calendarEventsQueryState.isPending = false
    calendarEventsQueryState.error = null
    calendarEventsQueryState.refetch = vi.fn()
    calendarEventsEnabled = undefined
    calendarEventsTimeZone = undefined
    delete calendarDayDetailProps.calendarEvents
    delete calendarDayDetailProps.calendarEventsState
    delete calendarDayDetailProps.onRetryCalendarEvents
    delete calendarDayDetailProps.onReconnectCalendarEvents
    delete calendarDayDetailProps.onViewPro
    delete calendarDayDetailProps.loggable
    delete calendarDayDetailProps.onEntryChange
    delete calendarDayDetailProps.onCalendarAutoSyncChange
    agendaViewProps.dayMap = undefined
    rangeLoading = false
    rangeFetching = false
    rangeDayMap = new Map()
    calendarRangeViewProps.current = null
  })

  afterEach(() => vi.useRealTimers())



  it('does not enable the calendar event request for a free profile', () => {
    calendarEventsQueryState.data = {
      status: 'connected',
      events: [
        {
          id: 'retained-event',
          title: 'Retained meeting',
          description: null,
          startDate: getMockAccountDateKey(),
          startTime: '09:00',
          endTime: null,
          isRecurring: false,
          recurrenceRule: null,
          reminders: [],
        },
      ],
    }
    isWideDesktopValue = true

    render(<CalendarPage />)

    expect(calendarEventsEnabled).toBe(false)
    expect(calendarDayDetailProps.calendarEvents).toEqual([])
    expect(calendarDayDetailProps.calendarEventsState).toBe('pro-boundary')
    calendarDayDetailProps.onViewPro?.()
    expect(routerPush).toHaveBeenCalledWith('/upgrade')
  })

  it.each(['month', 'week', 'range', 'agenda'] as const)('waits as one named page while the profile loads, then opens the %s view of the link', (view) => {
    profileQueryState.profile = undefined
    calendarRouteSearch = `view=${view}`
    const page = render(<CalendarPage />)
    expect(screen.getByRole('progressbar', { name: 'calendar.loading' })).toBeInTheDocument()
    expect(screen.getAllByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toHaveLength(1)
    expect(calendarDataCalls).toHaveBeenCalledTimes(1)
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: false }
    page.rerender(<CalendarPage />)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('radio', { name: `calendar.view.${view}` })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: 'calendar.options' })).toBeInTheDocument()
  })

  it.each(['month', 'range'] as const)('names the %s loading page, and shows no indicator during a refetch', (view) => {
    calendarRouteSearch = `view=${view}`
    monthQueryState.isLoading = view === 'month'
    monthQueryState.isFetching = view === 'month'
    rangeLoading = view === 'range'
    rangeFetching = view === 'range'
    const { rerender } = render(<CalendarPage />)
    expect(screen.getByRole('progressbar', { name: 'calendar.loading' })).toBeInTheDocument()
    expect(screen.getAllByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toHaveLength(1)
    monthQueryState.isLoading = false
    rangeLoading = false
    monthQueryState.dayMap = defaultMonthMap()
    rangeDayMap = monthQueryState.dayMap
    rerender(<CalendarPage />)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByRole('radio', { name: `calendar.view.${view}` })).toHaveAttribute('aria-checked', 'true')
    monthQueryState.isFetching = view === 'month'
    rangeFetching = view === 'range'
    rerender(<CalendarPage />)
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByTestId(view === 'month' ? 'calendar-grid' : 'range-view')).toBeInTheDocument()
  })

  it('names the loading page for a screen reader while the month loads on a wide window', () => {
    isWideDesktopValue = true
    monthQueryState.isLoading = true
    render(<CalendarPage />)
    expect(screen.getByRole('progressbar', { name: 'calendar.loading' })).toBeInTheDocument()
  })

  it('shows a retryable error when the profile request fails', () => {
    profileQueryState.profile = undefined
    profileQueryState.error = new Error('profile unavailable')
    render(<CalendarPage />)

    expect(screen.getByText('calendar.loadError')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'calendar.retry' }))
    expect(profileQueryState.refetch).toHaveBeenCalledTimes(1)
  })

  it('renders the agenda at phone width without folding it back to month', () => {
    render(<CalendarPage />)

    expect(screen.getAllByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toHaveLength(1)
    expect(screen.getAllByRole('radio')).toHaveLength(4)
    expect(screen.getByRole('radio', { name: 'calendar.view.month' }).getAttribute('aria-checked')).toBe('true')
    expect(calendarGridProps.selectedDateStr).toBe(formatAPIDate(new Date()))

    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.agenda' }))

    expect(screen.getByRole('radio', { name: 'calendar.view.agenda' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('agenda-view')).toBeDefined()
    expect(screen.queryByTestId('month-view')).toBeNull()
  })

  it('marks today in the account timezone when the browser-local date differs', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-12T01:30:00.000Z'))
    profileQueryState.profile = {
      weekStartDay: 1,
      timeZone: 'Pacific/Kiritimati',
      hasProAccess: false,
    }
    try {
      render(<CalendarPage />)

      expect(calendarGridProps.todayKey).toBe('2026-09-12')
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    {
      name: 'device date is one day ahead',
      initialTimeZone: 'UTC',
      deviceTimeZone: 'Pacific/Kiritimati',
      accountTimeZone: 'America/Los_Angeles',
      now: '2026-09-12T10:30:00.000Z',
      firstDay: '2026-09-12',
      secondDay: '2026-09-13',
      expected: ['bestStreak:1', 'totalLogs:1', 'missed:0'],
    },
    {
      name: 'device date is one day behind',
      initialTimeZone: undefined,
      deviceTimeZone: 'America/Los_Angeles',
      accountTimeZone: 'UTC',
      now: '2026-09-12T00:30:00.000Z',
      firstDay: '2026-09-11',
      secondDay: '2026-09-12',
      expected: ['bestStreak:2', 'totalLogs:2', 'missed:0'],
    },
  ])('renders statistics through the account date when $name', ({
    initialTimeZone,
    deviceTimeZone,
    accountTimeZone,
    now,
    firstDay,
    secondDay,
    expected,
  }) => {
    const workerTimeZone = process.env.TZ
    const workerResolvedTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (initialTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = initialTimeZone
    try {
      const originalTimeZone = process.env.TZ
      process.env.TZ = deviceTimeZone
      vi.useFakeTimers()
      vi.setSystemTime(new Date(now))
      profileQueryState.profile = {
        weekStartDay: 1,
        timeZone: accountTimeZone,
        hasProAccess: false,
      }
      setBoundaryEntries(firstDay, secondDay)
      try {
        render(<CalendarPage />)

        for (const figure of expected) expect(screen.getByText(figure)).toBeDefined()
      } finally {
        vi.useRealTimers()
        if (originalTimeZone === undefined) delete process.env.TZ
        else process.env.TZ = originalTimeZone
      }

      expect(Object.hasOwn(process.env, 'TZ')).toBe(initialTimeZone !== undefined)
      expect(process.env.TZ).toBe(initialTimeZone)
    } finally {
      if (workerTimeZone === undefined) {
        process.env.TZ = workerResolvedTimeZone
        delete process.env.TZ
      } else process.env.TZ = workerTimeZone
    }
  })

  it('keeps the agenda option at desktop width', () => {
    render(<CalendarPage />)

    expect(screen.getAllByRole('radio')).toHaveLength(4)
    expect(screen.getAllByRole('radio', { name: 'calendar.view.agenda' })).toHaveLength(1)
  })

  it('switches from the month view to the agenda list and back', () => {
    render(<CalendarPage />)

    expect(screen.getByTestId('month-view')).toBeDefined()
    expect(screen.queryByTestId('agenda-view')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.agenda' }))

    expect(screen.getByTestId('agenda-view')).toBeDefined()
    expect(screen.queryByTestId('month-view')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))

    expect(screen.getByTestId('month-view')).toBeDefined()
    expect(screen.queryByTestId('agenda-view')).toBeNull()
  })


  it('keeps recurring entries hidden when switching to agenda', () => {
    const today = getMockAccountDateKey()
    rangeDayMap = new Map([
      [today, [
        monthEntry('recurring', 'upcoming'),
        { ...monthEntry('one-time', 'upcoming'), isOneTime: true },
      ]],
    ])
    render(<CalendarPage />)

    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('switch', { name: 'calendar.showRecurringShort' }))
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.agenda' }))

    expect(agendaViewProps.dayMap?.get(today)?.map((entry) => entry.habitId)).toEqual([
      'one-time',
    ])
  })

  it('switches to the week and range views', () => {
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    expect(screen.getByTestId('week-view')).toBeDefined()
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.range' }))
    expect(screen.getByTestId('range-view')).toBeDefined()
    expect(screen.queryByTestId('week-view')).toBeNull()
  })

  it('keeps the views, the bell and the options in the top line, and the selected day at the side, at wide width', () => {
    isWideDesktopValue = true
    render(<CalendarPage />)
    expect(screen.getByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'notifications.bell' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'calendar.options' })).toBeInTheDocument()
    expect(screen.getByTestId('calendar-grid')).toBeInTheDocument()
    expect(screen.getByTestId('day-detail')).toBeInTheDocument()
  })

  it.each([false, true])('preserves the Google Calendar owner gate after dismissal with Pro access %s', (hasProAccess) => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess }
    sheetTestControls.defer(true)
    try {
      render(<CalendarPage />)
      fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
      fireEvent.click(screen.getByRole('button', { name: 'calendar.calendars.title' }))
      expect(routerPush).not.toHaveBeenCalled()
      expect(screen.queryByTestId('calendar-import-content')).not.toBeInTheDocument()
      act(() => sheetTestControls.completeDismissal())
      expect(screen.getByTestId('calendar-import-content')).toBeInTheDocument()
      expect(routerPush).not.toHaveBeenCalled()
    } finally { sheetTestControls.defer(false) }
  })

  it('retains the bell, options menu and selected view across viewport changes', async () => {
    const { rerender } = render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    expect(screen.getAllByRole('button', { name: 'notifications.bell' })).toHaveLength(1)
    const bell = screen.getByRole('button', { name: 'notifications.bell' })
    fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })

    act(() => { isWideDesktopValue = true; wideShellSubscribers.forEach((notify) => notify()) })
    rerender(<CalendarPage />)
    expect(screen.getByRole('button', { name: 'notifications.bell' })).toBe(bell)
    expect(screen.getByRole('button', { name: 'calendar.options' })).toHaveAttribute('aria-expanded', 'true')
    await waitForLazyContent()
    fireEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'calendar.showRecurringShort' }))
    expect(useUIStore.getState().calendarShowRecurring).toBe(false)
    expect(screen.getByRole('radio', { name: 'calendar.view.week' })).toHaveAttribute('aria-checked', 'true')

    act(() => { isWideDesktopValue = false; wideShellSubscribers.forEach((notify) => notify()) })
    rerender(<CalendarPage />)
    expect(screen.getAllByRole('button', { name: 'notifications.bell' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'notifications.bell' })).toBe(bell)
    expect(screen.getByRole('button', { name: 'calendar.options' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('radio', { name: 'calendar.view.week' })).toHaveAttribute('aria-checked', 'true')
  })



  it('keeps the day sheet for a selected week day', () => {
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    fireEvent.click(screen.getByTestId('week-day'))
    expect(screen.getByRole('button', { name: 'close-overlay' })).toBeInTheDocument()
    expect(calendarDayDetailProps.dateStr).toBe('2026-09-12')
  })

  it.each(['events', 'habit'])('closes the week day sheet before opening %s disclosure', (disclosure) => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    fireEvent.click(screen.getByTestId('week-day'))
    sheetTestControls.defer(true)
    try {
      fireEvent.click(screen.getByRole('button', { name: disclosure === 'events' ? 'open-events' : 'open-habit' }))
      expect(sheetTestControls.isDismissPending).toBe(true)
      expect(routerPush).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog')).toBeNull()
      act(() => sheetTestControls.completeDismissal())
      if (disclosure === 'habit') {
        expect(routerPush).toHaveBeenCalledWith('/habits/habit-1?date=2026-09-12')
        expect(screen.queryByRole('dialog')).toBeNull()
        return
      }
      expect(screen.getByRole('dialog')).toHaveAccessibleName('calendar.dayDetail.eventsTitle')
      expect(screen.queryByTestId('day-detail')).toBeNull()
      expect(screen.getByRole('radio', { name: 'calendar.view.week' })).toHaveAttribute('aria-checked', 'true')
      fireEvent.click(screen.getByRole('button', { name: 'close-overlay' }))
      act(() => sheetTestControls.completeDismissal())
      fireEvent.click(screen.getByTestId('week-day'))
      expect(calendarDayDetailProps.dateStr).toBe('2026-09-12')
    } finally { sheetTestControls.defer(false) }
  })

  it('returns from a later week to the month containing the selected day', () => {
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.week' }))
    for (let week = 0; week < 4; week += 1) fireEvent.click(screen.getByRole('button', { name: 'common.nextWeek' }))
    fireEvent.click(screen.getByTestId('visible-week-day'))
    expect(calendarDayDetailProps.dateStr).toBe('2026-10-08')

    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.month' }))
    expect(screen.getByRole('button', { name: /^October,/ })).toBeInTheDocument()
    expect(screen.getByText('calendar.futureMonth')).toBeInTheDocument()
  })

  it.each(['month', 'week', 'range', 'agenda'] as const)('keeps a working first navigation line in %s', (view) => {
    render(<CalendarPage />)
    if (view !== 'month') fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${view}` }))
    const previousLabel = view === 'month' ? 'common.previousMonth' : view === 'range' ? 'calendar.range.previous' : 'common.previousWeek'
    expect(periodTurn().querySelector(`button[aria-label="${previousLabel}"]`)).not.toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'calendar.view.switchLabel' })).toBeInTheDocument()
  })

  it('shows only the range navigation in range view', () => {
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.range' }))
    expect(screen.queryByTestId('calendar-header')).toBeNull()
    expect(screen.getByTestId('range-view')).toBeInTheDocument()
  })


  it('keeps exactly one recurring setting on an entry-bearing future day at wide desktop', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 0, 10))
    isWideDesktopValue = true
    const todayKey = getMockAccountDateKey()
    const futureDay = '2026-02-05'
    calendarGridSelectionDate = futureDay
    monthQueryState.dayMap = new Map([
      [todayKey, [monthEntry('current-recurring', 'upcoming')]],
      [futureDay, [monthEntry('future-recurring', 'upcoming')]],
    ])
    render(<CalendarPage />)

    expect(screen.getByTestId('day-detail')).toBeDefined()
    expect(screen.queryByRole('switch', { name: 'calendar.showRecurring' })).not.toBeInTheDocument()

    await act(async () => {
      fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
      await vi.advanceTimersByTimeAsync(0)
    })
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'calendar.showRecurringShort' }))
    fireEvent.click(screen.getByTestId('calendar-header'))

    expect(screen.getByText('calendar.futureMonth')).toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'calendar.showRecurring' })).not.toBeInTheDocument()
  })

  it('logs a selected writable day with its selected date', async () => {
    isWideDesktopValue = true
    const entry: CalendarDayEntry = {
      habitId: 'habit-1',
      title: 'Read',
      status: 'upcoming',
      isBadHabit: false,
      dueTime: null,
      isOneTime: false,
    }
    const selectedDate = getMockAccountDateKey()
    monthQueryState.dayMap = new Map([[selectedDate, [entry]]])
    render(<CalendarPage />)

    await calendarDayDetailProps.onEntryChange?.(entry, true)

    expect(calendarDayDetailProps.loggable).toBe(true)
    expect(logHabitMutateAsync).toHaveBeenCalledWith({
      habitId: 'habit-1',
      date: selectedDate,
      intent: 'log',
    })
  })

  it("passes only the selected day's Google events to the day detail", () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    const selectedDay = formatAPIDate(new Date())
    calendarEventsQueryState.data = {
      status: 'connected',
      events: [
        {
          id: 'selected-event',
          title: 'Team meeting',
          description: null,
          startDate: selectedDay,
          startTime: '09:00',
          endTime: null,
          isRecurring: false,
          recurrenceRule: null,
          reminders: [],
        },
        {
          id: 'other-event',
          title: 'Tomorrow',
          description: null,
          startDate: '2099-01-01',
          startTime: '10:00',
          endTime: null,
          isRecurring: false,
          recurrenceRule: null,
          reminders: [],
        },
      ],
    }
    isWideDesktopValue = true

    render(<CalendarPage />)

    expect(calendarDayDetailProps.calendarEvents?.map((event) => event.id)).toEqual([
      'selected-event',
    ])
    expect(calendarEventsTimeZone).toBe('UTC')
  })

  it('passes a failed Google events query to the selected-day panel', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    calendarEventsQueryState.data = undefined
    calendarEventsQueryState.error = new Error('calendar events unavailable')
    isWideDesktopValue = true

    render(<CalendarPage />)

    expect(calendarDayDetailProps.calendarEventsState).toBe('failed')
    calendarDayDetailProps.onRetryCalendarEvents?.()
    expect(calendarEventsQueryState.refetch).toHaveBeenCalledTimes(1)
  })

  it('passes a revoked Google authorization to the selected-day panel', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    calendarEventsQueryState.data = { status: 'not-connected' }
    isWideDesktopValue = true

    render(<CalendarPage />)

    expect(calendarDayDetailProps.calendarEventsState).toBe('not-connected')
    expect(calendarDayDetailProps.calendarEvents).toEqual([])
    act(() => { calendarDayDetailProps.onReconnectCalendarEvents?.() })
    expect(screen.getByRole('button', { name: 'close-overlay' })).toBeInTheDocument()
    expect(routerPush).not.toHaveBeenCalledWith('/calendar-sync')
  })

  it('opens the review sheet from a review notification route', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    calendarRouteSearch = 'mode=review'
    render(<CalendarPage />)
    expect(screen.getByTestId('calendar-import-content')).toHaveAttribute('data-review', 'true')
  })

  it('opens review targets after the initial account binding', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    const view = render(<CalendarPage />)
    act(() => holdAccount('review-target-account'))
    calendarRouteSearch = 'mode=review'
    view.rerender(<CalendarPage />)
    expect(screen.getByTestId('calendar-import-content')).toHaveAttribute('data-review', 'true')
    expect(routerReplace).not.toHaveBeenCalled()
  })

  it('retires a review request observed before the account binds', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    calendarRouteSearch = 'mode=review'
    render(<CalendarPage />)
    expect(screen.getByTestId('calendar-import-content')).toBeInTheDocument()
    act(() => holdAccount('next-review-target-account'))
    expect(screen.queryByTestId('calendar-import-content')).not.toBeInTheDocument()
    expect(routerReplace).toHaveBeenCalledWith('/calendar', { scroll: false })
  })

  it('passes a resolved empty Google events query as ready', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true }
    isWideDesktopValue = true

    render(<CalendarPage />)

    expect(calendarDayDetailProps.calendarEventsState).toBe('ready')
    expect(calendarDayDetailProps.calendarEvents).toEqual([])
  })


  it('seeds sync state without placing sync controls in day detail', () => {
    profileQueryState.profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: true,
      hasGoogleConnection: true, googleCalendarAutoSyncEnabled: true,
      googleCalendarAutoSyncStatus: 'Idle', googleCalendarLastSyncedAt: '2026-09-12T09:12:00Z' }
    render(<CalendarPage />)
    expect(autoSyncQueryOptions?.initialData).toEqual(autoSyncState)
    expect(calendarDayDetailProps.autoSyncState).toBeUndefined()
    expect(calendarDayDetailProps.onCalendarAutoSyncChange).toBeUndefined()
    expect(screen.queryByRole('switch', { name: 'calendar.dayDetail.autoSync' })).toBeNull()
  })

  it('keeps the calendar usable and offers habit creation for an empty current month', () => {
    monthQueryState.dayMap = new Map()
    render(<CalendarPage />)

    expect(screen.getByTestId('calendar-month-empty')).toBeDefined()
    expect(screen.getByTestId('calendar-header')).toBeDefined()
    expect(screen.getByText('calendar.emptyMonth')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'habits.createHabit' }))
    expect(routerPush).toHaveBeenCalledWith(expect.stringMatching(/^\/habits\/new\?date=\d{4}-\d{2}-\d{2}&from=%2Fcalendar$/))
    expect(screen.queryByTestId('calendar-legend')).toBeNull()
    expect(screen.queryByTestId('month-stats')).toBeNull()
  })

  it('explains an offline empty-month create request in the month feedback', () => {
    monthQueryState.dayMap = new Map()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    render(<CalendarPage />)
    fireEvent.click(screen.getByRole('button', { name: 'habits.createHabit' }))
    expect(screen.getByText('offline.create.reason')).toBeVisible()
    fireEvent.click(screen.getByTestId('calendar-header'))
    expect(screen.queryByRole('button', { name: 'habits.createHabit' })).toBeNull()
    expect(screen.queryByText('offline.create.reason')).toBeNull()
  })

  it('keeps paging available but removes creation for a future month', () => {
    monthQueryState.dayMap = new Map()
    render(<CalendarPage />)

    fireEvent.click(screen.getByTestId('calendar-header'))

    expect(screen.getByTestId('calendar-month-empty')).toBeDefined()
    expect(screen.getByText('calendar.futureMonth')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'habits.createHabit' })).toBeNull()
    expect(screen.queryByTestId('month-stats')).toBeNull()
  })


  it('shows the legend once the month has a scheduled entry', () => {
    monthQueryState.dayMap = new Map([[getMockAccountDateKey(), [{
      habitId: 'habit-1',
      title: 'Habit',
      status: 'upcoming',
      isBadHabit: false,
      dueTime: '08:00',
      isOneTime: false,
    }]]])
    render(<CalendarPage />)

    expect(screen.queryByTestId('calendar-legend')).toBeNull()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('button', { name: 'calendar.legendTitle' }))
    expect(screen.getByTestId('calendar-legend')).toBeDefined()
    expect(calendarStatsProps.loading).toBe(false)
  })

  it('shows a retryable error card when the calendar query fails', () => {
    monthQueryState.error = 'network down'
    const page = render(<CalendarPage />)

    expect(useUIStore.getState().calendarHasError).toBe(true)
    expect(screen.queryByTestId('month-view')).toBeNull()
    expect(screen.getByText('calendar.loadError')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'calendar.retry' }))
    expect(monthQueryState.refresh).toHaveBeenCalledTimes(1)
    page.unmount()
    expect(useUIStore.getState().calendarHasError).toBe(false)
  })

  it('removes recurring habits from the month and shows its honest empty state', () => {
    const todayKey = getMockAccountDateKey()
    monthQueryState.dayMap = new Map([[todayKey, [{
      habitId: 'recurring',
      title: 'Recurring habit',
      status: 'upcoming',
      isBadHabit: false,
      dueTime: '08:00',
      isOneTime: false,
    }]]])
    render(<CalendarPage />)

    expect(screen.getByTestId('day-detail')).toBeDefined()
    expect(screen.getByTestId('month-stats')).toBeDefined()
    expect(screen.queryByRole('switch', { name: 'calendar.showRecurring' })).not.toBeInTheDocument()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('switch', { name: 'calendar.showRecurringShort' }))

    expect(screen.queryByTestId('calendar-grid')).toBeNull()
    expect(screen.getByText('calendar.emptyMonth')).toBeDefined()
  })

  it('removes the recurring habits of the chosen range day when recurring is turned off', () => {
    const todayKey = getMockAccountDateKey()
    rangeDayMap = new Map([[todayKey, [{
      habitId: 'recurring',
      title: 'Recurring habit',
      status: 'upcoming',
      isBadHabit: false,
      dueTime: '08:00',
      isOneTime: false,
    }]]])
    heldQueries.realDayDetail = true
    render(<CalendarPage />)

    fireEvent.click(screen.getByRole('radio', { name: 'calendar.view.range' }))
    expect(screen.getByText('Recurring habit')).toBeInTheDocument()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('switch', { name: 'calendar.showRecurringShort' }))

    expect(screen.queryByText('Recurring habit')).not.toBeInTheDocument()
    expect(screen.getByText('calendar.noHabitsScheduled')).toBeInTheDocument()
    heldQueries.realDayDetail = false
  })

  it('moves the focus to the page of a day and closes that page with Escape', () => {
    render(<CalendarPage />)
    fireEvent.click(screen.getByTestId('month-view'))
    expect(screen.getByRole('button', { name: 'common.goBack' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('button', { name: 'common.goBack' })).not.toBeInTheDocument()
    expect(screen.getByTestId('month-view')).toBeInTheDocument()
  })

  it('matches mobile by paging a 61px by 45px drag after the 60px boundary', () => {
    render(<CalendarPage />)
    const initialMonth = calendarDataCalls.mock.calls.at(-1)?.[0] as Date
    const initialCallCount = calendarDataCalls.mock.calls.length
    const drag = (deltaX: number, deltaY = 0) => {
      const target = screen.queryByTestId('month-view') ?? screen.getByTestId('calendar-month-empty')
      fireEvent.touchStart(target, { touches: [{ clientX: 100, clientY: 20 }] })
      fireEvent.touchEnd(target, {
        changedTouches: [{ clientX: 100 + deltaX, clientY: 20 + deltaY }],
      })
    }

    drag(-59)
    expect(calendarDataCalls).toHaveBeenCalledTimes(initialCallCount)

    drag(-61, 45)
    expect((calendarDataCalls.mock.calls.at(-1)?.[0] as Date).getMonth())
      .toBe((initialMonth.getMonth() + 1) % 12)

    drag(61)
    expect((calendarDataCalls.mock.calls.at(-1)?.[0] as Date).getMonth())
      .toBe(initialMonth.getMonth())
  })

  describe('account replacement', () => {
    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn())
      holdAccount('user-1')
    })

    afterEach(() => vi.unstubAllGlobals())

    it.each(['week', 'range', 'agenda'])('resets the %s period only on account replacement', async (view) => {
      const profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: false }
      profileQueryState.profile = profile
      render(<CalendarPage />)
      fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${view}` }))
      const current = () => screen.getByRole('button', { name: /^calendar.period.goToCurrent/ })
      const initialPeriod = current().textContent
      fireEvent.click(screen.getByRole('button', { name: view === 'range' ? 'calendar.range.previous' : 'common.nextWeek' }))
      const browsedPeriod = current().textContent
      expect(browsedPeriod).not.toBe(initialPeriod)

      await recoverSameAccount('user-1')
      expect(current()).toHaveTextContent(browsedPeriod!)

      await replaceAccountWith('user-2')
      expect(current()).toHaveTextContent(initialPeriod!)
      expect(screen.getByRole('radio', { name: `calendar.view.${view}` })).toHaveAttribute('aria-checked', 'true')
    })

    it.each(['agenda', 'week'] as const)('clears the %s entry details on account replacement while preserving same-account recovery', async (view) => {
      const profile = { weekStartDay: 1, timeZone: 'UTC', hasProAccess: false }
      profileQueryState.profile = profile
      const title = 'Previous account private habit'
      rangeDayMap = new Map([[formatAPIDate(new Date()), [{
        ...monthEntry('private-habit', 'upcoming'), title, dueTime: '09:00',
      }]]])
      const page = render(<CalendarPage />)
      fireEvent.click(screen.getByRole('radio', { name: `calendar.view.${view}` }))
      if (view === 'week') fireEvent.click(screen.getByTestId('week-day'))
      else fireEvent.click(screen.getByRole('button', { name: 'calendar.entryLabel' }))
      const opened = () => screen.getByRole('dialog', view === 'week' ? undefined : { name: 'calendar.entryDetails' })
      expect(opened()).toBeInTheDocument()
      if (view === 'agenda') expect(opened()).toHaveTextContent(title)

      await recoverSameAccount('user-1')
      expect(opened()).toBeInTheDocument()

      rangeDayMap = new Map()
      monthQueryState.dayMap = new Map()
      await replaceAccountWith('user-2')
      page.rerender(<CalendarPage />)
      expect.soft(screen.queryByRole('dialog')).toBeNull()
      expect.soft(document.body).not.toHaveTextContent(title)
      expect(screen.getByRole('radio', { name: `calendar.view.${view}` })).toHaveAttribute('aria-checked', 'true')
    })

    it('closes the day panel the previous account opened and returns to today', async () => {
      render(<CalendarPage />)
      pickGridDay()
      expect(screen.getByTestId('day-detail')).toBeInTheDocument()
      expect(calendarGridProps.selectedDateStr).toBe('2026-01-05')

      await replaceAccountWith('user-2')

      expect(screen.getByTestId('day-detail')).toBeInTheDocument()
      expect(calendarGridProps.selectedDateStr).toBe(formatAPIDate(new Date()))
    })

    it('keeps the day panel when the same account recovers from a rejected refresh', async () => {
      render(<CalendarPage />)
      pickGridDay()

      await recoverSameAccount('user-1')

      expect(screen.getByTestId('day-detail')).toBeInTheDocument()
      expect(calendarGridProps.selectedDateStr).toBe('2026-01-05')
    })
  })

  describe('defects of the calendar that a deep read found', () => {
    const entries = (...ids: string[]) => ids.map((id) => monthEntry(id, 'completed'))
    afterEach(() => { isWideDesktopValue = false; monthQueryState.error = null; monthQueryState.isLoading = false })

    it('shows the month that a person picks from the week view', () => {
      calendarRouteSearch = 'view=week'
      render(<CalendarPage />)
      fireEvent.click(screen.getByRole('button', { name: 'calendar.options' }))
      fireEvent.click(screen.getByText('calendar.monthPicker'))
      fireEvent.click(within(screen.getByRole('radiogroup', { name: 'calendar.monthPicker' })).getByRole('radio', { name: 'Jan' }))
      expect(screen.getByRole('radio', { name: 'calendar.view.month' })).toHaveAttribute('aria-checked', 'true')
      expect(calendarGridProps.selectedDateStr).toBe('2026-01-01')
    })

    it('keeps the 14 days open when a person chooses one of them', () => {
      calendarRouteSearch = 'view=range'
      render(<CalendarPage />)
      const day = within(screen.getByTestId('range-view')).getAllByRole('button').find((button) => button.getAttribute('aria-pressed') === 'false')!
      fireEvent.click(day)
      expect(screen.getByRole('radio', { name: 'calendar.view.range' })).toHaveAttribute('aria-checked', 'true')
      expect(screen.getByTestId('range-view')).toBeInTheDocument()
    })

    it('names the habits of the chosen day in the side column when the week no longer holds it', () => {
      isWideDesktopValue = true
      calendarRouteSearch = 'view=week'
      monthQueryState.dayMap = new Map([['2026-09-12', entries('read')]])
      rangeDayMap = new Map()
      render(<CalendarPage />)
      expect((calendarDayDetailProps as { entries?: CalendarDayEntry[] }).entries?.map((entry) => entry.habitId)).toEqual(['read'])
    })

    it('keeps the arrows and the grid while the next month loads', () => {
      render(<CalendarPage />)
      monthQueryState.isLoading = true
      monthQueryState.dayMap = new Map()
      const next = screen.getByRole('button', { name: 'common.nextMonth' })
      next.focus()
      fireEvent.click(next)
      expect(screen.getByTestId('calendar-grid')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'common.nextMonth' })).toBe(next)
      expect(next).toHaveFocus()
    })

    it('keeps the arrows when a month does not load', () => {
      monthQueryState.error = 'month unavailable'
      render(<CalendarPage />)
      expect(screen.getByText('calendar.loadError')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'common.previousMonth' }))
      expect(calendarDataCalls.mock.lastCall?.[0]).toEqual(new Date(2026, 7, 1))
    })

    it('shows the grid and the day of a month to come that has habits', () => {
      monthQueryState.dayMap = new Map([['2026-10-02', entries('read')]])
      calendarRouteSearch = 'date=2026-10-02'
      render(<CalendarPage />)
      expect(screen.getByTestId('calendar-grid')).toBeInTheDocument()
      expect(screen.getByTestId('day-detail')).toBeInTheDocument()
      expect(screen.getByText('calendar.futureMonth')).toBeInTheDocument()
    })

    it('says on a day page that the day did not load, never that nothing was due', () => {
      heldQueries.realDayDetail = true
      try {
        render(<CalendarPage />)
        monthQueryState.error = 'month unavailable'
        monthQueryState.dayMap = new Map()
        fireEvent.click(screen.getByTestId('month-view'))
        expect(screen.getByText('calendar.loadError')).toBeInTheDocument()
        expect(screen.queryByText(/nothingDue|noHabitsScheduled/)).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
        expect(monthQueryState.refresh).toHaveBeenCalled()
      } finally { heldQueries.realDayDetail = false }
    })

    it('returns from the day page to the month with Back', async () => {
      const { rerender } = render(<CalendarPage />)
      fireEvent.click(screen.getByTestId('month-view'))
      calendarRouteSearch = 'view=month&date=2026-01-05'
      rerender(<CalendarPage />)
      expect(screen.queryByTestId('calendar-grid')).toBeNull()
      act(() => { window.history.back() })
      expect(await screen.findByTestId('calendar-grid')).toBeInTheDocument()
    })

    it('does not build the month again when a person presses a day of it', () => {
      isWideDesktopValue = true
      calendarGridSelectionDate = '2026-09-10'
      try {
        render(<CalendarPage />)
        const month = calendarGridProps.currentMonth
        fireEvent.click(screen.getByTestId('month-view'))
        expect(calendarGridProps.selectedDateStr).toBe('2026-09-10')
        expect(calendarGridProps.currentMonth).toBe(month)
      } finally { calendarGridSelectionDate = '2026-01-05' }
    })
  })
})
