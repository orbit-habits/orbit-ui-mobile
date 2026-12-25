import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CalendarPicker } from '@/app/(app)/calendar/_components/calendar-shell'

Element.prototype.scrollIntoView = vi.fn()

const TODAY = '2026-11-13'

function renderPicker({ locale = 'en', currentMonth = new Date(2026, 10, 1) }: { locale?: 'en' | 'pt-BR'; currentMonth?: Date } = {}) {
  const handlers = { onCurrentMonth: vi.fn(), onSelectMonth: vi.fn(), onSelectDate: vi.fn(), onClose: vi.fn() }
  render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC">
    <CalendarPicker currentMonth={currentMonth} todayKey={TODAY} {...handlers} />
  </NextIntlClientProvider>)
  return handlers
}

function typeDate(label: string, phrase: string, action: string) {
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value: phrase } })
  fireEvent.click(screen.getByRole('button', { name: action }))
}

describe('the month picker as one page with one question', () => {
  it.each([
    ['en', ['Today', 'Tomorrow', 'Last month'], 'Show day'],
    ['pt-BR', ['Hoje', 'Amanhã', 'Mês passado'], 'Ver dia'],
  ] as const)('shows the question as the title, the quick words, the free path and the button in %s', (locale, words, action) => {
    renderPicker({ locale })
    const messages = locale === 'en' ? en : ptBR
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(messages.calendar.monthPickerQuestion.replace('|', ' '))
    for (const word of words) expect(screen.getByRole('radio', { name: word })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: messages.calendar.monthPickerTyped })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: locale === 'en' ? 'Mar' : 'mar.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: action })).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: locale === 'en' ? 'Nov' : 'nov.' })).toBeChecked()
  })

  it('answers with the quick words in one press', () => {
    const handlers = renderPicker()
    fireEvent.click(screen.getByRole('radio', { name: 'Today' }))
    expect(handlers.onCurrentMonth).toHaveBeenCalledTimes(1)
    expect(handlers.onClose).toHaveBeenCalledTimes(1)
  })

  it.each(['Today', 'Nov'])('keeps the page open while the arrow keys move from %s', (name) => {
    const handlers = renderPicker()
    const from = screen.getByRole('radio', { name })
    from.focus()
    fireEvent.keyDown(from, { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: name === 'Today' ? 'Tomorrow' : 'Dec' })).toHaveFocus()
    for (const handler of Object.values(handlers)) expect(handler).not.toHaveBeenCalled()
  })

  it('goes to tomorrow and to last month from the quick words', () => {
    const handlers = renderPicker()
    fireEvent.click(screen.getByRole('radio', { name: 'Tomorrow' }))
    expect(handlers.onSelectDate).toHaveBeenCalledWith('2026-11-14')
    fireEvent.click(screen.getByRole('radio', { name: 'Last month' }))
    expect(handlers.onSelectMonth).toHaveBeenCalledWith(9, 2026)
  })

  it('keeps every month of the year as the free path and moves the year', () => {
    const handlers = renderPicker()
    fireEvent.click(screen.getByRole('radio', { name: 'Mar' }))
    expect(handlers.onSelectMonth).toHaveBeenCalledWith(2, 2026)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Mar' }))
    expect(handlers.onSelectMonth).toHaveBeenLastCalledWith(2, 2027)
  })

  it('selects day 20 of the shown month from the typed "dia 20"', () => {
    const handlers = renderPicker({ locale: 'pt-BR', currentMonth: new Date(2026, 11, 1) })
    typeDate(ptBR.calendar.monthPickerTyped, 'dia 20', ptBR.calendar.monthPickerTypedSubmit)
    expect(handlers.onSelectDate).toHaveBeenCalledWith('2026-12-20')
  })

  it('reads the typed "sexta, dia 20" as the next day 20 on a Friday', () => {
    const handlers = renderPicker({ locale: 'pt-BR', currentMonth: new Date(2026, 11, 1) })
    typeDate(ptBR.calendar.monthPickerTyped, 'sexta, dia 20', ptBR.calendar.monthPickerTypedSubmit)
    expect(handlers.onSelectDate).toHaveBeenCalledWith('2027-08-20')
  })

  it('keeps the page open with one line of guidance when the text does not resolve', () => {
    const handlers = renderPicker()
    typeDate(en.calendar.monthPickerTyped, 'whenever', en.calendar.monthPickerTypedSubmit)
    expect(handlers.onSelectDate).not.toHaveBeenCalled()
    expect(handlers.onClose).not.toHaveBeenCalled()
    expect(screen.getByText(en.calendar.monthPickerTypedUnresolved)).toBeInTheDocument()
  })

  it('leaves through the way back', () => {
    const handlers = renderPicker()
    fireEvent.click(screen.getByRole('button', { name: en.common.goBack }))
    expect(handlers.onClose).toHaveBeenCalledTimes(1)
  })
})
