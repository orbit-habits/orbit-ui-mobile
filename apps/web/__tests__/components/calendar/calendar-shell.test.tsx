import { describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
}))

Element.prototype.scrollIntoView = vi.fn()

import {
  CalendarTurn,
  CalendarLegend,
} from '@/app/(app)/calendar/_components/calendar-shell'

describe('Calendar shell helpers', () => {
  it.each([
    [en, ['All logged', 'Part done', 'Nothing logged', 'You can still log it'], 'Range', 'Open in Today', ['Previous range', 'Next range'], ['done', 'not logged', 'indulged', 'resisted']],
    [ptBR, ['Tudo registrado', 'Parcial', 'Nada registrado', 'Ainda dá para marcar'], 'Período', 'Abrir no Hoje', ['Período anterior', 'Período seguinte'], ['feito', 'sem registro', 'cedeu', 'resistiu']],
  ])('uses the drawn calendar words in each locale', (locale, legendWords, rangeWord, dayLink, rangePager, statusWords) => {
    expect([locale.calendar.legend.full, locale.calendar.legend.partial, locale.calendar.legend.none, locale.calendar.legend.loggable]).toEqual(legendWords)
    expect([locale.calendar.dayCell.full, locale.calendar.dayCell.partial, locale.calendar.dayCell.none]).toEqual(legendWords.slice(0, 3).map((word) => word.toLowerCase()))
    expect(locale.calendar.view.range).toBe(rangeWord)
    expect(locale.calendar.goToDay).toBe(dayLink)
    expect([locale.calendar.range.previous, locale.calendar.range.next]).toEqual(rangePager)
    expect([locale.calendar.status.completed, locale.calendar.status.missed, locale.calendar.status.indulged, locale.calendar.status.resisted]).toEqual(statusWords)
    render(<CalendarLegend loggableLabel={locale.calendar.legend.loggable} fullLabel={locale.calendar.legend.full} partialLabel={locale.calendar.legend.partial} noneLabel={locale.calendar.legend.none} />)
    for (const word of legendWords) expect(screen.getByText(new RegExp(`^${word}$`, 'i'))).toBeInTheDocument()
  })

  it.each(['month', 'week', 'range', 'agenda'] as const)('returns through the %s label with keyboard and stays on today', async (view) => {
    const onCurrent = vi.fn()
    const user = userEvent.setup()
    const header = (isTodaySelected: boolean) => <CalendarTurn currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08"
      isTodaySelected={isTodaySelected} previousMonthLabel="Previous" nextMonthLabel="Next"
      onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={onCurrent} onSelectMonth={vi.fn()}
      period={view === 'month' ? undefined : { view, label: 'Apr 6 to 12', previousLabel: 'Previous', nextLabel: 'Next',
        onPrevious: vi.fn(), onNext: vi.fn(), onCurrent }} />
    const { rerender } = render(header(false))
    const label = screen.getByText(view === 'month' ? 'April' : 'Apr 6 to 12').closest('button')!
    await user.click(label)
    label.focus()
    await user.keyboard('{Enter} ')
    expect(onCurrent).toHaveBeenCalledTimes(3)
    rerender(header(true))
    expect(label).toHaveAttribute('aria-disabled', 'true')
    await user.click(label)
    label.focus()
    await user.keyboard('{Enter} ')
    expect(onCurrent).toHaveBeenCalledTimes(3)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('returns through the month label without opening the month picker', () => {
    const onCurrentMonth = vi.fn()
    render(<CalendarTurn currentMonth={new Date(2026, 2, 1)} todayKey="2026-04-08"
      previousMonthLabel="Previous" nextMonthLabel="Next" onPreviousMonth={vi.fn()}
      onNextMonth={vi.fn()} onCurrentMonth={onCurrentMonth} onSelectMonth={vi.fn()} />)
    fireEvent.click(screen.getByText('March'))
    expect(onCurrentMonth).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders the month turn and fires the month handlers', () => {
    const onPreviousMonth = vi.fn()
    const onNextMonth = vi.fn()
    const onCurrentMonth = vi.fn()
    render(<CalendarTurn currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08" previousMonthLabel="common.previousMonth" nextMonthLabel="common.nextMonth"
      onPreviousMonth={onPreviousMonth} onNextMonth={onNextMonth} onCurrentMonth={onCurrentMonth} onSelectMonth={vi.fn()} />)
    expect(screen.getByText('April')).toBeInTheDocument()
    expect(screen.queryByText('2026')).not.toBeInTheDocument()
    expect(screen.getByLabelText('April, dates.goToToday')).toHaveAccessibleName('April, dates.goToToday')
    fireEvent.click(screen.getByLabelText('common.previousMonth'))
    fireEvent.click(screen.getByLabelText('common.nextMonth'))
    fireEvent.click(screen.getByText('April'))
    expect(onPreviousMonth).toHaveBeenCalledTimes(1)
    expect(onNextMonth).toHaveBeenCalledTimes(1)
    expect(onCurrentMonth).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText('common.previousYear')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('common.nextYear')).not.toBeInTheDocument()
  })

  it('names the year after the month when the month is in another year', () => {
    render(<CalendarTurn currentMonth={new Date(2027, 0, 1)} todayKey="2026-04-08" previousMonthLabel="Previous" nextMonthLabel="Next" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} />)
    expect(screen.getByText('2027')).toBeInTheDocument()
  })

  it('keeps the period controls without month controls in other views', () => {
    render(<CalendarTurn currentMonth={new Date(2026, 3, 1)} todayKey="2026-04-08" previousMonthLabel="Previous month" nextMonthLabel="Next month"
      onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()}
      period={{ view: 'week', label: '6 to 12', previousLabel: 'Previous week', nextLabel: 'Next week', onPrevious: vi.fn(), onNext: vi.fn(), onCurrent: vi.fn() }} />)
    expect(screen.getByText('6 to 12')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous week' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Previous month' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Next month' })).not.toBeInTheDocument()
  })

  it('renders the week nav and fires week handlers', () => {
    const onPreviousWeek = vi.fn()
    const onNextWeek = vi.fn()
    const onCurrentWeek = vi.fn()

    render(
      <CalendarTurn currentMonth={new Date(2026, 9, 1)} todayKey="2026-10-05" previousMonthLabel="Previous month" nextMonthLabel="Next month" onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onCurrentMonth={vi.fn()} onSelectMonth={vi.fn()} period={{ view: 'week', label: "Jun 16 to Jun 22", previousLabel: "common.previousWeek", nextLabel: "common.nextWeek", onPrevious: onPreviousWeek, onNext: onNextWeek, onCurrent: onCurrentWeek }} />,
    )

    expect(screen.getByText('Jun 16 to Jun 22')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('common.previousWeek'))
    fireEvent.click(screen.getByLabelText('common.nextWeek'))
    fireEvent.click(screen.getByLabelText('calendar.period.goToCurrent'))

    expect(onPreviousWeek).toHaveBeenCalledTimes(1)
    expect(onNextWeek).toHaveBeenCalledTimes(1)
    expect(onCurrentWeek).toHaveBeenCalledTimes(1)
  })

  it('renders the calendar legend labels inline', () => {
    render(
      <CalendarLegend
        loggableLabel="Can log"
        fullLabel="All done"
        partialLabel="Partial"
        noneLabel="None logged"
      />,
    )

    expect(screen.getByText('Can log')).toBeInTheDocument()
    expect(screen.getByText('All done')).toBeInTheDocument()
    expect(screen.getByText('Partial')).toBeInTheDocument()
    expect(screen.getByText('None logged')).toBeInTheDocument()
    const outcomes = [...document.querySelectorAll('[data-legend-outcome]')]
    expect(outcomes.map((node) => node.getAttribute('data-legend-outcome'))).toEqual(['full', 'partial', 'none', 'loggable'])
    expect(outcomes.map((node) => (node.firstElementChild as HTMLElement).style.getPropertyValue('--s'))).toEqual(['22px', '14px', '5px', '22px'])
    expect(document.querySelector('[data-legend-outcome="none"]')).toHaveClass('k-none')
    expect(document.querySelector('[data-legend-outcome="loggable"]')).toHaveClass('k-now')
  })
})
