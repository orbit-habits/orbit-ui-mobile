import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import AppLayout from '@/app/(app)/layout'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() },
}))

const destinationLinks = ([
  ['/', 'Hoje'],
  ['/calendar', createElement('span', null, 'Calendário')],
  ['/progress', 'Progresso'],
  ['/profile?tab=general', 'Perfil'],
  ['/habits/new', 'Create'],
  ['https://example.com/calendar', 'External calendar'],
] as [string, ReactNode][]).map(([href, label]) => createElement('a', { key: href, href }, label))

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => mocks.router,
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('next/dynamic', () => ({ default: () => () => null }))
vi.mock('@/lib/providers', () => ({ Providers: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/lib/account-event-connection', () => ({ AccountEventConnection: () => null }))
vi.mock('@/app/(app)/today-provider', () => ({ TodayProvider: ({ children }: { children: ReactNode }) => children, useToday: () => undefined }))
vi.mock('@/components/shell/destination-shell', () => ({
  DestinationShell: ({ children }: { children: ReactNode }) => (
    <main>
      <nav>{destinationLinks}</nav>
      {children}
    </main>
  ),
}))
vi.mock('@/components/command/command-palette', () => ({ CommandPaletteBackground: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/motion/route-transition-shell', () => ({ RouteTransitionShell: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: createMockProfile({ hasCompletedOnboarding: true }), patchProfile: vi.fn() }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => false }))
vi.mock('@/hooks/use-timezone-auto-sync', () => ({ useTimezoneAutoSync: () => {} }))
vi.mock('@/hooks/use-onboarding-flush', () => ({ useOnboardingFlush: () => {} }))
vi.mock('@/hooks/use-retained-onboarding-guard', () => ({
  useRetainedOnboardingGuard: () => false,
  useRetainedOnboardingSession: () => ({ open: false, dismiss: vi.fn() }),
}))
vi.mock('@/hooks/use-onboarding-pro-pending', () => ({ useOnboardingProPending: () => false }))
vi.mock('@/hooks/use-onboarding-completion-queue', () => ({ useOnboardingCompletionQueue: () => false }))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabitCountLoaded: () => ({ count: 0, isLoaded: true }) }))
vi.mock('@/hooks/use-gamification', () => ({ useGamificationProfile: () => ({ crossedStreakMilestones: [], newAchievements: [] }) }))
vi.mock('@/hooks/use-chat-composer', () => ({ useChatComposer: () => ({ composerProps: {} }) }))
vi.mock('@/stores/onboarding-draft-store', () => ({
  useOnboardingDraftHydrated: () => true,
  useOnboardingHasPendingAnswers: () => false,
  useOnboardingDraftStore: (selector: (state: { pushRegistrationFailed: boolean }) => unknown) => selector({ pushRegistrationFailed: false }),
}))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: vi.fn() }) }))
vi.mock('@/components/navigation/notification-delete-notice', () => ({ NotificationDeleteNotice: () => null }))
vi.mock('@/components/ui/update-available-banner', () => ({ UpdateAvailableBanner: () => null }))
vi.mock('@/components/ui/app-toast-host', () => ({ AppToastHost: () => null }))
vi.mock('@/components/ui/trial-expired-modal', () => ({ TrialExpiredModal: () => null }))
vi.mock('@/components/ui/expiry-warning', () => ({ ExpiryWarning: () => null }))
vi.mock('@/components/onboarding/retained-onboarding-overlay', () => ({ RetainedOnboardingOverlay: () => null }))
vi.mock('@/components/referral/referral-prompt', () => ({ ReferralPrompt: () => null }))
vi.mock('@/components/milestone-share/milestone-share-prompt', () => ({ MilestoneSharePrompt: () => null }))
vi.mock('@/components/marketing-consent/marketing-consent-prompt', () => ({ MarketingConsentPrompt: () => null }))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))
vi.mock('@/components/gamification/celebration-panel', () => ({ CelebrationPanel: () => null }))
vi.mock('@/lib/api-fetch-i18n-provider', () => ({ ApiFetchI18nProvider: () => null }))

function fullPrefetches() {
  return mocks.router.prefetch.mock.calls.filter(([, options]) => options?.kind === PrefetchKind.FULL)
}

describe('AppLayout destination intent prefetch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({ isAuthenticated: true, startExpiryMonitor: () => () => {} })
    useUIStore.setState(useUIStore.getInitialState())
    render(<QueryClientProvider client={new QueryClient()}><AppLayout><p>Content</p></AppLayout></QueryClientProvider>)
  })

  afterEach(() => {
    cleanup()
    useAuthStore.setState(useAuthStore.getInitialState())
  })

  it('keeps the automatic prefetch of the four destinations and runs no full prefetch at mount', () => {
    expect(mocks.router.prefetch.mock.calls.map(([href]) => href)).toEqual(['/', '/calendar', '/progress', '/profile'])
    expect(fullPrefetches()).toEqual([])
  })

  it.each([
    ['points at', (element: Element) => fireEvent.pointerOver(element)],
    ['touches', (element: Element) => fireEvent.touchStart(element)],
    ['focuses', (element: Element) => fireEvent.focusIn(element)],
  ])('loads the full route when the user %s a destination link', (_name, act) => {
    mocks.router.prefetch.mockClear()
    act(screen.getByText('Calendário'))
    expect(mocks.router.prefetch).toHaveBeenCalledTimes(1)
    expect(mocks.router.prefetch).toHaveBeenCalledWith('/calendar', { kind: PrefetchKind.FULL })
  })

  it('keeps the query string of a destination link', () => {
    fireEvent.pointerOver(screen.getByText('Perfil'))
    expect(fullPrefetches()).toEqual([['/profile?tab=general', { kind: PrefetchKind.FULL }]])
  })

  it.each(['Create', 'External calendar', 'Content'])('runs no full prefetch for %s', (name) => {
    mocks.router.prefetch.mockClear()
    fireEvent.pointerOver(screen.getByText(name))
    fireEvent.touchStart(screen.getByText(name))
    fireEvent.focusIn(screen.getByText(name))
    expect(mocks.router.prefetch).not.toHaveBeenCalled()
  })

  it('removes the listeners on unmount', () => {
    cleanup()
    mocks.router.prefetch.mockClear()
    const link = document.createElement('a')
    link.setAttribute('href', '/progress')
    document.body.append(link)
    fireEvent.pointerOver(link)
    link.remove()
    expect(mocks.router.prefetch).not.toHaveBeenCalled()
  })
})
