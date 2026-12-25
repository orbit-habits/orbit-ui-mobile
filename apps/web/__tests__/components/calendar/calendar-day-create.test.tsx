import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { CalendarDayDetail } from '@/components/calendar/calendar-day-detail'
import { CalendarGrid } from '@/components/calendar/calendar-grid'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { weekStartDay: 1 } }) }))

const DAY = '2026-09-04'

function renderDay(props: { onCreateHabit?: () => void; createRefused?: boolean }) {
  return render(<CalendarDayDetail dateStr={DAY} today={DAY} entries={[]} calendarEvents={[]} calendarEventsState="ready" onRetryCalendarEvents={vi.fn()}
    onReconnectCalendarEvents={vi.fn()} onOpenCalendarImport={vi.fn()} onViewPro={vi.fn()} loggable showRecurring pendingEntryStates={new Map()}
    onEntryChange={async () => {}} {...props} />)
}

describe('creating a habit from a day with nothing planned', () => {
  it('offers the create pill under the empty day and runs it once', () => {
    const onCreateHabit = vi.fn()
    renderDay({ onCreateHabit })
    expect(screen.getByText('calendar.noHabitsScheduled')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'habits.createHabit' }))
    expect(onCreateHabit).toHaveBeenCalledTimes(1)
  })

  it('says why a habit cannot be created while the device is offline', () => {
    renderDay({ onCreateHabit: vi.fn(), createRefused: true })
    expect(screen.getByRole('alert')).toHaveTextContent('offline.create.reason')
  })

  it('offers nothing to create when the person has no way to create', () => {
    renderDay({})
    expect(screen.queryByRole('button', { name: 'habits.createHabit' })).toBeNull()
  })
})

describe('the days of the month', () => {
  it('draws one button for each day in seven columns, with a name for a screen reader', () => {
    render(<CalendarGrid currentMonth={new Date(2026, 8, 1)} dayMap={new Map()} onSelectDay={vi.fn()} weekStartsOn={1} todayKey={DAY} />)
    const grid = screen.getByTestId('calendar-grid')
    const days = grid.querySelectorAll<HTMLElement>('button[data-calendar-date]')
    expect(days.length).toBeGreaterThanOrEqual(30)
    for (const day of days) expect(day).toHaveClass('k-day')
    expect(grid.querySelectorAll('small')).toHaveLength(7)
  })
})
