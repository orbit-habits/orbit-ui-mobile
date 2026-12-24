import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { ActiveView } from '@orbit/shared/stores'
import { TodayViews } from '@/components/today/today-top'

function Example({ onChange }: Readonly<{ onChange: (view: ActiveView) => void }>) {
  const [value, setValue] = useState<ActiveView>('today')
  return <TodayViews value={value} onChange={(next) => { setValue(next); onChange(next) }} />
}

// WHY: jsdom has no layout, so the control would fold into a menu. A wide frame keeps the three words in the row, as on a phone. https://github.com/jsdom/jsdom/issues/1590
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: this.hasAttribute('data-segmented-control') ? 1000 : 40, height: 40, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }
  })
})

afterEach(() => { vi.useRealTimers() })

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('TodayViews in $locale', ({ locale, messages }) => {
  it('checks General after two consecutive ArrowRight presses from Today', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<NextIntlClientProvider locale={locale} messages={messages}><Example onChange={onChange} /></NextIntlClientProvider>)
    expect(screen.getByRole('radiogroup', { name: messages.habits.viewsLabel })).toBeInTheDocument()
    await user.tab()
    expect(screen.getByRole('radio', { name: messages.habits.viewToday, checked: true })).toHaveFocus()
    for (const label of [messages.habits.viewAll, messages.habits.viewGeneral]) {
      await user.keyboard('{ArrowRight>}')
      await waitFor(() => expect(screen.getByRole('radio', { name: label, checked: true })).toHaveFocus())
      await user.keyboard('{/ArrowRight}')
    }
    expect(onChange.mock.calls).toEqual([['all'], ['general']])
  })

  it('checks All and General synchronously when arrow keys are pressed back to back, one timer tick after each', () => {
    vi.useFakeTimers()
    const onChange = vi.fn()
    render(<NextIntlClientProvider locale={locale} messages={messages}><Example onChange={onChange} /></NextIntlClientProvider>)
    act(() => { screen.getByRole('radio', { name: messages.habits.viewToday }).focus() })
    for (const label of [messages.habits.viewAll, messages.habits.viewGeneral]) {
      const selected = screen.getByRole('radio', { checked: true })
      fireEvent.keyDown(selected, { key: 'ArrowRight' })
      act(() => { vi.advanceTimersByTime(0) })
      fireEvent.keyUp(selected, { key: 'ArrowRight' })
      expect(screen.getByRole('radio', { name: label })).toHaveFocus()
      expect(screen.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true')
    }
    expect(onChange.mock.calls).toEqual([['all'], ['general']])
  })
})
