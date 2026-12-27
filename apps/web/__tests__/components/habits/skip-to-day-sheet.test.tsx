import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

const state = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'pt-BR',
  timeZone: 'UTC' as string | undefined,
}))

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return {
    ...actual,
    useLocale: () => state.locale,
    useTranslations: () =>
      actual.createTranslator({
        locale: state.locale,
        messages: state.locale === 'en' ? en : ptBR,
      }),
  }
})

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { weekStartDay: 0, timeZone: state.timeZone } }),
}))

Element.prototype.scrollIntoView = vi.fn()

import { SkipToDaySheet } from '@/components/habits/skip-to-day-sheet'

describe('SkipToDaySheet (web)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    state.locale = 'en'
    state.timeZone = 'UTC'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts the calendar at tomorrow in the account time zone even when one day ahead of the device', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z'), toFake: ['Date'] })
    state.timeZone = 'Pacific/Kiritimati'
    const onSkipToDate = vi.fn()
    const onClose = vi.fn()

    render(
      <SkipToDaySheet
        open
        onClose={onClose}
        onSkipNextOccurrence={vi.fn()}
        onSkipToDate={onSkipToDate}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Pick a day' }))
    const calendar = await screen.findByRole('dialog', { name: 'Select date' })
    expect(calendar.querySelector('button[data-day="2026-12-25"]')).toBeDisabled()
    const tomorrow = calendar.querySelector<HTMLButtonElement>('button[data-day="2026-12-26"]')!
    expect(tomorrow).toBeEnabled()

    fireEvent.click(tomorrow)
    await waitFor(() => expect(onSkipToDate).toHaveBeenCalledWith('2026-12-26'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it.each([
    { locale: 'en' as const, title: 'Skip to when?', next: 'Next occurrence', pick: 'Pick a day' },
    { locale: 'pt-BR' as const, title: 'Pular para quando?', next: 'Próxima ocorrência', pick: 'Escolher um dia' },
  ])('focuses inside on open, closes cleanly on Escape, and runs Next occurrence in $locale', async ({
    locale,
    title,
    next,
    pick,
  }) => {
    state.locale = locale
    const onClose = vi.fn()
    const onSkipNextOccurrence = vi.fn()

    const { rerender } = render(
      <SkipToDaySheet
        open
        onClose={onClose}
        onSkipNextOccurrence={onSkipNextOccurrence}
        onSkipToDate={vi.fn()}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: title })
    expect(screen.getByRole('button', { name: pick })).toBeInTheDocument()
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))

    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(onSkipNextOccurrence).not.toHaveBeenCalled()

    rerender(
      <SkipToDaySheet
        open={false}
        onClose={onClose}
        onSkipNextOccurrence={onSkipNextOccurrence}
        onSkipToDate={vi.fn()}
      />,
    )
    rerender(
      <SkipToDaySheet
        open
        onClose={onClose}
        onSkipNextOccurrence={onSkipNextOccurrence}
        onSkipToDate={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: next }))
    await waitFor(() => expect(onSkipNextOccurrence).toHaveBeenCalledOnce())
  })
})
