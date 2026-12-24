import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { StreakMend } from '@/app/(app)/progress/_components/streak-mend'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }))

const state = { showGap: true, canRepair: true, count: 2, dates: ['2026-09-08', '2026-09-09'] } as Parameters<typeof StreakMend>[0]['state']
const repair = { isPending: false, isError: false, error: null, mutate: vi.fn(), reset: vi.fn() } as unknown as Parameters<typeof StreakMend>[0]['repair']

afterEach(cleanup)

describe('the streak repair question', () => {
  it('puts keyboard focus on the question heading when it opens', () => {
    render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><StreakMend state={state} repair={repair} onDone={vi.fn()} onLater={vi.fn()} /></NextIntlClientProvider>)
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).toHaveTextContent('2')
    expect(document.activeElement).toBe(heading)
  })

  it('keeps both ways on the screen: repair and not now', () => {
    render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><StreakMend state={state} repair={repair} onDone={vi.fn()} onLater={vi.fn()} /></NextIntlClientProvider>)
    expect(screen.getByRole('button', { name: en.progressScreen.streak.repairFlow.repair })).toBeVisible()
    expect(screen.getByRole('button', { name: en.progressScreen.streak.repairFlow.notNow })).toBeVisible()
  })

  it('sends the repair for the missed days, and not now sends nothing', () => {
    const mutate = vi.fn()
    const later = vi.fn()
    const view = (
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <StreakMend state={state} repair={{ ...repair, mutate } as typeof repair} onDone={vi.fn()} onLater={later} />
      </NextIntlClientProvider>
    )
    render(view)
    fireEvent.click(screen.getByRole('button', { name: en.progressScreen.streak.repairFlow.notNow }))
    expect(later).toHaveBeenCalledTimes(1)
    expect(mutate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: en.progressScreen.streak.repairFlow.repair }))
    expect(mutate).toHaveBeenCalledWith(['2026-09-08', '2026-09-09'], expect.anything())
  })
})
