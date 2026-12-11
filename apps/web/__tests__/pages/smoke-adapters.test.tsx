import { useEffect, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { APIResponse, Page, Response } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockConfigResponse, createMockHabit, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { appConfigSchema } from '@orbit/shared/types/config'
import type { HabitPhraseReadResponse } from '@orbit/shared/types/habit'
import { formatAPIDate, normalizeHabitQueryData } from '@orbit/shared/utils'
import { SmokeDomPage, type SmokeDomLocator, expectSmokeDom } from '@/__tests__/support/smoke-dom'
import { holdAccount } from '@/__tests__/support/account-change'
import AppLayout from '@/app/(app)/layout'
import { DestinationShell } from '@/components/shell/destination-shell'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { HabitRow } from '@/components/habits/habit-row'
import { HabitList } from '@/components/habits/habit-list'
import { SetupChecklistCard } from '@/components/today/setup-checklist-card'
import { PlanSelection } from '@/components/upgrade/plan-selection'
import { GuidedPricingSection } from '@/components/upgrade/guided-pricing-section'
import { Sheet } from '@/components/ui/sheet'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { OnboardingActionsProvider } from '@/components/onboarding/onboarding-actions-context'
import { STORAGE_STATE_PATH } from '@/e2e/support/env'
import { subscriptionPlansFixture } from '@/test-support/hermetic/mock-api/fixtures/subscription-plans'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { smokeLabel } from '@/e2e/support/unique'
import { createSmokeHabit, expectAppNavigation, expectCheckout, logSmokeHabit } from '@/e2e/support/smoke-adapters'

const mocks = vi.hoisted(() => ({
  setup: vi.fn<(name: string, run: (fixtures: { page: Page }) => Promise<void>) => void>(),
  authenticate: vi.fn(),
  onboardingActions: {
    createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(),
    createGoal: vi.fn(), setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(),
    recordCompletion: vi.fn(), finishOnboarding: vi.fn(),
  },
  loadingToday: false,
  guided: false,
  phraseRead: vi.fn(),
  saved: { id: 'habit-9', title: 'Smoke guided', isGeneral: false, dueDate: '2026-11-14', dueTime: null, frequencyUnit: null, frequencyQuantity: null, isFlexible: false } as Record<string, unknown>,
  emptyToday: false,
  profile: undefined as ReturnType<typeof createMockProfile> | undefined,
  pathname: '/', wide: false, expired: false, online: true,
  create: vi.fn(), dismissCalendarImport: vi.fn(), dismissImportPrompt: vi.fn(),
  checkout: vi.fn(), suggestion: vi.fn(), toast: vi.fn(),
  consent: vi.fn(), invalidateProfile: vi.fn(),
  leveledUp: false, crossedStreakMilestones: [] as number[], newAchievements: [], clearLevelUp: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() },
  searchParams: new URLSearchParams(),
}))

