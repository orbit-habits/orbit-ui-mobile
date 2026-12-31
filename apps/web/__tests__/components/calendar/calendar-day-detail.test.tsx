import { personalText } from '@/__tests__/support/personal-text'
import { buildCalendarDayMap } from '@orbit/shared/utils'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import type { CalendarMonthResponse } from '@orbit/shared/types/habit'
import { useUIStore } from '@/stores/ui-store'
import { useMemo } from 'react'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import type { CalendarAutoSyncState, CalendarDayEntry } from '@orbit/shared/types/calendar'
import type { CalendarSyncEvent } from '@orbit/shared'
import type { CalendarEventsDisplayState } from '@orbit/shared/utils'
import {
  getCalendarEntryMutationKey,
} from '@orbit/shared/hooks'
import { useCalendarEntryMutationLock } from '@/hooks/use-calendar-entry-mutation-lock'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

const navigation = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => navigation }))

const detailLocale = vi.hoisted(() => ({ language: 'en' }))
vi.mock('@/hooks/use-calendars', () => ({
  useCalendars: () => ({ data: [{ id: 'family', name: 'Family calendar', accessRole: 'owner', primary: false, backgroundColor: null, isSynced: true }], isLoading: false, isError: false }),
  useSetSelectedCalendars: () => ({ mutateAsync: vi.fn(), mutate: vi.fn() }),
}))

const network = vi.hoisted(() => ({ isOnline: true }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: network.isOnline }) }))

const translations: Record<string, string> = {
  'calendar.dayDetail.nothingDue': 'nothing due',
  'calendar.noHabitsScheduled': 'No habit was scheduled on this day.',
  'calendar.goToDay': en.calendar.goToDay,
  'calendar.showRecurring': 'Show recurring habits',
  'calendar.status.completed': en.calendar.status.completed,
  'calendar.status.missed': en.calendar.status.missed,
  'calendar.status.indulged': en.calendar.status.indulged,
  'calendar.status.resisted': en.calendar.status.resisted,
  'calendar.dayDetail.disconnectedTitle': 'Google Calendar disconnected',
  'calendar.dayDetail.disconnectedBody': 'Reconnect to see the events you can import.',
  'calendar.dayDetail.noEventsToImport': 'No Google Calendar events on this day.',
  'calendar.autoSync.reconnectCta': 'Reconnect',
}

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    if (key === 'calendar.dayDetail.completionSummary') {
      return `${String(params?.done)} of ${String(params?.total)} logged`
    }
    if (key === 'dates.todayWithDate') return (detailLocale.language === 'en' ? en.dates.todayWithDate : ptBR.dates.todayWithDate).replace('{date}', String(params?.date))
    const boundary = detailLocale.language === 'en' ? en.calendar.proBoundary : ptBR.calendar.proBoundary
    if (key === 'calendar.proBoundary.title') return boundary.title
    if (key === 'calendar.proBoundary.body') return boundary.body
    if (key === 'calendar.proBoundary.action') return boundary.action
    return translations[key] ?? key
  },
  useLocale: () => detailLocale.language,
}))

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (time: string) => time }),
}))

import { CalendarDayDetail } from '@/components/calendar/calendar-day-detail'
import { CalendarHabitRow } from '@/components/calendar/calendar-habit-row'
import { CheckRow } from '@/components/ui/check-row'
import { CalendarPickerSection } from '@/components/calendar-sync/calendar-picker-section'

const proAutoSyncState: CalendarAutoSyncState = {
  hasGoogleConnection: true,
  enabled: true,
  status: 'Idle',
  lastSyncedAt: '2026-09-12T09:12:00Z',
}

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

interface RenderProps {
  dateStr?: string | null
  entries?: CalendarDayEntry[]
  calendarEvents?: CalendarSyncEvent[]
  autoSyncState?: CalendarAutoSyncState
  onCalendarAutoSyncChange?: (value: boolean) => Promise<void>
  calendarEventsState?: CalendarEventsDisplayState
  onRetryCalendarEvents?: () => void
  onOpenCalendarImport?: (eventId: string | null) => void
  onViewPro?: () => void
  loggable?: boolean
  showRecurring?: boolean
  onEntryChange?: (entry: CalendarDayEntry, checked: boolean) => Promise<void>
  proActionVariant?: 'primary' | 'secondary'
}

