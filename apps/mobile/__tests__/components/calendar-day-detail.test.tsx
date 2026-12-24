import { useUIStore } from '@/stores/ui-store'
import { filterRecurringEntries, buildCalendarDayMap } from '@orbit/shared/utils'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import type { CalendarMonthResponse } from '@orbit/shared/types/habit'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TFunction } from 'i18next'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { CalendarEventsDisplayState } from '@orbit/shared/utils'
import {
  getCalendarEntryMutationKey,
} from '@orbit/shared/hooks'
import { useCalendarEntryMutationLock } from '@/hooks/use-calendar-entry-mutation-lock'
import { createTokensV2 } from '@/lib/theme'
import { CalendarDayDetail } from '@/app/(tabs)/calendar/_components/calendar-day-detail'

const navigation = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => navigation }))

const TestRenderer = require('react-test-renderer')
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/hooks/use-calendars', () => ({
  useCalendars: () => ({ data: [{ id: 'family', name: 'Family calendar', accessRole: 'owner', primary: false, backgroundColor: null, isSynced: true }], isLoading: false, isError: false }),
  useSetSelectedCalendars: () => ({ mutateAsync: vi.fn(), mutate: vi.fn() }),
}))

const network = { isOnline: true }
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => network }))

vi.mock('@/components/ui/list-row', () => ({
  ListRow: (props: Record<string, unknown>) => React.createElement('ListRowMock', props),
}))

vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, variant = 'primary', ...props }: {
    children?: React.ReactNode
    variant?: string
  }) => React.createElement('PillButtonMock', { ...props, variant }, children),
}))

vi.unmock('@/components/ui/icons')
vi.mock('react-native-svg', async () => {
  const svg = await import('@/test-mocks/react-native-svg')
  return { ...svg, Svg: svg.default }
})

vi.mock('@/components/ui/input', () => ({
  Input: (props: Record<string, unknown>) => React.createElement('InputMock', props),
}))

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  children: TestNode[]
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

type Tree = {
  root: {
    findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
  }
  update: (element: React.ReactElement) => void
}

const translations: Record<string, string> = {
  'calendar.dayDetail.nothingDue': 'nothing due',
  'calendar.noHabitsScheduled': 'No habit was scheduled on this day.',
  'calendar.goToDay': en.calendar.goToDay,
  'calendar.status.completed': en.calendar.status.completed,
  'calendar.status.missed': en.calendar.status.missed,
  'calendar.status.indulged': en.calendar.status.indulged,
  'calendar.status.resisted': en.calendar.status.resisted,
  'calendar.status.upcoming': en.calendar.status.upcoming,
  'calendar.dayDetail.disconnectedTitle': 'Google Calendar disconnected',
  'calendar.dayDetail.disconnectedBody': 'Reconnect to see the events you can import.',
  'calendar.dayDetail.noEventsToImport': 'No Google Calendar events on this day.',
  'calendar.autoSync.reconnectCta': 'Reconnect',
}

const detailLocale = { language: 'en' }

const translate = ((key: string, params?: Record<string, unknown>) => {
  if (key === 'calendar.dayDetail.completionSummary') {
    return `${String(params?.done)} of ${String(params?.total)} logged`
  }
  const boundary = detailLocale.language === 'en' ? en.calendar.proBoundary : ptBR.calendar.proBoundary
  if (key === 'calendar.proBoundary.title') return boundary.title
  if (key === 'calendar.proBoundary.body') return boundary.body
  if (key === 'calendar.proBoundary.action') return boundary.action
  return translations[key] ?? key
}) as unknown as TFunction

function makeEntry(overrides: Partial<CalendarDayEntry> = {}): CalendarDayEntry {
  return {
    habitId: '1',
    title: 'Meditate',
    status: 'completed',
    isBadHabit: false,
    dueTime: '08:00',
    isOneTime: false,
    ...overrides,
  }
}