vi.mock('@playwright/test', () => ({
  test: mocks.setup,
  expect: (subject: unknown) => subject instanceof SmokeSetupDomPage
    ? { toHaveURL: async (matches: (url: URL) => boolean) => { expect(matches(new URL(subject.url))).toBe(true) } }
    : expectSmokeDom(subject),
}))
vi.mock('@/e2e/support/auth', () => ({ authenticate: mocks.authenticate }))
vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname, useParams: () => ({}),
  useRouter: () => mocks.router, useSearchParams: () => mocks.searchParams,
}))
vi.mock('next/link', () => ({ default: ({ children, ...props }: { children: ReactNode; href: string }) => <a {...props}>{children}</a> }))
vi.mock('next/dynamic', () => ({ default: () => () => null }))
vi.mock('@/lib/providers', () => ({ Providers: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/lib/account-event-connection', () => ({ AccountEventConnection: () => null }))
vi.mock('@/app/(app)/today-provider', () => ({ TodayProvider: ({ children }: { children: ReactNode }) => children, useToday: () => formatAPIDate(new Date()) }))
vi.mock('@/components/command/command-palette', () => ({ CommandPalette: () => null, CommandPaletteBackground: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/motion/route-transition-shell', () => ({ RouteTransitionShell: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profile,
    patchProfile: (patch: Partial<ReturnType<typeof createMockProfile>>) => { Object.assign(mocks.profile!, patch) },
    invalidate: mocks.invalidateProfile,
  }),
  useHasProAccess: () => false, useTrialExpired: () => mocks.expired,
}))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.online }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => mocks.wide, useIsDesktop: () => mocks.wide }))
vi.mock('@/hooks/use-keyboard-shortcuts', () => ({ useKeyboardShortcuts: () => {} }))
vi.mock('@/components/navigation/notification-bell', () => ({ NotificationBell: () => null }))
vi.mock('@/hooks/use-timezone-auto-sync', () => ({ useTimezoneAutoSync: () => {} }))
vi.mock('@/hooks/use-onboarding-flush', () => ({ useOnboardingFlush: () => {} }))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: () => ({ available: false, verification: null }) }))
vi.mock('@/hooks/use-push-notification-preferences', () => ({ usePushNotificationPreferences: () => ({ supported: false }) }))
vi.mock('@/hooks/use-onboarding-pro-pending', () => ({ useOnboardingProPending: () => false }))
vi.mock('@/hooks/use-onboarding-completion-queue', () => ({ useOnboardingCompletionQueue: () => false }))
vi.mock('@/hooks/use-habit-queries', async (importOriginal) => {

return { ...await importOriginal<typeof import('@/hooks/use-habit-queries')>(),
  useHabits: () => ({ data: normalizeHabitQueryData(mocks.emptyToday ? [] : [createMockHabitScheduleItem()]), isLoading: mocks.loadingToday, error: null, dataUpdatedAt: 1, getChildren: () => [] }),
  useHabitCountLoaded: () => ({ count: 0, isLoaded: true }) }
})
vi.mock('@/hooks/use-gamification', () => ({
  useGamificationProfile: () => ({ crossedStreakMilestones: mocks.crossedStreakMilestones, newAchievements: mocks.newAchievements,
    leveledUp: mocks.leveledUp, newLevel: mocks.leveledUp ? 3 : null, clearLevelUp: mocks.clearLevelUp,
  }),
  useReportEvent: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/hooks/use-chat-composer', () => ({ useChatComposer: () => ({ composerProps: {} }) }))
vi.mock('@/stores/onboarding-draft-store', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/stores/onboarding-draft-store')>(),
  useOnboardingDraftHydrated: () => true, useOnboardingHasPendingAnswers: () => false,
}))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showPersistentError: mocks.toast, showError: mocks.toast, showSuccess: mocks.toast, showInfo: mocks.toast }) }))
vi.mock('@/lib/actions/calendar', () => ({ dismissCalendarImport: mocks.dismissCalendarImport }))
vi.mock('@/lib/actions/onboarding', () => ({ dismissImportPrompt: mocks.dismissImportPrompt }))
vi.mock('@/lib/actions/profile', () => ({ updateMarketingConsent: mocks.consent }))
vi.mock('@/components/navigation/notification-delete-notice', () => ({ NotificationDeleteNotice: () => null }))
vi.mock('@/components/ui/update-available-banner', () => ({ UpdateAvailableBanner: () => null }))
vi.mock('@/components/ui/app-toast-host', () => ({ AppToastHost: () => null }))
vi.mock('@/components/ui/expiry-warning', () => ({ ExpiryWarning: () => null }))
vi.mock('@/components/onboarding/retained-onboarding-overlay', () => ({
  RetainedOnboardingOverlay: (props: Parameters<typeof OnboardingFlow>[0]) =>
    <OnboardingActionsProvider actions={mocks.onboardingActions} isLive><OnboardingFlow {...props} /></OnboardingActionsProvider>,
}))
vi.mock('@/components/shell/composer', () => ({ Composer: () => null }))
vi.mock('@/components/gamification/celebration-panel', () => ({ CelebrationPanel: () => null }))
vi.mock('@/lib/api-fetch-i18n-provider', () => ({ ApiFetchI18nProvider: () => null }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => mocks.guided }))
vi.mock('@/hooks/use-guided-onboarding', () => ({ useGuidedOnboarding: () => mocks.guided }))
vi.mock('@/hooks/use-habit-phrase-read', () => ({ useHabitPhraseRead: () => ({ mutateAsync: mocks.phraseRead, isPending: false }) }))
vi.mock('@/hooks/use-date-interpretation', () => ({ useDateInterpretation: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: appConfigSchema.parse(createMockConfigResponse()) }) }))
vi.mock('@/hooks/use-habits', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-habits')>(),
  useHabits: () => ({ data: normalizeHabitQueryData(mocks.emptyToday ? [] : [createMockHabitScheduleItem()]), isLoading: mocks.loadingToday, error: null, dataUpdatedAt: 1, getChildren: () => [] }),
  useLogHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSkipHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useReorderHabits: () => ({ mutate: vi.fn(), isPending: false }),
  useMoveHabitParent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useHabitDetail: () => ({ data: mocks.saved }),
  useCreateHabit: () => ({ mutateAsync: mocks.create, isPending: false }),
  useCreateSubHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-habit-logging', async (importOriginal) => {

return { ...await importOriginal<typeof import('@/hooks/use-habit-logging')>(),
  useLogHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSkipHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})