function CalendarDayDetailHarness({
  dateStr = '2025-06-15',
  entries = [],
  calendarEvents = [],
  autoSyncState = proAutoSyncState,
  onCalendarAutoSyncChange = async () => {},
  calendarEventsState = 'ready',
  onRetryCalendarEvents = () => {},
  onOpenCalendarImport = () => {},
  onViewPro = () => {},
  loggable = false,
  showRecurring: showRecurringOverride,
  onEntryChange = async () => {},
  proActionVariant = 'primary',
}: RenderProps) {
  const storedRecurring = useUIStore(state => state.calendarShowRecurring)
  const showRecurring = showRecurringOverride ?? storedRecurring
  const sourceEntryStates = useMemo(() => {
    const states = new Map<string, boolean>()
    if (dateStr) {
      for (const entry of entries) {
        states.set(
          getCalendarEntryMutationKey(dateStr, entry.habitId),
          entry.status === 'completed',
        )
      }
    }
    return states
  }, [dateStr, entries])
  const { pendingEntryStates, startEntryMutation } = useCalendarEntryMutationLock(
    sourceEntryStates,
  )

  function changeEntry(entry: CalendarDayEntry, checked: boolean) {
    if (!dateStr) return null
    return startEntryMutation(
      getCalendarEntryMutationKey(dateStr, entry.habitId),
      checked,
      () => onEntryChange(entry, checked),
    )
  }

  return (
    <CalendarDayDetail
      key={dateStr ?? 'no-date'}
      dateStr={dateStr}
      today="2025-06-15"
      entries={entries}
      calendarEvents={calendarEvents}
      calendarEventsState={calendarEventsState}
      onRetryCalendarEvents={onRetryCalendarEvents}
      onOpenCalendarImport={onOpenCalendarImport}
      onViewPro={onViewPro}
      loggable={loggable}
      showRecurring={showRecurring}
      pendingEntryStates={pendingEntryStates}
      onEntryChange={changeEntry}
    />
  )
}

function renderDetail(props: RenderProps = {}) {
  return render(<CalendarDayDetailHarness {...props} />)
}

beforeEach(() => useUIStore.setState({ calendarShowRecurring: true }))

