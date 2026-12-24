import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { buildCalendarRangeModel, parseAPIDate } from '@orbit/shared/utils'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))

import { CalendarRangeView } from '@/components/calendar/calendar-range-view'

function entry(status: CalendarDayEntry['status'], habitId: string, title: string): CalendarDayEntry {
  return { habitId, title, status, isBadHabit: false, dueTime: null, isOneTime: false }
}

function renderRange(onPick = vi.fn(), today: CalendarDayEntry[] = []) {
  const dayMap = new Map([
    ['2026-06-01', [entry('completed', 'first', 'Read')]],
    ['2026-06-14', [entry('upcoming', 'today', 'Stretch'), ...today]],
    ['2026-06-02', [entry('completed', 'a', 'Run'), entry('missed', 'b', 'Swim')]],
  ])
  const model = buildCalendarRangeModel(parseAPIDate('2026-06-14'), dayMap, 1, '2026-06-14')
  function Range() {
    const [chosen, setChosen] = useState<string | null>(null)
    return <CalendarRangeView model={model} rangeLabel="Jun 1 to Jun 14" dayMap={dayMap} todayKey="2026-06-14" displayTime={(time) => time} onPick={onPick} chosen={chosen} onChoose={setChosen} showDay />
  }
  render(<Range />)
  return { model, onPick }
}

describe('CalendarRangeView', () => {
  it('states both span dates and opens the picker from that line', () => {
    const { onPick } = renderRange()
    expect(screen.getByRole('region', { name: 'Jun 1 to Jun 14' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /calendar\.range\.label/ }))
    expect(onPick).toHaveBeenCalledOnce()
  })

  it('draws fourteen days as buttons, with today chosen, and no figures row', () => {
    renderRange()
    const days = screen.getAllByRole('button', { pressed: undefined }).filter((button) => button.hasAttribute('aria-pressed'))
    expect(days).toHaveLength(14)
    expect(days.filter((button) => button.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Sunday, June 14' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('calendar.stats.bestStreak')).not.toBeInTheDocument()
  })

  it('lists the habits of the chosen day and says so when a day has none', () => {
    renderRange()
    expect(screen.getByText('Stretch')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Monday, June 1' }))
    expect(screen.getByRole('button', { name: /Read/ })).toBeInTheDocument()
    expect(screen.queryByText('Stretch')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Wednesday, June 3' }))
    expect(screen.getByText('calendar.agenda.empty')).toBeInTheDocument()
  })

  it('mounts only the habits near the screen when a day has a thousand', () => {
    renderRange(vi.fn(), Array.from({ length: 1000 }, (_, index) => entry('upcoming', `many-${index}`, `Habit ${index}`)))
    expect(screen.getByRole('button', { name: /Habit 0/ })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Habit \d+/ }).length).toBeLessThan(60)
  })

  it('draws a half done day as a smaller dot and keeps its number at full size', () => {
    renderRange()
    const day = screen.getByRole('button', { name: 'Tuesday, June 2' }).querySelector('i')!
    expect(day).toHaveClass('k-on', 'k-part')
    expect(day.style.transform).toBe('')
    expect(day.style.getPropertyValue('--dot')).toBe('0.6')
    expect(screen.getByRole('button', { name: 'Monday, June 1' }).querySelector('i')).not.toHaveClass('k-part')
  })
})