vi.mock('@/hooks/use-delete-habit', () => {

return { useDeleteHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})

vi.mock('@/hooks/use-duplicate-habit', () => {

return { useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})

vi.mock('@/hooks/use-reorder-habits', () => {

return { useReorderHabits: () => ({ mutate: vi.fn(), isPending: false }) }
})

vi.mock('@/hooks/use-move-habit-parent', () => {

return { useMoveHabitParent: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})

vi.mock('@/hooks/use-create-habit', () => {

return { useCreateHabit: () => ({ mutateAsync: mocks.create, isPending: false }) }
})

vi.mock('@/hooks/use-create-sub-habit', () => {

return { useCreateSubHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: mocks.suggestion, isPending: false }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: () => ({ requestPermission: vi.fn() }) }))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: [] }), useSuggestTags: () => ({ isPending: false, mutateAsync: mocks.suggestion }),
  useCreateTag: () => ({ mutateAsync: vi.fn() }), useUpdateTag: () => ({ mutateAsync: vi.fn() }), useDeleteTag: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock('@/hooks/use-subscription-plans', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-subscription-plans')>(),
  useSubscriptionPlans: () => ({ plans: subscriptionPlansFixture }),
}))

function Checkout({ disabled = false }: { disabled?: boolean }) {
  const t = useTranslations()
  return <PlanSelection plans={subscriptionPlansFixture} isLoading={false} isError={false}
    isOnline checkoutDisabled={disabled} discountedAmount={(amount) => amount}
    checkoutLoading={null} onCheckout={mocks.checkout} onRetry={vi.fn()} t={t} />
}

function HabitCreation({ empty = false }: { empty?: boolean }) {
  const [creating, setCreating] = useState(false)
  const openCreation = () => { mocks.pathname = '/habits/new'; setCreating(true) }
  const todayFabHidden = useUIStore((state) => state.todayFabHidden)
  useEffect(() => {
    let commitReplace: ReturnType<typeof setTimeout> | undefined
    mocks.router.replace.mockImplementation((path: string) => {
      commitReplace = setTimeout(() => { mocks.pathname = path; setCreating(false) }, 300)
    })
    return () => clearTimeout(commitReplace)
  }, [])
  return <DestinationShell todayFabHidden={todayFabHidden} onCreate={openCreation}>
    {creating ? <CreateHabitModal open presentation="screen" onOpenChange={() => { mocks.pathname = '/'; setCreating(false) }} />
      : <>{empty ? <SetupChecklistCard /> : null}<HabitList view="today" filters={{}} onCreate={openCreation} /></>}
  </DestinationShell>
}

function Logging({ page, success = true, completed = false, initiallyOpen = false, onOptionsPress = () => true }: {
  page: SmokeDomPage; success?: boolean; completed?: boolean; initiallyOpen?: boolean; onOptionsPress?: () => boolean
}) {
  const [done, setDone] = useState(completed)
  const t = useTranslations()
  const [optionsOpen, setOptionsOpen] = useState(initiallyOpen)
  const [showCompleted, setShowCompleted] = useState(false)
  return <>
    <button onClick={() => { if (onOptionsPress()) setOptionsOpen((open) => !open) }}>{t('habits.listOptions')}</button>
    {optionsOpen ? <button role="menuitem" onClick={() => { setShowCompleted(true); setOptionsOpen(false) }}>{t('habits.showCompletedMenu')}</button> : null}
    {!done || showCompleted ? <HabitRow habit={createMockHabit({ title: 'Smoke log' })} state={done ? 'done' : 'empty'}
    actions={{ onLog: () => {
      setDone(true)
      page.respond?.({
        request: () => ({ method: () => 'POST', headers: () => ({ 'next-action': '<action-id>' }), postData: () => JSON.stringify(['habit-1', { date: '2026-09-04' }, 'smoke-unit-account']) }),
        ok: () => success,
      } as unknown as Response)
    } }} /> : null}
  </>
}

function mount(children: ReactNode, locale: 'en' | 'pt-BR') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(children, { wrapper: ({ children }: { children: ReactNode }) => <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}>
    <QueryClientProvider client={queryClient}>
      <style>{`[data-shell-sidebar] { display: ${mocks.wide ? 'block' : 'none'} } [data-shell-tab-bar] { display: ${mocks.wide ? 'none' : 'block'} }`}</style>
      {children}
    </QueryClientProvider>
  </NextIntlClientProvider> })
}

function smokeSetupResponse(): Pick<APIResponse, 'ok' | 'json'> {
  return { ok: () => true, json: async () => ({ userId: 'smoke-unit-account' }) }
}

