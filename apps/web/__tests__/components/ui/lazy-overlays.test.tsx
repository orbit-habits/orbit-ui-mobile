import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { buildAccountScopedStorageKey, TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { holdAccount } from '@/__tests__/support/account-change'
import { LazyCelebrationPanel, LazyTrialExpiredModal } from '@/components/ui/lazy-overlays'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/' }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

const active = createMockProfile({ plan: 'free', isTrialActive: false, trialEndsAt: null, language: 'en' })
const expired = createMockProfile({ plan: 'free', isTrialActive: false, trialEndsAt: '2026-01-01T00:00:00Z', language: 'en' })
const scopedKey = buildAccountScopedStorageKey(TRIAL_EXPIRED_SEEN_KEY, 'user-1')
const fetchMock = vi.fn<(input: string) => Promise<Response>>()

async function mountTrialGate(profile: Profile) {
  fetchMock.mockImplementation(async () => Response.json(profile))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LazyTrialExpiredModal profile={profile} />
    </QueryClientProvider>,
  )
  await waitForLazyContent()
}

beforeEach(() => {
  localStorage.clear()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  holdAccount('user-1')
  useUIStore.setState(useUIStore.getInitialState())
})

afterEach(() => {
  cleanup()
  useAuthStore.setState(useAuthStore.getInitialState())
  vi.unstubAllGlobals()
})

describe('LazyTrialExpiredModal', () => {
  // WHY: This case runs first, because the notice loads its code once and then mounts at once. https://react.dev/reference/react/lazy
  it('shows the trial notice to an account whose trial ended, ahead of a prompt that comes while it loads', async () => {
    const loaded = mountTrialGate(expired)
    expect(useUIStore.getState().tryReservePromptOverlay('later-prompt')).toBe(false)
    await loaded
    expect(await screen.findByRole('dialog', { name: 'trial.expired.heading' })).toBeInTheDocument()
  })

  // WHY: The modal reads the profile when it mounts, so no request shows that the gate left its code unloaded. https://github.com/thomasluizon/orbit-tickets/issues/2374
  it('does not mount the notice for an account that already saw it', async () => {
    localStorage.setItem(scopedKey, '1')
    await mountTrialGate(expired)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('moves the old seen flag to the account while the trial is active', async () => {
    localStorage.setItem(TRIAL_EXPIRED_SEEN_KEY, '1')
    await mountTrialGate(active)
    await waitFor(() => expect(localStorage.getItem(scopedKey)).toBe('1'))
    expect(localStorage.getItem(TRIAL_EXPIRED_SEEN_KEY)).toBeNull()
  })
})

describe('LazyCelebrationPanel', () => {
  it('returns the focus to the element that had it after the celebration closes', async () => {
    render(<><button type="button">Origin</button><LazyCelebrationPanel /></>)
    const origin = screen.getByRole('button', { name: 'Origin' })
    act(() => { origin.focus() })
    act(() => { useUIStore.getState().enqueueCelebration('streak', { streak: 7 }) })
    await waitForLazyContent()
    await waitForLazyContent()
    const close = screen.getAllByRole('button').find((button) => button !== origin)!

    act(() => { close.focus() })
    fireEvent.click(close)

    await waitFor(() => expect(origin).toHaveFocus())
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })
})
