import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { TRIAL_EXPIRED_SEEN_KEY } from '@orbit/shared/utils'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { LazyCelebrationPanel, LazyTrialExpiredModal } from '@/components/ui/lazy-overlays'
import { useUIStore } from '@/stores/ui-store'

vi.mock('@/components/ui/trial-expired-modal', () => ({ TrialExpiredModal: () => <p>Trial modal</p> }))
vi.mock('@/components/gamification/celebration-panel', () => ({ CelebrationPanel: () => <p>Celebration panel</p> }))

const free = createMockProfile({ plan: 'free', isTrialActive: false, trialEndsAt: null })
const expired = createMockProfile({ plan: 'free', isTrialActive: false, trialEndsAt: '2026-01-01T00:00:00Z' })

beforeEach(() => {
  localStorage.clear()
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] })
})

afterEach(() => { cleanup() })

describe('LazyTrialExpiredModal', () => {
  it('mounts the modal only when the trial expired', async () => {
    const view = render(<LazyTrialExpiredModal profile={free} />)
    await waitForLazyContent()
    expect(screen.queryByText('Trial modal')).toBeNull()

    view.rerender(<LazyTrialExpiredModal profile={expired} />)
    await waitForLazyContent()
    expect(screen.getByText('Trial modal')).toBeInTheDocument()
  })

  it('mounts the modal for the old seen flag, so it can move the flag to the account', async () => {
    localStorage.setItem(TRIAL_EXPIRED_SEEN_KEY, '1')
    render(<LazyTrialExpiredModal profile={free} />)
    await waitForLazyContent()
    expect(screen.getByText('Trial modal')).toBeInTheDocument()
  })
})

describe('LazyCelebrationPanel', () => {
  it('mounts the panel at the first celebration and keeps it mounted after the celebration ends', async () => {
    render(<LazyCelebrationPanel />)
    await waitForLazyContent()
    expect(screen.queryByText('Celebration panel')).toBeNull()

    act(() => { useUIStore.getState().enqueueCelebration('all-done', { count: 1 }) })
    await waitForLazyContent()
    expect(screen.getByText('Celebration panel')).toBeInTheDocument()

    act(() => { useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] }) })
    expect(screen.getByText('Celebration panel')).toBeInTheDocument()
  })
})