class SmokeSetupDomPage extends SmokeDomPage {
  constructor(readonly locale: 'en' | 'pt-BR' = 'en') { super() }
  url = 'https://orbit.test/'
  request = {
    post: vi.fn<(path: string) => Promise<ReturnType<typeof smokeSetupResponse>>>(async () => smokeSetupResponse()),
    put: vi.fn<(path: string) => Promise<ReturnType<typeof smokeSetupResponse>>>(async () => smokeSetupResponse()),
    get: vi.fn<(path: string) => Promise<ReturnType<typeof smokeSetupResponse>>>(async () => smokeSetupResponse()),
  }
  evaluate = vi.fn(async (write: (id: string) => void, id: string) => { write(id) })
  storageState = vi.fn<(options: { path: string }) => Promise<void>>(async () => {
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('navigation', { name: (this.locale === 'en' ? en : ptBR).nav.mainNavigation })).toBeVisible()
    expect(localStorage.getItem('orbit_trial_expired_seen:smoke-unit-account')).toBe('1')
    expect(JSON.parse(localStorage.getItem('orbit_tour_sections:v1:smoke-unit-account')!)).toEqual({
      habits: true, goals: true, chat: true, calendar: true, profile: true,
    })
  })
  context() { return { storageState: this.storageState } }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.router.push.mockReset()
  mocks.router.replace.mockReset()
  mocks.pathname = '/'
  mocks.loadingToday = false
  mocks.guided = false
  mocks.phraseRead.mockResolvedValue(null)
  mocks.emptyToday = false
  mocks.wide = false
  mocks.expired = false
  mocks.online = true
  mocks.leveledUp = false
  mocks.clearLevelUp.mockImplementation(() => { mocks.leveledUp = false })
  mocks.crossedStreakMilestones = []
  mocks.profile = createMockProfile({ hasCompletedOnboarding: true, hasImportedCalendar: true, hasSeenImportPrompt: true })
  mocks.create.mockResolvedValue(undefined)
  mocks.dismissCalendarImport.mockResolvedValue(undefined)
  mocks.dismissImportPrompt.mockResolvedValue(undefined)
  mocks.consent.mockResolvedValue(undefined)
  localStorage.clear()
  holdAccount('smoke-unit-account')
  useAuthStore.setState({ isAuthenticated: true, startExpiryMonitor: () => () => {} })
  useUIStore.setState(useUIStore.getInitialState())
  useEngagementPromptStore.setState(useEngagementPromptStore.getInitialState())
})

afterEach(() => { cleanup(); vi.useRealTimers(); useAuthStore.setState(useAuthStore.getInitialState()); localStorage.clear() })

describe('smoke authentication setup', () => {
  let runSetup: (fixtures: { page: Page }) => Promise<void>
  beforeAll(async () => {
    await import('@/e2e/global.setup')
    runSetup = mocks.setup.mock.calls[0]![1]
  })

  it.each(['en', 'pt-BR'] as const)('prepares a reset account and reloads retained onboarding before saving its only sign-in in %s', async (locale) => {
    mocks.profile = createMockProfile({ hasCompletedOnboarding: false, hasSeenImportPrompt: false })
    const page = new SmokeSetupDomPage(locale)
    const navigationName = (locale === 'en' ? en : ptBR).nav.mainNavigation
    const view = mount(<AppLayout><h1>Today</h1></AppLayout>, locale)
    expect(await screen.findByRole('dialog')).toBeVisible()
    expect(screen.queryByRole('navigation', { name: navigationName })).toBeNull()
    page.request.put.mockImplementation(async (path: string) => {
      if (path === '/api/profile/onboarding') {
        mocks.profile!.hasCompletedOnboarding = true
        await act(async () => { view.rerender(<AppLayout><h1>Today</h1></AppLayout>) })
        expect(screen.getByRole('dialog')).toBeVisible()
        expect(screen.queryByRole('navigation', { name: navigationName })).toBeNull()
      }
      if (path === '/api/profile/import-prompt/dismiss') mocks.profile!.hasSeenImportPrompt = true
      return smokeSetupResponse()
    })
    page.setReload(async () => {
      expect(page.request.put.mock.calls.map(([path]) => path)).toEqual([
        '/api/profile/onboarding', '/api/profile/tour', '/api/profile/import-prompt/dismiss',
      ])
      expect(localStorage.getItem('orbit_trial_expired_seen:smoke-unit-account')).toBe('1')
      expect(localStorage.getItem('orbit_tour_sections:v1:smoke-unit-account')).toBeTruthy()
      view.unmount()
      mount(<AppLayout><h1>Today</h1></AppLayout>, locale)
      expect(screen.queryByRole('dialog', { name: (locale === 'en' ? en : ptBR).onboarding.flow.what.title })).toBeNull()
    })

    await runSetup({ page: page as unknown as Page })

    expect(mocks.authenticate).toHaveBeenCalledExactlyOnceWith(page)
    expect(page.request.post).toHaveBeenCalledExactlyOnceWith('/api/profile/reset')
    expect(page.storageState).toHaveBeenCalledExactlyOnceWith({ path: STORAGE_STATE_PATH })
  })

  it('rejects a sign-in still on login before preparing the account', async () => {
    const page = new SmokeSetupDomPage()
    page.url = 'https://orbit.test/login'

    await expect(runSetup({ page: page as unknown as Page })).rejects.toThrow()

    expect(mocks.authenticate).toHaveBeenCalledExactlyOnceWith(page)
    expect(page.request.post).not.toHaveBeenCalled()
    expect(page.storageState).not.toHaveBeenCalled()
  })

  it('rejects missing navigation after reloading without saving the session', async () => {
    const page = new SmokeSetupDomPage()
    const view = mount(<AppLayout><h1>Today</h1></AppLayout>, 'en')
    page.setReload(async () => { view.unmount(); render(<h1>Navigation missing</h1>) })

    await expect(runSetup({ page: page as unknown as Page })).rejects.toThrow(/0 matches/)

    expect(mocks.authenticate).toHaveBeenCalledExactlyOnceWith(page)
    expect(page.storageState).not.toHaveBeenCalled()
  })
})