interface RenderDetailProps {
  selectedDate?: string
  entries?: CalendarDayEntry[]
  calendarEvents?: CalendarSyncEvent[]
  calendarEventsState?: CalendarEventsDisplayState
  onRetryCalendarEvents?: () => void
  onReconnectCalendarEvents?: () => void
  onOpenCalendarImport?: (eventId: string | null) => void
  onViewPro?: () => void
  loggable?: boolean
  onEntryChange?: (entry: CalendarDayEntry, checked: boolean) => Promise<void>
  onGoToDay?: () => void
  onCreateHabit?: () => void
  createRefused?: boolean
  onOpenEvents?: () => void
}

function CalendarDayDetailHarness({
  selectedDate = '2025-06-15',
  entries = [],
  calendarEvents = [],
  calendarEventsState = 'ready',
  onRetryCalendarEvents = () => {},
  onReconnectCalendarEvents = () => {},
  onOpenCalendarImport = () => {},
  onViewPro = () => {},
  loggable = false,
  onEntryChange = async () => {},
  onGoToDay = () => {},
  onCreateHabit,
  createRefused = false,
  onOpenEvents,
}: RenderDetailProps): React.ReactElement {
  const showRecurring = useUIStore(state => state.calendarShowRecurring)
  const filteredEntries = filterRecurringEntries(entries, showRecurring)
  const tokens = createTokensV2('purple', 'dark')
  const sourceEntryStates = React.useMemo(
    () => new Map(entries.map((entry) => [
      getCalendarEntryMutationKey(selectedDate, entry.habitId),
      entry.status === 'completed',
    ])),
    [entries, selectedDate],
  )
  const { pendingEntryStates, startEntryMutation } = useCalendarEntryMutationLock(
    sourceEntryStates,
  )

  function changeEntry(entry: CalendarDayEntry, checked: boolean) {
    return startEntryMutation(
      getCalendarEntryMutationKey(selectedDate, entry.habitId),
      checked,
      () => onEntryChange(entry, checked),
    )
  }

  return (
    <>
    <CalendarDayDetail
      key={selectedDate}
      selectedDate={selectedDate}
      title='Sunday, Jun 15'
      filteredEntries={filteredEntries}
      calendarEvents={calendarEvents}
      calendarEventsState={calendarEventsState}
      onRetryCalendarEvents={onRetryCalendarEvents}
      onOpenCalendarImport={onOpenCalendarImport}
      onReconnectCalendarEvents={onReconnectCalendarEvents}
      onViewPro={onViewPro}
      completedCount={filteredEntries.filter((entry) => entry.status === 'completed').length}
      loggable={loggable}
      pendingEntryStates={pendingEntryStates}
      onEntryChange={changeEntry}
      onGoToDay={onGoToDay}
      onCreateHabit={onCreateHabit}
      createRefused={createRefused}
      onOpenEvents={onOpenEvents}
      displayTime={(time) => time}
      t={translate}
      tokens={tokens}
    />
    </>
  )
}

function detailElement(props: RenderDetailProps = {}): React.ReactElement {
  return <CalendarDayDetailHarness {...props} />
}

function renderDetail(props: RenderDetailProps = {}): Tree {
  let tree: Tree
  TestRenderer.act(() => {
    tree = TestRenderer.create(detailElement(props))
  })
  return tree!
}

function nodes(tree: Tree, type: unknown): TestNode[] {
  return tree.root.findAll((node) => node.type === type)
}


beforeEach(() => useUIStore.setState({ calendarShowRecurring: true }))

const textsOf = (tree: Tree) => nodes(tree, 'Text').map((node) => node.props.children)
const openers = (tree: Tree) => nodes(tree, 'Pressable').filter((node) => node.props.accessibilityRole === 'button')
const checks = (tree: Tree) => nodes(tree, 'Pressable').filter((node) => node.props.accessibilityRole === 'checkbox')
const dots = (tree: Tree) => tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityRole === 'image')
const press = (node: TestNode | undefined) => TestRenderer.act(() => { (node?.props.onPress as () => void)() })
const rowFor = (tree: Tree, label: string) => openers(tree).find((node) => node.props.accessibilityLabel === label)
const event = (id: string, title: string, overrides: Partial<CalendarSyncEvent> = {}): CalendarSyncEvent => ({ id, title, description: null, startDate: '2025-06-15', startTime: '09:00', endTime: null, isRecurring: false, recurrenceRule: null, reminders: [], ...overrides })