describe('CalendarDayDetail', () => {
  it.each([false, true])('opens the selected dated habit without a title sheet with loggable=%s', (loggable) => {
    navigation.push.mockClear()
    renderDetail({ dateStr: '2025-06-14', entries: [makeEntry({ title: 'Read' })], loggable })
    fireEvent.click(screen.getByRole('button', { name: 'Read, 08:00, done' }))
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith('/habits/1?date=2025-06-14')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([false, true])('carries the schedule emoji, and the first letter for a habit without one, with loggable=%s', (loggable) => {
    const date = '2025-06-15'
    const entries = buildCalendarDayMap({ habits: [
      createMockHabitScheduleItem({ id: 'emoji', title: 'Read', emoji: '📚', scheduledDates: [date], instances: [] }),
      createMockHabitScheduleItem({ id: 'fallback', title: 'Walk', emoji: null, scheduledDates: [date], instances: [] }),
    ], logs: {} }, { from: date, to: date }).get(date)!
    renderDetail({ entries, loggable })
    const read = screen.getByRole('button', { name: /^Read, / })
    const walk = screen.getByRole('button', { name: /^Walk, / })
    expect(read.querySelector('[data-mark-glyph]')).toHaveAttribute('data-mark-glyph', '📚')
    const fallback = walk.querySelector('[data-mark-glyph]')
    expect(fallback).toHaveAttribute('data-mark-glyph', 'W')
    expect(fallback).toHaveAttribute('aria-hidden', 'true')
  })

  describe.each(['UTC', 'America/Sao_Paulo', 'Pacific/Auckland'])('day card headings in %s', (timeZone) => {
    it.each([
      ['en', 'Today, June 15', 'Saturday, June 14'],
      ['pt-BR', 'Hoje, 15 de junho', 'Sábado, 14 de junho'],
    ])('renders the drawn day card heading in %s', (locale, todayTitle, otherTitle) => {
      const originalTimeZone = process.env.TZ
      process.env.TZ = timeZone
      detailLocale.language = locale
      try {
        const view = renderDetail()
        expect(screen.getByText(personalText(todayTitle))).toBeDefined()
        view.unmount()
        const otherView = renderDetail({ dateStr: '2025-06-14' })
        expect(screen.getByText(personalText(otherTitle))).toBeDefined()
        otherView.unmount()
      } finally {
        detailLocale.language = 'en'
        if (originalTimeZone === undefined) delete process.env.TZ
        else process.env.TZ = originalTimeZone
      }
    })
  })

  it('renders nothing without a selected date', () => {
    const { container } = renderDetail({ dateStr: null })
    expect(container).toBeEmptyDOMElement()
  })

  it('keeps the summary and its own no-habits line when the day is empty', () => {
    renderDetail()
    expect(screen.getByText(personalText('nothing due'))).toBeInTheDocument()
    expect(screen.getByText(personalText('No habit was scheduled on this day.'))).toBeInTheDocument()
  })

  it('is a region named by its date, with no card surface', () => {
    const { container } = renderDetail()
    const panel = container.querySelector('section')
    expect(panel).toBe(screen.getByRole('region', { name: 'Today, June 15' }))
    expect(panel?.className).not.toMatch(/\b(border|bg-|rounded|shadow|ring|p-|px-|py-)/)
  })

  it('opens timed and all-day events without an import pill', () => {
    const onOpenCalendarImport = vi.fn()
    renderDetail({ onOpenCalendarImport, calendarEvents: [
      { id: 'event-1', title: 'Team meeting', description: null, startDate: '2025-06-15', startTime: '09:00', endTime: null, isRecurring: false, recurrenceRule: null, reminders: [], calendarName: 'Work' },
      { id: 'event-2', title: 'Holiday', description: null, startDate: '2025-06-15', startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [], calendarName: 'Work' },
    ] })
    fireEvent.click(screen.getByText('Team meeting').closest('button')!)
    expect(screen.getByText('Team meeting').closest('button')).toHaveTextContent('09:00')
    expect(onOpenCalendarImport).toHaveBeenCalledWith('event-1')
    fireEvent.click(screen.getByText('Holiday').closest('button')!)
    expect(onOpenCalendarImport).toHaveBeenCalledWith('event-2')
    expect(screen.queryByText('calendar.dayDetail.importEvents')).not.toBeInTheDocument()
  })

  it('searches a busy day only after opening its events sheet', () => {
    const calendarEvents: CalendarSyncEvent[] = Array.from({ length: 21 }, (_, index) => ({ id: `event-${index}`, title: `Event ${index}`, description: null, startDate: '2025-06-15', startTime: '09:00', endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }))
    renderDetail({ calendarEvents })
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'calendar.dayDetail.viewAllEvents' }))
    const sheet = screen.getByRole('dialog')
    const search = within(sheet).getByRole('textbox', { name: 'calendar.dayDetail.searchEvents' })
    fireEvent.change(search, { target: { value: 'Event 20' } })
    expect(within(sheet).getByText(personalText('Event 20'))).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'No such event' } })
    expect(within(sheet).getByText('calendar.dayDetail.noMatchingEvents')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'calendar.dayDetail.clearEventSearch' }))
    expect(within(sheet).getByText(personalText('Event 0'))).toBeInTheDocument()
  })

  it('renders a failed events request instead of the empty result', () => {
    renderDetail({ entries: [makeEntry()], calendarEventsState: 'failed' })

    expect(screen.getByRole('alert')).toHaveTextContent('calendar.fetchError')
    expect(screen.queryByText('calendar.noEvents')).not.toBeInTheDocument()
  })

  it('renders the events loading treatment alone', () => {
    renderDetail({ entries: [makeEntry()], calendarEventsState: 'loading' })

    expect(screen.getByRole('status')).toHaveTextContent('calendar.fetchingEvents')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('calendar.noEvents')).not.toBeInTheDocument()
  })

  it('shows no Calendars row when Google is not connected, because the options menu holds the way in', () => {
    renderDetail({ calendarEventsState: 'not-connected' })
    expect(screen.queryByRole('button', { name: /calendar.calendars.title/ })).toBeNull()
    expect(screen.queryByText('calendar.calendars.title')).toBeNull()
    expect(screen.queryByText('calendar.dayDetail.eventsTitle')).toBeNull()
  })

  it.each(['en', 'pt-BR'])('shows the drawn free account notice in %s after Open in Today', (locale) => {
    detailLocale.language = locale
    try {
      const copy = locale === 'en' ? en.calendar.proBoundary : ptBR.calendar.proBoundary
      const onViewPro = vi.fn()
      renderDetail({ entries: [makeEntry()], calendarEventsState: 'pro-boundary', onViewPro })
      expect(screen.getByText('Meditate')).toBeInTheDocument()
      expect(screen.getByText(`${copy.title} ${copy.body}`)).toBeInTheDocument()
      expect(screen.getAllByRole('button', { name: copy.action })).toHaveLength(1)
      const action = screen.getByRole('button', { name: copy.action })
      fireEvent.click(action)
      expect(onViewPro).toHaveBeenCalledOnce()
      expect(screen.queryByText('common.proBadge')).not.toBeInTheDocument()
      expect(screen.queryByText('calendar.calendars.title')).not.toBeInTheDocument()
    } finally {
      detailLocale.language = 'en'
    }
  })

  it.each(['ready', 'not-connected'] as const)('keeps the Pro day card without a notice in %s', (calendarEventsState) => {
    renderDetail({ entries: [makeEntry()], calendarEventsState })
    expect(screen.getByText('Meditate')).toBeInTheDocument()
    expect(document.querySelector('[data-capacity-notice]')).toBeNull()
    if (calendarEventsState === 'ready') {
      expect(screen.getByText('calendar.dayDetail.eventsTitle')).toBeInTheDocument()
      expect(screen.getByText('No Google Calendar events on this day.')).toBeInTheDocument()
    } else {
      expect(screen.queryByRole('button', { name: /calendar.calendars.title/ })).toBeNull()
    }
  })

  it('renders the empty events state after an empty response resolves', () => {
    renderDetail({ entries: [makeEntry()], calendarEventsState: 'ready' })

    expect(
      screen.getByText(personalText('No Google Calendar events on this day.')),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('labels a missed ordinary row as not logged and an upcoming one as upcoming', () => {
    renderDetail({
      entries: [
        makeEntry({ title: 'Read' }),
        makeEntry({ habitId: '2', title: 'Walk', dueTime: '09:00', status: 'missed' }),
        makeEntry({ habitId: '3', title: 'Swim', dueTime: '10:00', status: 'upcoming' }),
      ],
    })

    expect(screen.getByRole('button', { name: 'Read, 08:00, done' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.getByText('08:00')).toBeInTheDocument()
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getByText('10:00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Walk, 09:00, not logged' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Swim, 10:00, calendar.status.upcoming' })).toBeInTheDocument()
  })

  it('labels a missed avoid-habit row as resisted and an upcoming one as upcoming', () => {
    renderDetail({
      entries: [
        makeEntry({ title: 'Sweets', isBadHabit: true }),
        makeEntry({ habitId: '2', title: 'Smoking', isBadHabit: true, status: 'missed' }),
        makeEntry({ habitId: '3', title: 'Beer', isBadHabit: true, status: 'upcoming' }),
      ],
    })

    expect(screen.getAllByText('08:00')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Sweets, 08:00, indulged' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Smoking, 08:00, resisted' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Beer, 08:00, calendar.status.upcoming' })).toBeInTheDocument()
  })

  it('keeps focus on a pending check and refuses a repeat press', () => {
    const onCheck = vi.fn()
    const renderRow = (loading: boolean) => <CalendarHabitRow title="Correr" meta="18:00" checked={loading} statusLabel="agendado" checkLabel="Registrar hábito" loading={loading} onCheck={onCheck} onOpen={() => undefined} />
    const { rerender } = render(renderRow(false))
    expect(screen.getByRole('button', { name: 'Correr, 18:00, agendado' })).toBeInTheDocument()
    const check = screen.getByRole('button', { name: 'Registrar hábito' })
    check.focus()
    rerender(renderRow(true))
    expect(check).toHaveFocus()
    expect(check).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(check)
    expect(onCheck).not.toHaveBeenCalled()
  })

  it('opens the habit from every part of a row that cannot be logged, its mark of the day too', () => {
    const openRow = vi.fn()
    const { container } = render(<CalendarHabitRow title="Read" meta="" checked={false} statusLabel="not logged" onOpen={openRow} />)
    fireEvent.click(container.querySelector('.k-dot')!)
    expect(openRow).toHaveBeenCalledOnce()
  })

  it('mounts only the habits near the screen when a day has a thousand', () => {
    renderDetail({ entries: Array.from({ length: 1000 }, (_, index) => makeEntry({ habitId: `many-${index}`, title: `Habit ${index}`, status: 'upcoming' })) })
    expect(screen.getByRole('button', { name: /^Habit 0,/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Habit \d+,/ }).length).toBeLessThan(60)
  })

  it('uses check rows on loggable days and reports the requested state', () => {
    const entry = makeEntry({ title: 'Read' })
    const onEntryChange = vi.fn(async () => {})
    renderDetail({ entries: [entry], loggable: true, onEntryChange })

    const row = screen.getByRole('button', { name: 'Read' })
    expect(screen.getByText('08:00')).toBeInTheDocument()
    fireEvent.click(row)
    expect(onEntryChange).toHaveBeenCalledWith(entry, false)
  })

  it.each(['upcoming', 'completed'] as const)('draws the round check with the matching state for %s day rows', (status) => {
    renderDetail({ entries: [makeEntry({ title: 'Read', status })], loggable: true })
    const control = screen.getByRole('button', { name: 'Read' })
    expect(control.querySelector('svg')).not.toBeNull()
    expect(control.querySelector('[data-slot="checkbox-box"]')).toBeNull()
    expect(control).toHaveAttribute('aria-pressed', String(status === 'completed'))
  })

  it('keeps the calendar picker completion control square', () => {
    render(<CalendarPickerSection enabled />)
    const control = screen.getByRole('switch', { name: 'Family calendar' })
    expect(control.querySelector('[data-slot="calendar-day-circle"]')).toBeNull()
  })

  it.each([undefined, 'personal'] as const)('keeps the box in a %s CheckRow outside the day card', (textMode) => {
    render(<CheckRow label="Family calendar" textMode={textMode} onOpenLabel={vi.fn()} checked onChange={vi.fn()} />)
    const control = screen.getByRole('checkbox', { name: 'Family calendar' })
    expect(control.querySelector('[data-slot="checkbox-box"]')).not.toBeNull()
    expect(control.querySelector('[data-slot="calendar-day-circle"]')).toBeNull()
  })

  it('keeps current-day unchecks upcoming before their writes settle', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2025-06-15T00:00:00Z'))
    const pendingChange = new Promise<void>(() => {})

    try {
      renderDetail({
        entries: [
          makeEntry({ title: 'Read' }),
          makeEntry({ habitId: '2', title: 'Sweets', isBadHabit: true }),
        ],
        loggable: true,
        onEntryChange: () => pendingChange,
      })

      fireEvent.click(screen.getByRole('button', { name: 'Read' }))
      fireEvent.click(screen.getByRole('button', { name: 'Sweets' }))

      expect(screen.getByRole('button', { name: 'Read' })).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByRole('button', { name: 'Sweets' })).toHaveAttribute('aria-pressed', 'false')
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses a second request when source reconciliation lands mid-toggle', () => {
    const pendingChange = new Promise<void>(() => {})
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => pendingChange)
    const rendered = renderDetail({ entries: [entry], loggable: true, onEntryChange })

    fireEvent.click(screen.getByRole('button', { name: 'Read' }))
    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-15"
        entries={[{ ...entry, status: 'completed' }]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Read' }))

    expect(onEntryChange).toHaveBeenCalledTimes(1)
  })

  function enabledCheck() {
    const check = screen.getByRole('button', { name: 'Read' })
    expect(check).toBeEnabled()
    expect(check).not.toHaveAttribute('aria-disabled', 'true')
    return check
  }

  it('shows the next day server state without carrying over a pending toggle', () => {
    const pendingChange = new Promise<void>(() => {})
    const dayAEntry = makeEntry({ title: 'Read', status: 'missed' })
    const dayBEntry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => pendingChange)
    const rendered = renderDetail({ entries: [dayAEntry], loggable: true, onEntryChange })

    fireEvent.click(screen.getByRole('button', { name: 'Read' }))
    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-16"
        entries={[dayBEntry]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )

    const dayBRow = enabledCheck()
    expect(dayBRow).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(dayBRow)
    expect(onEntryChange).toHaveBeenCalledTimes(2)
    expect(onEntryChange).toHaveBeenLastCalledWith(dayBEntry, true)
  })

  it('keeps a returning day locked until its pending toggle settles', async () => {
    let resolveChange: (() => void) | undefined
    const pendingChange = new Promise<void>((resolve) => {
      resolveChange = resolve
    })
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(() => pendingChange)
    const rendered = renderDetail({ entries: [entry], loggable: true, onEntryChange })

    fireEvent.click(screen.getByRole('button', { name: 'Read' }))
    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-16"
        entries={[entry]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )
    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-15"
        entries={[entry]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )

    const returnedRow = screen.getByRole('button', { name: 'Read' })
    expect(returnedRow).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(returnedRow)
    expect(onEntryChange).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveChange?.()
      await pendingChange
    })

    const settledReturnedRow = screen.getByRole('button', { name: 'Read' })
    expect(settledReturnedRow).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(settledReturnedRow)
    expect(onEntryChange).toHaveBeenCalledTimes(1)

    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-15"
        entries={[{ ...entry, status: 'completed' }]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )

    fireEvent.click(enabledCheck())
    expect(onEntryChange).toHaveBeenCalledTimes(2)
    expect(onEntryChange).toHaveBeenLastCalledWith({ ...entry, status: 'completed' }, false)
  })

  async function retryFailedCheck(entry: CalendarDayEntry, onEntryChange: NonNullable<RenderProps['onEntryChange']>) {
    const check = enabledCheck()
    expect(check).toHaveAttribute('aria-pressed', 'false')
    expect(onEntryChange).toHaveBeenCalledTimes(1)
    await act(async () => { fireEvent.click(check) })
    expect(onEntryChange).toHaveBeenCalledTimes(2)
    expect(onEntryChange).toHaveBeenLastCalledWith(entry, true)
    expect(check).toHaveAttribute('aria-pressed', 'true')
  }

  async function rejectReturnedDayToggle() {
    let rejectChange: ((reason?: unknown) => void) | undefined
    const pendingChange = new Promise<void>((_resolve, reject) => {
      rejectChange = reject
    })
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(async () => {}).mockImplementationOnce(() => pendingChange)
    const rendered = renderDetail({ entries: [entry], loggable: true, onEntryChange })

    fireEvent.click(screen.getByRole('button', { name: 'Read' }))
    for (const dateStr of ['2025-06-16', '2025-06-15']) {
      rendered.rerender(
        <CalendarDayDetailHarness
          dateStr={dateStr}
          entries={[entry]}
          loggable
          showRecurring
          onEntryChange={onEntryChange}
        />,
      )
    }

    await act(async () => {
      rejectChange?.(new Error('write failed'))
      await expect(pendingChange).rejects.toThrow('write failed')
    })

    expect(enabledCheck()).toHaveAttribute('aria-pressed', 'false')
    return { entry, onEntryChange, rendered }
  }

  it('restores and enables a returned day when rejected source data changes identity', async () => {
    const { entry, onEntryChange, rendered } = await rejectReturnedDayToggle()

    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-15"
        entries={[{ ...entry }]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )

    await retryFailedCheck(entry, onEntryChange)
  })

  it('restores and enables a returned day after rejection with identical source data', async () => {
    const { entry, onEntryChange } = await rejectReturnedDayToggle()
    await retryFailedCheck(entry, onEntryChange)
  })

  it('controls and serializes a row toggle, then rolls it back when the write fails', async () => {
    let rejectChange: ((reason?: unknown) => void) | undefined
    const pendingChange = new Promise<void>((_resolve, reject) => {
      rejectChange = reject
    })
    const entry = makeEntry({ title: 'Read', status: 'missed' })
    const onEntryChange = vi.fn(async () => {}).mockImplementationOnce(() => pendingChange)
    const rendered = renderDetail({ entries: [entry], loggable: true, onEntryChange })

    const row = screen.getByRole('button', { name: 'Read' })
    fireEvent.click(row)

    expect(row).toHaveAttribute('aria-pressed', 'true')
    expect(row.closest('[data-scene="row"]')).toHaveAttribute('aria-busy', 'true')
    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('08:00')).toBeInTheDocument()
    fireEvent.click(row)
    expect(onEntryChange).toHaveBeenCalledTimes(1)

    await act(async () => {
      rejectChange?.(new Error('write failed'))
      await expect(pendingChange).rejects.toThrow('write failed')
    })

    expect(row).toHaveAttribute('aria-pressed', 'false')
    expect(row).toBeEnabled()
    expect(row).not.toHaveAttribute('aria-disabled')
    expect(screen.getByText('08:00')).toBeInTheDocument()

    rendered.rerender(
      <CalendarDayDetailHarness
        dateStr="2025-06-15"
        entries={[{ ...entry }]}
        loggable
        showRecurring
        onEntryChange={onEntryChange}
      />,
    )

    await retryFailedCheck(entry, onEntryChange)
  })

  it('summarizes the filtered rows and keeps the no-habits line when recurring rows are hidden', () => {
    renderDetail({
      showRecurring: false,
      entries: [makeEntry({ title: 'Recurring', isOneTime: false })],
    })
    expect(screen.getByText(personalText('nothing due'))).toBeInTheDocument()
    expect(screen.getByText(personalText('No habit was scheduled on this day.'))).toBeInTheDocument()
    expect(screen.queryByText('Recurring')).not.toBeInTheDocument()
  })

  it('leaves for Today through the panel row with the selected date', () => {
    renderDetail()
    const link = screen.getByRole('link', { name: 'Open in Today' })
    expect(link).toHaveAttribute(
      'href',
      '/?date=2025-06-15',
    )
  })

  it('keeps the title, summary and route inside one region named by the date', () => {
    renderDetail({ entries: [makeEntry()] })
    const region = screen.getByRole('region', { name: 'Today, June 15' })
    expect(region).toContainElement(screen.getByText(personalText('1 of 1 logged')))
    expect(region).toContainElement(screen.getByRole('link', { name: 'Open in Today' }))
    expect(screen.getByRole('button', { name: 'Meditate, 08:00, done' })).toBeInTheDocument()
  })

})

