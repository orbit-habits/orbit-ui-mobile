import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { buildCalendarGridColumns } from '@orbit/shared/hooks'
import { parseAPIDate } from '@orbit/shared/utils'
import { CalendarStrings } from '@/components/calendar/calendar-strings'

const columns = buildCalendarGridColumns(parseAPIDate('2026-09-14'), parseAPIDate('2026-09-20'), '2026-09-16')
const events: [] = []
const time = (value: string) => value

function week() {
  const draws = new Map<string, number>()
  const dayMap = new Map(columns.map(({ dateStr }) => {
    const entries: CalendarDayEntry[] = ['Read', 'Run'].map((title, index) => ({ habitId: title, title, status: index === 0 ? 'completed' : 'upcoming', isBadHabit: false, dueTime: '08:00', isOneTime: false }))
    const filter = entries.filter.bind(entries)
    entries.filter = ((...input: Parameters<typeof filter>) => { draws.set(dateStr, (draws.get(dateStr) ?? 0) + 1); return filter(...input) }) as typeof entries.filter
    return [dateStr, entries]
  }))
  const onSelectDay = vi.fn()
  const view = (selectedDay: string, nowTime: string) => <NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><CalendarStrings columns={columns} dayMap={dayMap} events={events} selectedDay={selectedDay} nowTime={nowTime} onSelectDay={onSelectDay} displayTime={time} /></NextIntlClientProvider>
  return { draws, onSelectDay, view }
}

it('names a day of the week with its counts, not with the title of each habit', () => {
  const { onSelectDay, view } = week()
  render(view('2026-09-14', '09:00'))
  const day = screen.getByRole('button', { name: 'Thursday, September 17: 1 of 2 logged' })
  fireEvent.click(day)
  expect(onSelectDay).toHaveBeenCalledExactlyOnceWith('2026-09-17')
})

it('draws only the two days that change after a press, and only today when the minute turns', () => {
  const { draws, view } = week()
  const { rerender } = render(view('2026-09-14', '09:00'))
  draws.clear()
  rerender(view('2026-09-15', '09:00'))
  expect(new Set(draws.keys())).toEqual(new Set(['2026-09-14', '2026-09-15']))
  draws.clear()
  rerender(view('2026-09-15', '09:01'))
  expect([...draws.keys()]).toEqual(['2026-09-16'])
})

it('shows the count for habits without a time and leaves days with no habits blank', () => {
  const entries: CalendarDayEntry[] = ['Read', 'Walk', 'Cook', 'Write'].map((title, i) => ({
    habitId: title, title, status: i < 2 ? 'completed' : 'upcoming', isBadHabit: false, dueTime: null, isOneTime: false,
  }))
  render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <CalendarStrings columns={columns} dayMap={new Map([['2026-09-17', entries]])} events={events}
      selectedDay={null} nowTime={null} onSelectDay={vi.fn()} displayTime={time} />
  </NextIntlClientProvider>)
  expect(screen.getByRole('button', { name: 'Thursday, September 17: 2 of 4 logged' }).textContent).toContain('2/4')
  expect(screen.queryByText('0/0')).toBeNull()
})