describe('CalendarDayDetail (mobile)', () => {
  it.each([false, true])('opens the selected dated habit without a title sheet with loggable=%s', (loggable) => {
    navigation.push.mockClear()
    const tree = renderDetail({ selectedDate: '2025-06-14', entries: [makeEntry({ title: 'Read' })], loggable })
    press(rowFor(tree, `Read, ${en.calendar.status.completed}`))
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith({ pathname: '/habits/[id]', params: { id: '1', date: '2025-06-14' } })
    expect(nodes(tree, 'Sheet')).toHaveLength(0)
  })

  it.each([false, true])('carries the schedule emoji of a habit and none for a habit without one with loggable=%s', (loggable) => {
    const date = '2025-06-15'
    const entries = buildCalendarDayMap({ habits: [
      createMockHabitScheduleItem({ id: 'emoji', title: 'Read', emoji: '📚', scheduledDates: [date], instances: [] }),
      createMockHabitScheduleItem({ id: 'fallback', title: 'Walk', emoji: null, scheduledDates: [date], instances: [] }),
    ], logs: {} }, { from: date, to: date }).get(date)!
    const texts = textsOf(renderDetail({ entries, loggable }))
    expect(texts).toContain('📚')
    expect(texts).toContain('Walk')
  })

  it('keeps the summary for the screen reader, its own no-habits line and the way to create a habit when the day is empty', () => {
    const onCreateHabit = vi.fn()
    const tree = renderDetail({ onCreateHabit })
    const texts = textsOf(tree)
    expect(texts).toContain('nothing due')
    expect(texts).toContain('No habit was scheduled on this day.')
    expect(nodes(tree, 'PillButtonMock').find((node) => node.props.children === 'habits.createHabit')?.props.variant).toBe('ghost')
    TestRenderer.act(() => (nodes(tree, 'PillButtonMock')[0]!.props.onClick as () => void)())
    expect(onCreateHabit).toHaveBeenCalledOnce()
  })

  it('says that creating is not possible offline instead of hiding the way to create', () => {
    expect(textsOf(renderDetail({ createRefused: true }))).toContain('offline.create.reason')
  })

  it('counts the logged habits in the summary', () => {
    const tree = renderDetail({ entries: [makeEntry({ title: 'Read' }), makeEntry({ habitId: '2', title: 'Walk', status: 'missed' })] })
    expect(textsOf(tree)).toContain('1 of 2 logged')
    expect(nodes(tree, 'Text').find((node) => node.props.children === 'Sunday, Jun 15')?.props.accessibilityRole).toBe('header')
  })

  it('opens timed and all-day events without an import pill', () => {
    const onOpenCalendarImport = vi.fn()
    const tree = renderDetail({ onOpenCalendarImport, calendarEvents: [
      event('event-1', 'Team meeting', { calendarName: 'Work' }),
      event('event-2', 'Holiday', { startTime: null, calendarName: 'Work' }),
    ] })
    expect(rowFor(tree, 'Team meeting, 09:00')).toBeDefined()
    press(rowFor(tree, 'Holiday, calendar.timeGrid.allDay'))
    expect(onOpenCalendarImport).toHaveBeenCalledWith('event-2')
    expect(nodes(tree, 'PillButtonMock')).toHaveLength(0)
  })

  it('renders a failed events request with a retry instead of the empty result', () => {
    const onRetryCalendarEvents = vi.fn()
    const tree = renderDetail({ entries: [makeEntry()], calendarEventsState: 'failed', onRetryCalendarEvents })
    expect(textsOf(tree).filter((value) => value === 'calendar.fetchError')).toHaveLength(1)
    expect(textsOf(tree)).not.toContain('No Google Calendar events on this day.')
    TestRenderer.act(() => (nodes(tree, 'ListRowMock').find((row) => row.props.title === 'common.retry')?.props.onClick as () => void)())
    expect(onRetryCalendarEvents).toHaveBeenCalledOnce()
  })

  it('renders the events loading note alone', () => {
    const texts = textsOf(renderDetail({ entries: [makeEntry()], calendarEventsState: 'loading' }))
    expect(texts).toContain('calendar.fetchingEvents')
    expect(texts).not.toContain('calendar.fetchError')
  })

  it('draws no Calendars row and no notice when Google is not connected: Calendars opens from the options menu', () => {
    const tree = renderDetail({ calendarEventsState: 'not-connected', entries: [makeEntry()] })
    expect(textsOf(tree)).toContain('Meditate')
    expect(nodes(tree, 'ListRowMock').some((row) => row.props.title === 'calendar.calendars.title')).toBe(false)
    expect(nodes(tree, 'PillButtonMock')).toHaveLength(0)
  })

  it.each(['en', 'pt-BR'])('shows the drawn free account notice in %s with one way to Pro', (locale) => {
    detailLocale.language = locale
    try {
      const copy = locale === 'en' ? en.calendar.proBoundary : ptBR.calendar.proBoundary
      const onViewPro = vi.fn()
      const tree = renderDetail({ entries: [makeEntry()], calendarEventsState: 'pro-boundary', onViewPro })
      expect(textsOf(tree)).toContain('Meditate')
      expect(textsOf(tree)).toContain(`${copy.title} ${copy.body}`)
      const actions = nodes(tree, 'PillButtonMock')
      expect(actions).toHaveLength(1)
      expect(actions[0]!.props).toMatchObject({ children: copy.action, size: 'sm', variant: 'primary' })
      TestRenderer.act(() => (actions[0]!.props.onClick as () => void)())
      expect(onViewPro).toHaveBeenCalledOnce()
      expect(nodes(tree, 'ListRowMock').some((node) => node.props.title === 'calendar.calendars.title')).toBe(false)
    } finally {
      detailLocale.language = 'en'
    }
  })

  it.each(['ready', 'not-connected'] as const)('keeps the Pro day without a notice in %s', (calendarEventsState) => {
    const tree = renderDetail({ entries: [makeEntry()], calendarEventsState })
    expect(textsOf(tree)).toContain('Meditate')
    expect(textsOf(tree).some((value) => String(value).includes(en.calendar.proBoundary.title))).toBe(false)
    if (calendarEventsState === 'ready') {
      expect(textsOf(tree)).toContain('calendar.dayDetail.eventsTitle')
      expect(textsOf(tree)).toContain('No Google Calendar events on this day.')
    } else {
      expect(nodes(tree, 'ListRowMock').some((node) => node.props.title === 'calendar.calendars.title')).toBe(false)
    }
  })

  it('renders the empty events state after an empty response resolves', () => {
    const texts = textsOf(renderDetail({ entries: [makeEntry()], calendarEventsState: 'ready' }))
    expect(texts.filter((value) => value === 'No Google Calendar events on this day.')).toHaveLength(1)
    expect(texts).not.toContain('calendar.fetchError')
  })

  it('labels an unlogged ordinary row like a missed row and shows each hour', () => {
    const tree = renderDetail({
      entries: [
        makeEntry({ title: 'Read' }),
        makeEntry({ habitId: '2', title: 'Walk', status: 'missed' }),
        makeEntry({ habitId: '3', title: 'Swim', status: 'upcoming' }),
      ],
    })
    expect(openers(tree).map((row) => row.props.accessibilityLabel)).toEqual(['Read, done', 'Walk, not logged', 'Swim, scheduled'])
    expect(dots(tree).map((dot) => dot.props.accessibilityLabel)).toEqual(['done', 'not logged', 'scheduled'])
    expect(checks(tree)).toHaveLength(0)
    expect(textsOf(tree).filter((value) => value === '08:00')).toHaveLength(3)
  })

  it('labels an unlogged avoid-habit row like a resisted row', () => {
    const tree = renderDetail({
      entries: [
        makeEntry({ title: 'Sweets', isBadHabit: true }),
        makeEntry({ habitId: '2', title: 'Smoking', isBadHabit: true, status: 'missed' }),
        makeEntry({ habitId: '3', title: 'Beer', isBadHabit: true, status: 'upcoming' }),
      ],
    })
    expect(dots(tree).map((dot) => dot.props.accessibilityLabel)).toEqual(['indulged', 'resisted', 'scheduled'])
  })

  it('draws a round check on a loggable day and reports the requested state', () => {
    const entry = makeEntry({ title: 'Read' })
    const onEntryChange = vi.fn(async () => {})
    const tree = renderDetail({ entries: [entry], loggable: true, onEntryChange })
    expect(checks(tree)).toHaveLength(1)
    expect(checks(tree)[0]!.props).toMatchObject({ accessibilityLabel: 'Read', accessibilityState: { checked: true, disabled: false } })
    expect(dots(tree)).toHaveLength(0)
    press(checks(tree)[0])
    expect(onEntryChange).toHaveBeenCalledWith(entry, false)
  })

  it.each(['upcoming', 'completed'] as const)('shows the matching check state for %s day rows', (status) => {
    const tree = renderDetail({ entries: [makeEntry({ title: 'Read', status })], loggable: true })
    expect(checks(tree)[0]!.props.accessibilityState).toMatchObject({ checked: status === 'completed' })
  })

  it('keeps each row at least 56 high with its own open target', () => {
    const tree = renderDetail({ entries: [makeEntry({ title: 'Read' })], loggable: true })
    const row = rowFor(tree, 'Read, done')!
    expect(Object.assign({}, ...[row.props.style].flat(2))).toMatchObject({ minHeight: 56 })
  })

  it('keeps current-day unchecks upcoming before their writes settle', () => {
    const tree = renderDetail({
      entries: [makeEntry({ title: 'Read' }), makeEntry({ habitId: '2', title: 'Sweets', isBadHabit: true })],
      loggable: true,
      onEntryChange: () => new Promise<void>(() => {}),
    })
    TestRenderer.act(() => { for (const check of checks(tree)) (check.props.onPress as () => void)() })
    expect(textsOf(tree).filter((value) => value === '08:00')).toHaveLength(2)
    expect(checks(tree).map((check) => check.props.accessibilityState)).toEqual([{ checked: false, disabled: true }, { checked: false, disabled: true }])
  })

  it('refuses a second request when source reconciliation lands mid-toggle', () => {
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => new Promise<void>(() => {}))
    const tree = renderDetail({ entries: [entry], loggable: true, onEntryChange })
    press(checks(tree)[0])
    TestRenderer.act(() => { tree.update(detailElement({ entries: [{ ...entry, status: 'completed' }], loggable: true, onEntryChange })) })
    press(checks(tree)[0])
    expect(onEntryChange).toHaveBeenCalledTimes(1)
  })

  it('shows the next day server state without carrying over a pending toggle', () => {
    const dayAEntry = makeEntry({ title: 'Read', status: 'missed' })
    const dayBEntry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => new Promise<void>(() => {}))
    const tree = renderDetail({ entries: [dayAEntry], loggable: true, onEntryChange })
    press(checks(tree)[0])
    TestRenderer.act(() => { tree.update(detailElement({ selectedDate: '2025-06-16', entries: [dayBEntry], loggable: true, onEntryChange })) })
    expect(checks(tree)[0]!.props.accessibilityState).toEqual({ checked: false, disabled: false })
    press(checks(tree)[0])
    expect(onEntryChange).toHaveBeenCalledTimes(2)
    expect(onEntryChange).toHaveBeenLastCalledWith(dayBEntry, true)
  })

  it('keeps a returning day locked until its pending toggle settles', async () => {
    let resolveChange: (() => void) | undefined
    const pendingChange = new Promise<void>((resolve) => { resolveChange = resolve })
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => pendingChange)
    const tree = renderDetail({ entries: [entry], loggable: true, onEntryChange })
    press(checks(tree)[0])
    TestRenderer.act(() => { tree.update(detailElement({ selectedDate: '2025-06-16', entries: [entry], loggable: true, onEntryChange })) })
    TestRenderer.act(() => { tree.update(detailElement({ entries: [entry], loggable: true, onEntryChange })) })
    expect(checks(tree)[0]!.props.accessibilityState).toMatchObject({ disabled: true })
    press(checks(tree)[0])
    expect(onEntryChange).toHaveBeenCalledTimes(1)
    await TestRenderer.act(async () => { resolveChange?.(); await pendingChange })
    expect(checks(tree)[0]!.props.accessibilityState).toMatchObject({ disabled: true })
    press(checks(tree)[0])
    expect(onEntryChange).toHaveBeenCalledTimes(1)
    TestRenderer.act(() => { tree.update(detailElement({ entries: [{ ...entry, status: 'completed' }], loggable: true, onEntryChange })) })
    expect(checks(tree)[0]!.props.accessibilityState).toMatchObject({ disabled: false })
  })

  it.each([['changes identity', true], ['stays identical', false]])('restores and enables a returned day when rejected source data %s', async (_name, changes) => {
    let rejectChange: ((reason?: unknown) => void) | undefined
    const pendingChange = new Promise<void>((_resolve, reject) => { rejectChange = reject })
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => pendingChange)
    const tree = renderDetail({ entries: [entry], loggable: true, onEntryChange })
    press(checks(tree)[0])
    TestRenderer.act(() => { tree.update(detailElement({ selectedDate: '2025-06-16', entries: [entry], loggable: true, onEntryChange })) })
    TestRenderer.act(() => { tree.update(detailElement({ entries: [entry], loggable: true, onEntryChange })) })
    await TestRenderer.act(async () => { rejectChange?.(new Error('write failed')); await expect(pendingChange).rejects.toThrow('write failed') })
    expect(checks(tree)[0]!.props.accessibilityState).toEqual({ checked: false, disabled: false })
    if (changes) {
      TestRenderer.act(() => { tree.update(detailElement({ entries: [{ ...entry }], loggable: true, onEntryChange })) })
      expect(checks(tree)[0]!.props.accessibilityState).toMatchObject({ disabled: false })
    }
  })

  it('controls and serializes a row toggle, then rolls it back when the write fails', async () => {
    let rejectChange: ((reason?: unknown) => void) | undefined
    const pendingChange = new Promise<void>((_resolve, reject) => { rejectChange = reject })
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => pendingChange)
    const tree = renderDetail({ entries: [entry], loggable: true, onEntryChange })
    press(checks(tree)[0])
    expect(checks(tree)[0]!.props.accessibilityState).toEqual({ checked: true, disabled: true })
    press(checks(tree)[0])
    expect(onEntryChange).toHaveBeenCalledTimes(1)
    await TestRenderer.act(async () => { rejectChange?.(new Error('write failed')); await expect(pendingChange).rejects.toThrow('write failed') })
    expect(checks(tree)[0]!.props.accessibilityState).toEqual({ checked: false, disabled: false })
    TestRenderer.act(() => { tree.update(detailElement({ entries: [{ ...entry }], loggable: true, onEntryChange })) })
    expect(checks(tree)[0]!.props.accessibilityState).toMatchObject({ disabled: false })
  })

  it('routes the panel row through the supplied Today callback', () => {
    const onGoToDay = vi.fn()
    const tree = renderDetail({ onGoToDay })
    const routeRow = nodes(tree, 'ListRowMock').find((row) => row.props.accessibilityLabel === en.calendar.goToDay)
    expect(routeRow?.props).toMatchObject({ compact: true, icon: 'external-link', title: en.calendar.goToDay, textMode: 'label', chevron: false })
    TestRenderer.act(() => (routeRow?.props.onClick as () => void)())
    expect(onGoToDay).toHaveBeenCalledOnce()
  })

  it('searches a busy day only after opening its events sheet', () => {
    const tree = renderDetail({ calendarEvents: Array.from({ length: 21 }, (_, index) => event(`event-${index}`, `Event ${index}`)) })
    expect(nodes(tree, 'InputMock')).toHaveLength(0)
    const all = nodes(tree, 'ListRowMock').find((row) => row.props.accessibilityLabel === 'calendar.dayDetail.viewAllEvents')
    TestRenderer.act(() => (all?.props.onClick as () => void)())
    const search = nodes(tree, 'InputMock')[0]
    expect(search?.props.label).toBe('calendar.dayDetail.searchEvents')
    TestRenderer.act(() => (search?.props.onChange as (value: string) => void)('Event 20'))
    expect(openers(tree).filter((row) => row.props.accessibilityLabel === 'Event 20, 09:00')).toHaveLength(1)
    TestRenderer.act(() => (search?.props.onChange as (value: string) => void)('No such event'))
    expect(textsOf(tree).some((value) => String(value).startsWith('calendar.dayDetail.noMatchingEvents'))).toBe(true)
  })

  it.each([8, 21])('limits %i events to three tappable preview rows without sync controls', (count) => {
    const onOpenCalendarImport = vi.fn()
    const tree = renderDetail({ onOpenCalendarImport, calendarEvents: Array.from({ length: count }, (_, index) => event(`preview-${index}`, `Preview ${index}`)) })
    expect(openers(tree).filter((row) => String(row.props.accessibilityLabel).startsWith('Preview'))).toHaveLength(3)
    expect(nodes(tree, 'PillButtonMock')).toHaveLength(0)
    press(rowFor(tree, 'Preview 0, 09:00'))
    expect(onOpenCalendarImport).toHaveBeenCalledWith('preview-0')
    expect(nodes(tree, 'ListRowMock').find((row) => row.props.accessibilityLabel === 'calendar.dayDetail.viewAllEvents')?.props).toMatchObject({ title: 'calendar.dayDetail.viewAllEventsLabel', value: `(${count})` })
  })
})

