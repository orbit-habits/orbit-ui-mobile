import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CalendarDayDetail } from '@/components/calendar/calendar-day-detail'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { buildCalendarDayMap } from '@orbit/shared/utils'
import { CalendarOptions } from '@/app/(app)/calendar/_components/calendar-options'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/shell/destination-shell', () => ({ useShellHeaderSlot: () => false }))
vi.mock('@/components/navigation/notification-bell', () => ({ NotificationBell: () => null }))
const shell = vi.hoisted(() => ({ wide: false, toggleTheme: vi.fn() }))
vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: shell.toggleTheme }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => shell.wide }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string, values?: { done: number; total: number }) => values && key === 'calendar.dayDetail.completionSummary' ? `${values.done} of ${values.total}` : key, useLocale: () => 'en' }))

beforeEach(() => {
  shell.wide = false
  shell.toggleTheme.mockReset()
  useUIStore.setState({ calendarShowRecurring: true })
  sheetTestControls.defer(false)
})
afterEach(() => sheetTestControls.defer(false))

function openOptions() {
  fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
  return screen.getByRole('dialog', { name: 'common.options' })
}

describe('compact Calendar options', () => {
  it('uses a switch row and list rows', () => {
    render(<CalendarOptions onGoogleCalendar={vi.fn()} onPickMonth={vi.fn()} />)
    const dialog = openOptions()
    expect(within(dialog).getByRole('switch', { name: 'calendar.showRecurringShort' })).toHaveAttribute('aria-checked', 'true')
    for (const label of ['calendar.calendars.title', 'calendar.legendTitle', 'calendar.monthPicker']) {
      const row = within(dialog).getByRole('button', { name: label })
      expect(row.querySelector('[data-slot="list-row-title"]')).toHaveTextContent(label)
    }
  })

  it('changes the theme from the sheet, where no side column stands', async () => {
    render(<CalendarOptions onPickMonth={vi.fn()} />)
    fireEvent.click(within(openOptions()).getByRole('button', { name: 'settings.theme.switchToLight' }))
    await waitFor(() => expect(shell.toggleTheme).toHaveBeenCalledOnce())
  })

  it('changes the filter from the switch row', () => {
    render(<CalendarOptions onPickMonth={vi.fn()} />)
    fireEvent.click(within(openOptions()).getByRole('switch', { name: 'calendar.showRecurringShort' }))
    expect(useUIStore.getState().calendarShowRecurring).toBe(false)
  })

  it('opens Google Calendar only after dismissal', () => {
    sheetTestControls.defer(true)
    const onGoogleCalendar = vi.fn()
    render(<CalendarOptions onGoogleCalendar={onGoogleCalendar} onPickMonth={vi.fn()} />)
    fireEvent.click(within(openOptions()).getByRole('button', { name: 'calendar.calendars.title' }))
    expect(onGoogleCalendar).not.toHaveBeenCalled()
    sheetTestControls.completeDismissal()
    expect(onGoogleCalendar).toHaveBeenCalledOnce()
  })

  it('opens the month picker only after dismissal', () => {
    sheetTestControls.defer(true)
    const onPickMonth = vi.fn()
    render(<CalendarOptions onPickMonth={onPickMonth} />)
    fireEvent.click(within(openOptions()).getByRole('button', { name: 'calendar.monthPicker' }))
    expect(onPickMonth).not.toHaveBeenCalled()
    sheetTestControls.completeDismissal()
    expect(onPickMonth).toHaveBeenCalledOnce()
  })

  it('rejects an unavailable Google Calendar action and opens the legend with the question as its title', () => {
    render(<CalendarOptions onPickMonth={vi.fn()} />)
    const dialog = openOptions()
    const google = within(dialog).getByRole('button', { name: 'calendar.calendars.title' })
    expect(google).toBeDisabled()
    fireEvent.click(google)
    expect(dialog).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'calendar.legendTitle' }))
    expect(screen.queryByRole('dialog', { name: 'common.options' })).not.toBeInTheDocument()
    const legend = screen.getByRole('dialog', { name: 'calendar.legendQuestion' })
    for (const mark of ['full', 'partial', 'none', 'loggable']) expect(legend).toHaveTextContent(new RegExp(`calendar.legend.${mark}`, 'i'))
  })
})

describe('wide Calendar options', () => {
  it('leaves the theme to the button of the side column', async () => {
    await import('@/components/ui/dropdown-menu-content')
    shell.wide = true
    render(<CalendarOptions onPickMonth={vi.fn()} />)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'calendar.options' }), { button: 0, ctrlKey: false })
    expect(await screen.findByText('calendar.legendTitle')).toBeInTheDocument()
    expect(screen.queryByText('settings.theme.switchToLight')).not.toBeInTheDocument()
  })
})

function DayWithOptions() {
  const showRecurring = useUIStore(state => state.calendarShowRecurring)
  const date = '2026-09-12'
  const entries = buildCalendarDayMap({ habits: [
    createMockHabitScheduleItem({ id: 'repeat', title: 'Read', scheduledDates: [date], instances: [] }),
    createMockHabitScheduleItem({ id: 'task', title: 'Appointment', frequencyUnit: null, scheduledDates: [date], instances: [] }),
  ], logs: { task: [{ id: 'log', date, value: 1, createdAtUtc: `${date}T12:00:00Z` }] } }, { from: date, to: date }).get(date)!
  return <><CalendarOptions onPickMonth={vi.fn()} /><CalendarDayDetail dateStr={date} today={date} entries={entries}
    calendarEvents={[{ id: 'dated', title: 'Dated item', description: null, startDate: date, startTime: '09:00', endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }]} calendarEventsState="ready" onRetryCalendarEvents={vi.fn()}
    onOpenCalendarImport={vi.fn()} onViewPro={vi.fn()} loggable={false} showRecurring={showRecurring}
    pendingEntryStates={new Map()} onEntryChange={() => null} /></>
}

it('keeps the Options switch and the visible rows of the day in sync in both directions', () => {
  render(<DayWithOptions />)
  const summary = () => screen.getByTestId('calendar-day-detail').querySelector('p.sr-only')!
  expect(screen.getByRole('button', { name: /^Read,/ })).toBeInTheDocument()
  expect(summary()).toHaveTextContent('1 of 2')
  const toggle = within(openOptions()).getByRole('switch', { name: 'calendar.showRecurringShort' })
  fireEvent.click(toggle)
  expect(useUIStore.getState().calendarShowRecurring).toBe(false)
  expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(summary()).toHaveTextContent('1 of 1')
  expect(screen.getByRole('button', { name: /Dated item/  })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Read,/ })).toBeNull()
  expect(screen.getByRole('button', { name: /^Appointment,/ })).toBeInTheDocument()
  fireEvent.click(toggle)
  expect(useUIStore.getState().calendarShowRecurring).toBe(true)
  expect(summary()).toHaveTextContent('1 of 2')
  expect(screen.getByRole('button', { name: /^Read,/ })).toBeInTheDocument()
})
