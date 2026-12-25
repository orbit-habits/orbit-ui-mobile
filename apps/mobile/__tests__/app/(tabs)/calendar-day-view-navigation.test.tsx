import React from 'react'
import { StyleSheet } from 'react-native'
import { buildCalendarMonthModel } from '@orbit/shared/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CalendarScreen from '@/app/(tabs)/calendar'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import type { CalendarAutoSyncState, CalendarDayEntry } from '@orbit/shared/types/calendar'

const mockPush = vi.fn()
const mockSetAutoSync = vi.fn(({ enabled }: { enabled: boolean }) => {
  autoSyncState = { ...autoSyncState, enabled }
  return Promise.resolve()
})

let calendarIsLoading = false
let profileHasProAccess = true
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
let calendarDayMap = new Map<string, CalendarDayEntry[]>()
const mockLogHabit = vi.fn(async () => {})
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: mockPush, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => '/calendar',
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({}),
}))

vi.mock('@/hooks/use-notifications', () => ({
  useNotifications: () => ({ notifications: [], unreadCount: 0 }),
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/calendar-sync/calendar-import-content', () => ({ CalendarImportContent: () => null }))


vi.mock('@/hooks/use-calendar-data', () => {

return { useCalendarData: () => ({
    dayMap: calendarDayMap,
    isLoading: calendarIsLoading,
    isFetching: false,
    error: null,
    refresh: vi.fn(),
  }),
  useCalendarRange: () => ({
    dayMap: new Map(),
    isLoading: calendarIsLoading,
    isFetching: false,
    error: null,
    refresh: vi.fn(),
  }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutateAsync: mockLogHabit }) }
})

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: {
      weekStartDay: 1,
      timeZone: 'UTC',
      hasProAccess: profileHasProAccess,
      hasGoogleConnection: true,
      googleCalendarAutoSyncEnabled: true,
      googleCalendarAutoSyncStatus: 'Idle',
      googleCalendarLastSyncedAt: '2026-09-12T09:12:00Z',
    },
  }),
}))

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (value: string) => value }),
}))

vi.mock('@/hooks/use-calendar-events', () => ({
  useCalendarEvents: () => ({
    data: { status: 'connected', events: [] },
  }),
}))

vi.mock('@/hooks/use-calendar-auto-sync', () => ({
  useCalendarAutoSyncState: (options?: {
    enabled?: boolean
    initialData?: CalendarAutoSyncState
  }) => {
    autoSyncQueryOptions = options
    return { data: autoSyncState }
  },
  useSetCalendarAutoSync: () => ({ mutateAsync: mockSetAutoSync }),
  useRunCalendarSyncNow: () => ({ mutateAsync: vi.fn(async () => {}) }),
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showError: vi.fn() }),
}))
vi.mock('@/hooks/use-offline', () => ({
  useOffline: () => ({ isOnline: true }),
}))



