import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

vi.mock('next/link', () => ({
  default: ({ children, ...props }: { children: React.ReactNode; href: string }) => (
    <a {...props}>{children}</a>
  ),
}))

vi.mock('dompurify', () => ({
  default: { sanitize: (html: string) => html },
}))

vi.mock('@orbit/shared/utils/plural', () => ({
  plural: (text: string) => text,
}))

let mockTrialExpired = false
let mockPathname = '/'
const mockPush = vi.fn()
const { mockUseSubscriptionPlans } = vi.hoisted(() => ({
  mockUseSubscriptionPlans: vi.fn(() => ({
    plans: { savingsPercent: 41 },
  })),
}))

vi.mock('@/hooks/use-profile', () => ({
  useTrialExpired: () => mockTrialExpired,
}))

vi.mock('@/hooks/use-subscription-plans', () => ({
  useSubscriptionPlans: mockUseSubscriptionPlans,
}))

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush }),
}))

import { buildAccountScopedStorageKey } from '@orbit/shared/utils'
import { TrialExpiredModal } from '@/components/ui/trial-expired-modal'
import { useUIStore } from '@/stores/ui-store'
import { holdAccount } from '@/__tests__/support/account-change'

const SEEN_KEY = buildAccountScopedStorageKey('orbit_trial_expired_seen', 'user-1')

describe('TrialExpiredModal', () => {
  beforeEach(() => {
    mockTrialExpired = false
    mockPathname = '/'
    mockPush.mockClear()
    mockUseSubscriptionPlans.mockClear()
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    useUIStore.setState({ openOverlayIds: [], showCreateModal: false })
  })

  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('renders nothing when trial is not expired', () => {
    mockTrialExpired = false
    const { container } = render(<TrialExpiredModal />)
    expect(container.innerHTML).toBe('')
    expect(mockUseSubscriptionPlans).toHaveBeenCalledWith({ enabled: false })
  })

  it('renders nothing when already dismissed via localStorage', () => {
    mockTrialExpired = true
    localStorage.setItem(SEEN_KEY, '1')
    const { container } = render(<TrialExpiredModal />)
    expect(container.innerHTML).toBe('')
  })

  it('renders nothing on the upgrade page itself', () => {
    mockTrialExpired = true
    mockPathname = '/upgrade'
    const { container } = render(<TrialExpiredModal />)
    expect(container.innerHTML).toBe('')
  })

  it('renders the modal when trial is expired and not dismissed', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    expect(screen.getByRole('dialog', { name: 'pro.trial.title' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'trial.expired.heading' })).toBeInTheDocument()
    expect(mockUseSubscriptionPlans).toHaveBeenCalledWith({ enabled: true })
  })

  it('offers its actions in order inside the moment', async () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    const moment = document.querySelector('[data-prompt-moment]')!
    const expected = ['trial.expired.subscribe', 'trial.expired.continueFree']
    const found = Array.from(moment.querySelectorAll('button')).map((button) => button.textContent).filter((name) => expected.includes(name))
    expect(found).toEqual(expected)
  })

  it('waits for an open sheet before presenting the trial notice', async () => {
    mockTrialExpired = true
    useUIStore.getState().registerOpenOverlay('existing-sheet')
    render(<TrialExpiredModal />)
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => useUIStore.getState().unregisterOpenOverlay('existing-sheet'))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('renders the paused feature rows', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    expect(screen.getByText(/^trial\.expired\.aiCeiling/)).toBeInTheDocument()
    expect(screen.getByText(/^trial\.expired\.calendarSync/)).toBeInTheDocument()
    expect(screen.getByText(/^trial\.expired\.retrospective/)).toBeInTheDocument()
    expect(screen.getByText(/^trial\.expired\.proactiveAi/)).toBeInTheDocument()
    expect(screen.queryByText('trial.expired.subHabits')).not.toBeInTheDocument()
    expect(screen.queryByText('trial.expired.goals')).not.toBeInTheDocument()
  })

  it('names each paused feature with its paused status, once each, in order', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    const rows = within(screen.getByRole('list', { name: 'trial.expired.heading' })).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(['aiCeiling', 'calendarSync', 'retrospective', 'proactiveAi'].map((feature) => `trial.expired.${feature} · trial.expired.paused`))
    expect(screen.getAllByText(/trial\.expired\.paused/)).toHaveLength(4)
  })

  it('renders the annual saving from the plans payload', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    expect(screen.getByText('trial.expired.savings')).toBeInTheDocument()
  })

  it('renders the quiet subtitle copy', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    expect(screen.getByText('trial.expired.subtitleQuiet')).toBeInTheDocument()
  })

  it('renders the subscribe button and routes to upgrade on click', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    const subscribe = screen.getByText('trial.expired.subscribe')
    expect(subscribe).toBeInTheDocument()
    fireEvent.click(subscribe)
    expect(mockPush).toHaveBeenCalledWith('/upgrade?from=%2F')
  })

  it('renders the continue free button', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    expect(screen.getByText('trial.expired.continueFree')).toBeInTheDocument()
  })

  it('dismisses when continue free button is clicked', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    fireEvent.click(screen.getByText('trial.expired.continueFree'))
    expect(localStorage.getItem(SEEN_KEY)).toBe('1')
  })

  it('dismisses when subscribe link is clicked', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    fireEvent.click(screen.getByText('trial.expired.subscribe'))
    expect(localStorage.getItem(SEEN_KEY)).toBe('1')
  })

  it('dismisses through the sheet when the close control is used', () => {
    mockTrialExpired = true
    render(<TrialExpiredModal />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))

    expect(localStorage.getItem(SEEN_KEY)).toBe('1')
  })

  it('shows B trial notice after A dismisses it in a mounted shell', () => {
    mockTrialExpired = true
    holdAccount('account-a')
    const modal = render(<TrialExpiredModal />)
    fireEvent.click(screen.getByText('trial.expired.continueFree'))
    expect(localStorage.getItem('orbit_trial_expired_seen:account-a')).toBe('1')

    act(() => holdAccount('account-b'))
    modal.rerender(<TrialExpiredModal />)

    expect(screen.getByText('trial.expired.continueFree')).toBeInTheDocument()
  })
})