describe('CalendarDayDetail mixed-type family carry', () => {
  const loggedDate = '2026-09-28'
    function badParentWithGoodChildLog(): CalendarMonthResponse {
      return {
        habits: [
          createMockHabitScheduleItem({
            id: 'bad-parent',
            title: 'Bad parent',
            isBadHabit: true,
            frequencyUnit: 'Week',
            dueDate: '2026-09-29',
            scheduledDates: ['2026-09-29'],
            instances: [{ date: '2026-09-29', status: 'Pending', logId: null }],
            children: [
              createMockHabitScheduleChild({
                id: 'good-child',
                title: 'Good child',
                frequencyUnit: 'Week',
                frequencyQuantity: 3,
                dueDate: '2026-10-19',
                scheduledDates: [loggedDate],
                isLoggedInRange: true,
                instances: [{ date: loggedDate, status: 'Completed', logId: 'good-child-log' }],
              }),
            ],
            hasSubHabits: true,
          }),
        ],
        logs: { 'bad-parent': [] },
      }
    }

  it('labels a good sub-habit log under a bad parent as completed, not as a slip', () => {
    const dayMap = buildCalendarDayMap(badParentWithGoodChildLog(),
      { from: '2026-09-01', to: '2026-09-30' }, new Date('2026-09-29T12:00:00'))
    renderDetail({ dateStr: loggedDate, entries: dayMap.get(loggedDate) ?? [] })
    expect(screen.getByText(personalText('Good child'))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Good child, ${en.calendar.status.completed}` })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: new RegExp(en.calendar.status.indulged) })).not.toBeInTheDocument()
    expect(screen.queryByText(personalText('Bad parent'))).not.toBeInTheDocument()
  })
})

describe('day card disclosure regression', () => {
  it.each([8, 21])('limits %i events to three tappable preview rows without sync controls', (count) => {
    const onOpenCalendarImport = vi.fn()
    renderDetail({ onOpenCalendarImport, calendarEvents: Array.from({ length: count }, (_, index) => ({
      id: `preview-${index}`, title: index === 0 ? '1:1 FutureProofing Engineering' : `Preview ${index}`,
      description: null, startDate: '2025-06-15', startTime: '09:00', endTime: null,
      isRecurring: false, recurrenceRule: null, reminders: [],
    })) })
    expect(screen.queryByText(personalText('Preview 3'))).not.toBeInTheDocument()
    expect(screen.queryByText('calendar.dayDetail.importEvents')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /1:1 FutureProofing Engineering/ }))
    expect(onOpenCalendarImport).toHaveBeenCalledWith('preview-0')
    expect(screen.getByRole('button', { name: 'calendar.dayDetail.viewAllEvents' })).toBeInTheDocument()
  })
})