describe('CalendarDayDetail mixed-type family carry', () => {
  const loggedDate = '2026-09-28'
  function badParentWithGoodChildLog(): CalendarMonthResponse {
    return {
      habits: [
        createMockHabitScheduleItem({
          id: "bad-parent",
          title: "Bad parent",
          isBadHabit: true,
          frequencyUnit: "Week",
          dueDate: "2026-09-29",
          scheduledDates: ["2026-09-29"],
          instances: [{ date: "2026-09-29", status: "Pending", logId: null }],
          children: [
            createMockHabitScheduleChild({
              id: "good-child",
              title: "Good child",
              frequencyUnit: "Week",
              frequencyQuantity: 3,
              dueDate: "2026-10-19",
              scheduledDates: [loggedDate],
              isLoggedInRange: true,
              instances: [{ date: loggedDate, status: "Completed", logId: "good-child-log" }],
            }),
          ],
          hasSubHabits: true,
        }),
      ],
      logs: { "bad-parent": [] },
    };
  }

  it('labels a good sub-habit log under a bad parent as completed, not as a slip', () => {
    const dayMap = buildCalendarDayMap(badParentWithGoodChildLog(),
      { from: '2026-09-01', to: '2026-09-30' }, new Date('2026-09-29T12:00:00'))
    const tree = renderDetail({ selectedDate: loggedDate, entries: dayMap.get(loggedDate) ?? [] })
    expect(textsOf(tree)).toContain('Good child')
    expect(openers(tree).map((row) => row.props.accessibilityLabel)).toEqual([`Good child, ${en.calendar.status.completed}`])
    expect(dots(tree)[0]!.props.accessibilityLabel).toBe(en.calendar.status.completed)
    expect(dots(tree)[0]!.props.accessibilityLabel).not.toBe(en.calendar.status.indulged)
  })
})
