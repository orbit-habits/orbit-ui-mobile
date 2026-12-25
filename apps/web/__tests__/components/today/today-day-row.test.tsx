import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { TodayDayRow } from '@/components/today/today-top'

const labels = { previousLabel: 'Previous day', goToTodayLabel: 'Go to today', nextLabel: 'Next day' }

function renderRow(locale: string, messages: typeof en, isTodaySelected: boolean) {
  const onGoToToday = vi.fn()
  const nav = { isTomorrow: false, dayName: 'Wednesday', numericDate: '8 April', rowDate: isTodaySelected ? { weekday: '', date: '8 April' } : { weekday: 'Wed', date: '8 Apr' }, isTodaySelected, nextDisabled: false, onGoToPreviousDay: vi.fn(), onGoToToday, onGoToNextDay: vi.fn(), ...labels }
  const menu = { ...nav, moreLabel: 'List options', menuHeading: 'Options', searchLabel: 'Search', onSearch: vi.fn(), selectLabel: 'Select', collapseLabel: 'Collapse all', allCollapsed: false, refreshLabel: 'Refresh', completedLabel: 'Show completed', showCompleted: true, isFetching: false, onToggleSelect: vi.fn(), onToggleCollapse: vi.fn(), onRefresh: vi.fn(), onToggleCompleted: vi.fn() }
  render(<QueryClientProvider client={new QueryClient()}><NextIntlClientProvider locale={locale} messages={messages}><TodayDayRow nav={nav} done={1} total={3} menu={menu} /></NextIntlClientProvider></QueryClientProvider>)
  return onGoToToday
}

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR as unknown as typeof en }])('TodayDayRow in $locale', ({ locale, messages }) => {
  it.each(['click', 'Enter', 'Space'])('shows the shown day, and returns through the date label by %s only away from today', async (way) => {
    const user = userEvent.setup()
    const onGoToToday = renderRow(locale, messages, false)
    const date = screen.getByRole('button', { name: /Wednesday, 8 April, Go to today/ })
    expect(date).toHaveTextContent('Wed, 8 Apr')
    if (way === 'click') await user.click(date)
    else { date.focus(); await user.keyboard(way === 'Enter' ? '{Enter}' : ' ') }
    expect(onGoToToday).toHaveBeenCalledOnce()
  })

  it('writes the date of today without a weekday and keeps the label inert', async () => {
    const user = userEvent.setup()
    const onGoToToday = renderRow(locale, messages, true)
    const date = screen.getByRole('button', { name: 'Wednesday, 8 April' })
    expect(date).toHaveTextContent('8 April')
    await user.click(date)
    expect(onGoToToday).not.toHaveBeenCalled()
  })
})