interface TestNode {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

interface TestTree {
  root: TestNode
}

const TestRenderer = require('react-test-renderer')

function pressButton(root: TestNode, label: string) {
  const node = root.findAll(
    (candidate) =>
      candidate.type === 'Pressable' &&
      candidate.findAll(
        (child) => child.type === 'Text' && child.props.children === label,
      ).length > 0,
  )[0]
  if (!node) throw new Error(`Button not found: ${label}`)
  const onPress = node.props.onPress
  if (typeof onPress !== 'function') throw new Error(`Button missing onPress: ${label}`)
  onPress()
}

function findGridDayCell(root: TestNode, dateStr: string) {
  const grid = root.findAll((candidate) => candidate.props.testID === 'calendar-grid')[0]
  const points = grid?.findAll((candidate) => candidate.type === 'Pressable' && candidate.props.accessibilityRole === 'button') ?? []
  const cell = points[Number(dateStr.slice(8)) - 1]
  if (!cell) throw new Error(`Day cell not found: ${dateStr}`)
  return cell
}

describe('CalendarScreen day-detail navigation (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 7, 15))
    vi.clearAllMocks()
    calendarIsLoading = false
    profileHasProAccess = true
    autoSyncState = {
      enabled: true,
      status: 'Idle',
      lastSyncedAt: '2026-09-12T09:12:00Z',
      hasGoogleConnection: true,
    }
    autoSyncQueryOptions = undefined
    calendarDayMap = new Map([['2026-08-03', [{ habitId: 'habit-0', title: 'Stretch', status: 'completed', isBadHabit: false, dueTime: null, isOneTime: false }]]])
    sheetTestControls.defer(true)
  })

  afterEach(() => {
    sheetTestControls.defer(false)
    vi.useRealTimers()
  })

  it('navigates directly from the inline selected day without opening a sheet', () => {
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<CalendarScreen />)
    })

    const dayCell = findGridDayCell(tree.root, '2026-08-15')
    TestRenderer.act(() => {
      ;(dayCell.props.onPress as () => void)()
    })

    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)

    TestRenderer.act(() => {
      pressButton(tree.root, 'calendar.goToDay')
    })

    expect(mockPush).toHaveBeenCalledTimes(1)
    const pushedHref = mockPush.mock.calls[0]?.[0] as string
    expect(pushedHref).toMatch(/^\/\?date=\d{4}-\d{2}-15$/)
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)
  })

  it('opens Orbit Pro directly from the inline free-plan day card', () => {
    profileHasProAccess = false
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<CalendarScreen />)
    })

    TestRenderer.act(() => {
      ;(findGridDayCell(tree.root, '2026-08-15').props.onPress as () => void)()
    })
    TestRenderer.act(() => {
      pressButton(tree.root, 'calendar.proBoundary.action')
    })

    expect(mockPush).toHaveBeenCalledOnce()
    expect(mockPush).toHaveBeenCalledWith('/upgrade')
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)
  })

  it('seeds sync state without placing sync controls in day detail', () => {
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarScreen />) })
    expect(autoSyncQueryOptions?.initialData).toEqual(autoSyncState)
    expect(tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'calendar.dayDetail.autoSync')).toHaveLength(0)
  })

  it('opens an older current-month day through its read-only selection path', () => {
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<CalendarScreen />)
    })

    const olderDay = findGridDayCell(tree.root, '2026-08-01')
    expect(olderDay.props.accessibilityLabel).toContain('calendar.dayCell.readOnly')
    TestRenderer.act(() => {
      ;(olderDay.props.onPress as () => void)()
    })
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)
    TestRenderer.act(() => {
      pressButton(tree.root, 'calendar.goToDay')
    })
    expect(mockPush).toHaveBeenCalledWith('/?date=2026-08-01')
  })

  it('returns from the page of a day to the month with the system back', () => {
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarScreen />) })
    const grids = () => tree.root.findAll((node) => node.props.testID === 'calendar-grid')
    TestRenderer.act(() => { (findGridDayCell(tree.root, '2026-08-01').props.onPress as () => void)() })
    expect(grids()).toHaveLength(0)
    let handled = false
    TestRenderer.act(() => { handled = dismissTopOverlay('system-back') })
    expect(handled).toBe(true)
    expect(grids().length).toBeGreaterThan(0)
    expect(dismissTopOverlay('system-back')).toBe(false)
  })

  it('logs a selected writable day with its selected date', () => {
    calendarDayMap = new Map([
      ['2026-08-15', [{
        habitId: 'habit-1',
        title: 'Read',
        status: 'upcoming',
        isBadHabit: false,
        dueTime: null,
        isOneTime: false,
      }]],
    ])
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<CalendarScreen />)
    })

    TestRenderer.act(() => {
      ;(findGridDayCell(tree.root, '2026-08-15').props.onPress as () => void)()
    })
    const checkRow = tree.root.findAll(
      (node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox',
    )[0]
    if (!checkRow) throw new Error('Writable day checkbox not found')
    TestRenderer.act(() => {
      ;(checkRow.props.onPress as () => void)()
    })

    expect(mockLogHabit).toHaveBeenCalledWith({
      habitId: 'habit-1',
      date: '2026-08-15',
      intent: 'log',
    })
  })

  it('chooses a day of the range in its place, with no sheet and no new page', () => {
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<CalendarScreen />)
    })

    TestRenderer.act(() => {
      pressButton(tree.root, 'calendar.view.range')
    })
    const range = tree.root.findAll((node) => node.props.testID === 'calendar-range-view')[0]!
    const isSelected = (day: { props: Record<string, unknown> }) => Boolean((day.props.accessibilityState as { selected?: boolean }).selected)
    const rangeDays = () => range.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button' && (node.props.accessibilityState as { selected?: boolean } | undefined)?.selected !== undefined)
    expect(rangeDays()).toHaveLength(14)
    expect(rangeDays().filter((day) => isSelected(day))).toHaveLength(1)
    expect(rangeDays().every((day) => typeof day.props.onPress === 'function')).toBe(true)
    const target = rangeDays().find((day) => !isSelected(day))!
    TestRenderer.act(() => { (target.props.onPress as () => void)() })
    expect(rangeDays().filter((day) => isSelected(day))).toHaveLength(1)
    expect(rangeDays().find((day) => isSelected(day))!.props.accessibilityLabel).toBe(target.props.accessibilityLabel)
    expect(tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.type === 'Sheet')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'calendar-day-detail')).toHaveLength(1)
    expect(mockPush).not.toHaveBeenCalled()
  })

  it.each([['week', 'page-skeleton-week'], ['agenda', 'page-skeleton-hours'], ['range', 'page-skeleton-range']] as const)('waits for the %s in its own shape, with no letters of a month', (view, testID) => {
    calendarIsLoading = true
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarScreen />) })
    TestRenderer.act(() => { pressButton(tree.root, `calendar.view.${view}`) })
    const region = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar')
    expect(region.map((node) => node.props.testID)).toEqual([testID])
    expect(region[0]!.findAll((node) => node.type === 'Text' && node.props.accessible === false)).toHaveLength(0)
  })

  it('keeps one named loading region with the weekday letters and no day to press', () => {
    calendarIsLoading = true
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<CalendarScreen />)
    })

    const loadingRegions = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar')
    expect(loadingRegions).toHaveLength(1)
    expect(loadingRegions[0]?.props).toMatchObject({ testID: 'page-skeleton-month', accessibilityLabel: 'calendar.loading', accessibilityState: { busy: true } })
    const letters = tree.root.findAll((node) => typeof node.type === 'string' && node.type === 'Text' && node.props.accessible === false).map((node) => node.props.children)
    expect(letters).toHaveLength(7)
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).toHaveLength(0)
  })
})