describe.each(['en', 'pt-BR'] as const)('production smoke adapters in %s', (locale) => {
  it.each(['navigation', 'create', 'log', 'checkout'] as const)('declines real marketing consent before %s on a fresh page', async (entry) => {
    mocks.profile!.marketingEmailConsent = null
    if (entry === 'checkout') mocks.pathname = '/upgrade'
    const page = new SmokeDomPage()
    const content = entry === 'create' ? <HabitList view="today" filters={{}} onCreate={() => useUIStore.getState().setShowCreateModal(true)} />
      : entry === 'log' ? <Logging page={page} /> : <Checkout />
    vi.useFakeTimers()
    const view = mount(<AppLayout>{content}</AppLayout>, locale)
    if (entry === 'create') mocks.router.push.mockImplementation(() => {
      mocks.pathname = '/habits/new'
      view.rerender(<AppLayout><CreateHabitModal open presentation="screen" onOpenChange={() => {
        mocks.pathname = '/'
        view.rerender(<AppLayout>{content}</AppLayout>)
      }} /></AppLayout>)
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    vi.useRealTimers()
    const messages = locale === 'en' ? en : ptBR
    expect(screen.getByRole('dialog', { name: messages.marketingConsent.prompt.title })).toBeVisible()
    page.setReload(async () => { view.rerender(<AppLayout><Logging key="reload" page={page} completed /></AppLayout>) })

    if (entry === 'navigation') await expectAppNavigation(page as unknown as Page)
    else if (entry === 'create') await createSmokeHabit(page as unknown as Page, 'Smoke consent')
    else if (entry === 'log') await logSmokeHabit(page as unknown as Page, 'Smoke log')
    else await expectCheckout(page as unknown as Page)

    await waitFor(() => expect(mocks.consent).toHaveBeenCalledExactlyOnceWith({ enabled: false }, 'smoke-unit-account'))
    expect(mocks.profile!.marketingEmailConsent).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.checkout).not.toHaveBeenCalled()
  })

  it('declines marketing consent that appears after navigation', async () => {
    const page = new SmokeDomPage()
    mocks.profile!.marketingEmailConsent = false
    const view = mount(<AppLayout><Checkout /></AppLayout>, locale)
    await expectAppNavigation(page as unknown as Page)
    vi.useFakeTimers()
    mocks.profile!.marketingEmailConsent = null
    view.rerender(<AppLayout><Checkout /></AppLayout>)
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    vi.useRealTimers()
    await page.getByRole('link', { name: (locale === 'en' ? en : ptBR).nav.today, exact: true }).click()
    await waitFor(() => expect(mocks.consent).toHaveBeenCalledExactlyOnceWith({ enabled: false }, 'smoke-unit-account'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('dismisses the real habit import prompt without opening Astra', async () => {
    mocks.profile!.hasSeenImportPrompt = false
    mount(<AppLayout><Checkout /></AppLayout>, locale)
    await screen.findByRole('dialog', { name: (locale === 'en' ? en : ptBR).onboarding.wizard.importTitle })
    await expectCheckout(new SmokeDomPage() as unknown as Page)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.dismissImportPrompt).toHaveBeenCalledTimes(1)
    expect(mocks.router.push).not.toHaveBeenCalled()
    expect(mocks.checkout).not.toHaveBeenCalled()
  })

  it.each(['referral', 'milestone-share'] as const)('dismisses a real %s prompt after a milestone', async (kind) => {
    mocks.leveledUp = kind === 'referral'
    mocks.crossedStreakMilestones = kind === 'milestone-share' ? [7] : []
    vi.useFakeTimers()
    mount(<AppLayout><Checkout /></AppLayout>, locale)
    await act(async () => { useUIStore.setState({ activeCelebration: null, queuedCelebrations: [] }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })
    vi.useRealTimers()
    expect(screen.getByRole('dialog')).toBeVisible()
    await expectCheckout(new SmokeDomPage() as unknown as Page)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.checkout).not.toHaveBeenCalled()
    expect(mocks.router.push).not.toHaveBeenCalled()
  })

  it.each([false, true])('requires real navigation with the current shell, wide=%s', async (wide) => {
    mocks.wide = wide
    mount(<DestinationShell onCreate={() => {}}><h1>Today</h1></DestinationShell>, locale)
    await expectAppNavigation(new SmokeDomPage() as unknown as Page)
  })

  it('submits the real habit form once through its external footer button', async () => {
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    await createSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke creation')
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ title: 'Smoke creation' })
    expect(mocks.create.mock.calls[0]?.[0]).toHaveProperty('dueDate')
    for (const field of ['frequencyUnit', 'frequencyQuantity', 'isFlexible', 'isGeneral', 'startDate']) {
      expect(mocks.create.mock.calls[0]?.[0]).not.toHaveProperty(field)
    }
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(mocks.suggestion).not.toHaveBeenCalled()
  })

  it('keeps a failed create red with the entered title retained', async () => {
    mocks.create.mockRejectedValue(new Error('Create request failed'))
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    await expect(createSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke failure')).rejects.toThrow()
    expect(mocks.create).toHaveBeenCalledTimes(1)
    const words = (locale === 'en' ? en : ptBR).habits.form
    expect(screen.getByRole('textbox', { name: words.taskDescribe })).toHaveValue('Smoke failure')
    expect(screen.getByRole('radio', { name: `${words.typeTask}${words.typeTaskHint}` })).toHaveAttribute('aria-checked', 'true')
  })

  it('selects Habit and submits its repeating schedule through the same adapter', async () => {
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    await createSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke repeating habit', 'habit')
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      title: 'Smoke repeating habit', frequencyUnit: 'Day', frequencyQuantity: 1,
    }))
    expect(mocks.create.mock.calls[0]?.[0]).not.toHaveProperty('dueDate')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(mocks.suggestion).not.toHaveBeenCalled()
  })

  it.each([false, true])('creates from the real zero-habit Today state without a FAB, wide=%s', async (wide) => {
    mocks.wide = wide
    mocks.profile = createMockProfile({
      hasCompletedOnboarding: true, hasImportedCalendar: true, hasSeenImportPrompt: true,
      isTrialActive: false, hasCreatedFirstHabit: false, hasLoggedFirstHabit: false,
      hasTriedAstra: false, hasCompletedOnboardingChecklist: false,
    })
    mocks.emptyToday = true
    useUIStore.setState({ todayFabHidden: true })
    mount(<HabitCreation empty />, locale)
    const messages = locale === 'en' ? en : ptBR
    expect(document.querySelector('[data-shell-fab] button')).toBeNull()
    expect(screen.getByRole('region', { name: messages.today.setupChecklist.title })).toBeVisible()
    expect(screen.getByRole('button', { name: messages.habits.createManually })).toBeVisible()

    await createSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke first habit')

    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ title: 'Smoke first habit' })
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(mocks.suggestion).not.toHaveBeenCalled()
  })

  it('waits for settled Today when the initial create button disappears before the click', async () => {
    mocks.loadingToday = true
    mocks.emptyToday = true
    useUIStore.getState().setTodayFabHidden(false)
    const view = mount(<HabitCreation empty />, locale)
    let settled = false
    class LoadingTodayPage extends SmokeDomPage {
      override async checkpoint(target: SmokeDomLocator) {
        if (!settled && (target.description === 'button Create habit or button Criar hábito' || target.description.includes('[data-habit-list]'))) {
          settled = true
          mocks.loadingToday = false
          await act(async () => {
            useUIStore.getState().setTodayFabHidden(true)
            view.rerender(<HabitCreation empty />)
          })
        }
        await super.checkpoint(target)
      }
    }
    await createSmokeHabit(new LoadingTodayPage() as unknown as Page, 'Smoke settled creation')
    expect(settled).toBe(true)
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Smoke settled creation' }))
  })

  it('dismisses the real trial and subsequent calendar prompt before navigation', async () => {
    mocks.expired = true
    mocks.profile = createMockProfile({ hasCompletedOnboarding: true, hasImportedCalendar: false, hasSeenImportPrompt: true })
    mount(<AppLayout><h1>Today</h1></AppLayout>, locale)
    await screen.findByRole('dialog')
    await expectAppNavigation(new SmokeDomPage() as unknown as Page)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem('orbit_trial_expired_seen:smoke-unit-account')).toBe('1')
    expect(mocks.dismissCalendarImport).toHaveBeenCalledTimes(1)
    expect(mocks.router.push).not.toHaveBeenCalled()
  })

  it('dismisses the real calendar prompt and requires an enabled checkout without purchasing', async () => {
    mocks.pathname = '/upgrade'
    mocks.profile = createMockProfile({ hasCompletedOnboarding: true, hasImportedCalendar: false, hasSeenImportPrompt: true })
    mount(<AppLayout><Checkout /></AppLayout>, locale)
    await screen.findByRole('dialog')
    await expectCheckout(new SmokeDomPage() as unknown as Page)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.dismissCalendarImport).toHaveBeenCalledTimes(1)
    expect(mocks.checkout).not.toHaveBeenCalled()
  })

  it('handles known prompts that arrive after the initial navigation assertion', async () => {
    const page = new SmokeDomPage()
    const view = mount(<AppLayout><h1>Today</h1></AppLayout>, locale)
    await expectAppNavigation(page as unknown as Page)
    mocks.expired = true
    mocks.profile = createMockProfile({ hasCompletedOnboarding: true, hasImportedCalendar: false, hasSeenImportPrompt: true })
    view.rerender(<AppLayout><h1>Today</h1></AppLayout>)
    await screen.findByRole('dialog')
    await page.getByRole('link', { name: (locale === 'en' ? en : ptBR).nav.today, exact: true }).click()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.dismissCalendarImport).toHaveBeenCalledTimes(1)
  })

  it('leaves an unknown dialog blocking the flow', async () => {
    mount(<><DestinationShell onCreate={() => {}}><h1>Today</h1></DestinationShell>
      <Sheet open title="Unknown required decision"><p>Decision required</p></Sheet></>, locale)
    await expect(expectAppNavigation(new SmokeDomPage() as unknown as Page)).rejects.toThrow('undismissed dialog')
    expect(screen.getByRole('dialog', { name: 'Unknown required decision' })).toBeInTheDocument()
  })

  it('allows a dialog action while blocking an outside click', async () => {
    const inside = vi.fn()
    const outside = vi.fn()
    mount(<><button data-testid="outside-action" onClick={outside}>Outside</button>
      <Sheet open title="Unknown required decision">
        <button data-testid="inside-action" onClick={inside}>Inside</button>
      </Sheet></>, locale)
    const page = new SmokeDomPage()
    await page.getByTestId('inside-action').click()
    expect(inside).toHaveBeenCalledTimes(1)
    await expect(page.getByTestId('outside-action').click()).rejects.toThrow('undismissed dialog')
    expect(outside).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Unknown required decision' })).toBeInTheDocument()
  })

  it('rejects disabled checkout', async () => {
    mount(<Checkout disabled />, locale)
    await expect(expectCheckout(new SmokeDomPage() as unknown as Page)).rejects.toThrow(/enabled/)
    expect(mocks.checkout).not.toHaveBeenCalled()
  })

  it('drives the guided create flow the page shows and saves one task', async () => {
    mocks.guided = true
    mocks.create.mockResolvedValue({ id: 'habit-9' })
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    await createSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke guided task')
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ title: 'Smoke guided task' })
    expect(mocks.create.mock.calls[0]?.[0]).toHaveProperty('dueDate')
    expect(mocks.create.mock.calls[0]?.[0]).not.toHaveProperty('frequencyUnit')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('returns only after the create route closes, on the day the account shows when UTC is a day ahead', async () => {
    const saved = mocks.saved
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-26T02:00:00Z') })
    mocks.guided = true
    mocks.profile = createMockProfile({ hasCompletedOnboarding: true, hasImportedCalendar: true, hasSeenImportPrompt: true, timeZone: 'America/Sao_Paulo' })
    mocks.create.mockImplementation(async (input: { dueDate: string }) => {
      mocks.saved = { ...saved, dueDate: input.dueDate }
      return { id: 'habit-9' }
    })
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    try {
      await createSmokeHabit(new SmokeDomPage(() => mocks.pathname) as unknown as Page, 'Smoke account day')
      expect(mocks.pathname).toBe('/')
      expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Smoke account day', dueDate: '2026-11-25' }))
      expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/')
    } finally {
      mocks.saved = saved
    }
  })

  it('drives the guided create flow for a repeating habit', async () => {
    mocks.guided = true
    mocks.create.mockResolvedValue({ id: 'habit-9' })
    mocks.saved = { ...mocks.saved, frequencyUnit: 'Day', frequencyQuantity: 1 }
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    await createSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke guided habit', 'habit')
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      title: 'Smoke guided habit', frequencyUnit: 'Day', frequencyQuantity: 1,
    }))
  })

  const phraseRead = (patch: Partial<HabitPhraseReadResponse>): HabitPhraseReadResponse => ({
    read: true, emoji: null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false,
    flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [], ...patch,
  })

  it.each([
    ['a time', { dueTime: '10:30' }, 'task'],
    ['a repeat', { frequencyUnit: 'Day', frequencyQuantity: 1 }, 'task'],
    ['a time and a repeat', { dueTime: '10:30', frequencyUnit: 'Day', frequencyQuantity: 1 }, 'task'],
    ['a time', { dueTime: '10:30' }, 'habit'],
    ['a time and a repeat', { dueTime: '10:30', frequencyUnit: 'Day', frequencyQuantity: 1 }, 'habit'],
  ] as const)('answers every step the phrase reader opens when it reads %s for a %s', async (_read, patch, itemType) => {
    mocks.guided = true
    mocks.create.mockResolvedValue({ id: 'habit-9' })
    mocks.phraseRead.mockResolvedValue(phraseRead(patch))
    useUIStore.getState().setTodayFabHidden(false)
    mount(<HabitCreation />, locale)
    const title = smokeLabel('create')
    await createSmokeHabit(new SmokeDomPage() as unknown as Page, title, itemType)
    expect(mocks.phraseRead).toHaveBeenCalledTimes(1)
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ title })
    if (itemType === 'task') expect(mocks.create.mock.calls[0]?.[0]).not.toHaveProperty('frequencyUnit')
    else expect(mocks.create.mock.calls[0]?.[0]).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('finds the checkout button of the guided plan question outside the plan cards', async () => {
    mocks.guided = true
    const messages = locale === 'en' ? en : ptBR
    function GuidedCheckout() {
      const t = useTranslations()
      return <GuidedPricingSection profile={{ isTrialActive: false, aiMessagesPeriod: 'day' }} usage={null}
        plans={subscriptionPlansFixture} isLoadingPlans={false} isPlansError={false} isOnline trialDaysLeft={null}
        checkoutLoading={null} checkoutError="" discountedAmount={(amount) => amount} onCheckout={mocks.checkout}
        onStayFree={vi.fn()} onRetryPlans={vi.fn()} t={t} />
    }
    mount(<GuidedCheckout />, locale)
    const button = screen.getByRole('button', { name: messages.upgrade.plans.checkoutLabelRecommended.replace('{interval}', messages.upgrade.plans.yearly.name) })
    expect(document.querySelector('[data-tier="yearly"]')?.contains(button)).toBe(false)
    await expectCheckout(new SmokeDomPage() as unknown as Page)
    expect(mocks.checkout).not.toHaveBeenCalled()
  })

  it('rejects a failed logging response despite the optimistic check', async () => {
    const page = new SmokeDomPage()
    mount(<Logging page={page} success={false} />, locale)
    await expect(logSmokeHabit(page as unknown as Page, 'Smoke log')).rejects.toThrow(/truthy/)
  })

  it.each(['initial', 'reload', 'both'] as const)('recovers a lost list options click on %s', async (lostAt) => {
    const page = new SmokeDomPage()
    const presses = { initial: 0, reload: 0 }
    let phase: 'initial' | 'reload' = 'initial'
    const onOptionsPress = () => {
      presses[phase] += 1
      return (lostAt !== phase && lostAt !== 'both') || presses[phase] > 1
    }
    const view = mount(<Logging page={page} onOptionsPress={onOptionsPress} />, locale)
    const reloaded = vi.fn(async () => {
      phase = 'reload'
      view.rerender(<Logging key="reload" page={page} completed onOptionsPress={onOptionsPress} />)
      expect(document.querySelector('[data-habit-title="Smoke log"]')).toBeNull()
    })
    page.setReload(reloaded)

    await logSmokeHabit(page as unknown as Page, 'Smoke log')

    expect(reloaded).toHaveBeenCalledTimes(1)
    expect(presses).toEqual({ initial: lostAt === 'reload' ? 1 : 2, reload: lostAt === 'initial' ? 1 : 2 })
    expect(document.querySelector('[data-habit-title="Smoke log"]')).toHaveAttribute('data-status', 'done')
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('keeps an already open list options menu open until Show done is chosen', async () => {
    const page = new SmokeDomPage()
    const onOptionsPress = vi.fn(() => true)
    const view = mount(<Logging page={page} initiallyOpen onOptionsPress={onOptionsPress} />, locale)
    page.setReload(async () => {
      view.rerender(<Logging key="reload" page={page} completed initiallyOpen onOptionsPress={onOptionsPress} />)
    })

    await logSmokeHabit(page as unknown as Page, 'Smoke log')

    expect(onOptionsPress).not.toHaveBeenCalled()
    expect(document.querySelector('[data-habit-title="Smoke log"]')).toHaveAttribute('data-status', 'done')
  })

  it('respects the real logging control disabled reason', async () => {
    const messages = locale === 'en' ? en : ptBR
    mount(<>
      <button>{messages.habits.listOptions}</button>
      <button role="menuitem">{messages.habits.showCompletedMenu}</button>
      <HabitRow habit={createMockHabit({ title: 'Smoke log' })}
        completionReadOnly completionReason="Logging unavailable" />
    </>, locale)
    await expect(logSmokeHabit(new SmokeDomPage() as unknown as Page, 'Smoke log')).rejects.toThrow(/aria-disabled/)
  })
})
