import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { RECAP_SHARE_PERIODS } from '@orbit/shared/utils'
import { WrappedCover } from '@/app/(app)/wrapped/_components/wrapped-cover'

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn() }) }))

const LOCALES = [{ locale: 'pt-BR', messages: ptBR }, { locale: 'en', messages: en }] as const
type CoverState = Parameters<typeof WrappedCover>[0]['state']

function renderCover(locale: (typeof LOCALES)[number], state: CoverState = 'ready', period: (typeof RECAP_SHARE_PERIODS)[number] = 'week') {
  const handlers = { onSelectPeriod: vi.fn(), onStart: vi.fn(), onRetry: vi.fn() }
  const view = render(
    <NextIntlClientProvider locale={locale.locale} messages={locale.messages}>
      <WrappedCover top={null} period={period} state={state} {...handlers} />
    </NextIntlClientProvider>,
  )
  return { ...view, handlers }
}

afterEach(cleanup)

describe('WrappedCover', () => {
  it.each(LOCALES)('shows the period title, the subtitle, three period choices and the start action in $locale', (locale) => {
    const { handlers } = renderCover(locale)
    const copy = locale.messages.wrapped

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(copy.coverTitles.week.replace(/\.$/, ''))
    expect(screen.getByText(copy.coverSubtitle)).toBeInTheDocument()
    const choices = within(screen.getByRole('radiogroup', { name: copy.periodGroup })).getAllByRole('radio')
    expect(choices.map((choice) => choice.textContent)).toEqual(RECAP_SHARE_PERIODS.map((period) => copy.periods[period]))
    expect(choices.map((choice) => choice.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    fireEvent.click(choices[2]!)
    expect(handlers.onSelectPeriod).toHaveBeenCalledWith('year')
    fireEvent.click(screen.getByRole('button', { name: copy.start }))
    expect(handlers.onStart).toHaveBeenCalledTimes(1)
  })

  it.each(RECAP_SHARE_PERIODS)('titles the cover of the %s period and checks its choice', (period) => {
    renderCover(LOCALES[1], 'ready', period)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.wrapped.coverTitles[period].replace(/\.$/, ''))
    expect(screen.getByRole('radio', { name: en.wrapped.periods[period] })).toHaveAttribute('aria-checked', 'true')
  })

  it.each(LOCALES)('names the empty period and leaves the period choices as the only way on in $locale', (locale) => {
    renderCover(locale, 'empty')
    const copy = locale.messages.wrapped

    expect(screen.getByText(copy.empty)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: copy.start })).not.toBeInTheDocument()
    expect(screen.getAllByRole('radio').map((choice) => choice.textContent)).toEqual(RECAP_SHARE_PERIODS.map((period) => copy.periods[period]))
  })

  it('keeps the keyboard on the period while its recap loads and arrives', () => {
    const cover = (period: 'week' | 'month', state: CoverState) => (
      <NextIntlClientProvider locale="en" messages={en}>
        <WrappedCover top={null} period={period} state={state} onSelectPeriod={vi.fn()} onStart={vi.fn()} onRetry={vi.fn()} />
      </NextIntlClientProvider>
    )
    const view = render(cover('week', 'ready'))
    screen.getByRole('radio', { name: en.wrapped.periods.month }).focus()
    view.rerender(cover('month', 'loading'))
    expect(screen.getByRole('radio', { name: en.wrapped.periods.month })).toHaveFocus()
    view.rerender(cover('month', 'ready'))
    expect(screen.getByRole('radio', { name: en.wrapped.periods.month })).toHaveFocus()
  })

  it('states the error and retries the recap without showing Start', () => {
    const { handlers } = renderCover(LOCALES[0], 'failed')

    for (const part of ptBR.wrapped.failTitle.split('|')) expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(part)
    expect(screen.getByText(ptBR.wrapped.error)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: ptBR.wrapped.retry }))
    expect(handlers.onRetry).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: ptBR.wrapped.start })).not.toBeInTheDocument()
  })

  it.each(['loading', 'failed'] as const)('keeps the three periods while the state is %s, so another one can be chosen', (state) => {
    const { handlers } = renderCover(LOCALES[1], state, 'year')
    fireEvent.click(screen.getByRole('radio', { name: en.wrapped.periods.week }))
    expect(handlers.onSelectPeriod).toHaveBeenCalledExactlyOnceWith('week')
  })

  it('shows the loading skeleton with its name and no action while the recap loads', () => {
    renderCover(LOCALES[0], 'loading')

    expect(screen.getByLabelText(ptBR.wrapped.loading)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
