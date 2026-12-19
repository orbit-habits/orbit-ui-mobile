import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import { holdAccount } from '@/__tests__/support/account-change'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

async function wait(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
  await waitForLazyContent()
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', vi.fn())
  holdAccount('user-1')
  useReferralPromptStore.setState({ promptedMilestoneKeys: [], lastPromptedAtIso: null, armedPrompt: null })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ReferralPrompt close control', () => {
  it('names the sheet by its title, and takes it away with no referral drawer and no request', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReferralPrompt />
      </QueryClientProvider>,
    )
    await act(async () => useReferralPromptStore.getState().armReferralPrompt('level-3'))
    await wait(SETTLE_DELAY_MS)
    expect(screen.getByRole('dialog', { name: 'referral.prompt.levelTitle' })).toBeInTheDocument()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    })
    await wait(1000)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
})
