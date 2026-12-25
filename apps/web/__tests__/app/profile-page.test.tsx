import { openApiKeyCreation, walkApiKeyCreation } from '@/__tests__/support/api-key-creation'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { bindStepUpStateToAccount, clearStepUpState, readApiKeyExpiryDraft, retainApiKeyExpiryDraft } from '@/lib/step-up-storage'
import { controlRuleProblems } from '@/__tests__/support/control-rules'
import { personalText } from '@/__tests__/support/personal-text'
import React from 'react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ShellWide } from '@/components/shell/shell-wide'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMockApiKeyCreateResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import en from '@orbit/shared/i18n/en.json'
import { createTranslator } from 'use-intl/core'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'
import { getMcpEndpointUrl } from '@orbit/shared/utils/advanced-settings'
import { PROFILE_SUBMENUS } from '@orbit/shared/utils/profile-navigation'
import { accountEventApiBase } from '@/lib/account-event-api-base'
import { configCache } from '@/lib/config-cache'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { ChevronRight, Trash2 } from '@/components/ui/icons'

import type { PushPreferenceSnapshot } from '@/hooks/use-push-notification-preferences'

interface MockDeviceState {
  count: number | undefined
  max: number
  isCurrentDeviceRegistered: boolean
  isLoading: boolean
  isError: boolean
  refresh: ReturnType<typeof vi.fn>
}

const {
  mockExportUserData,
  mockUpdateAiSummary,
  mockUpdateProactiveAstra,
  mockShellNoticeSlot,
  mockUseGamificationProfile,
  mockPatchProfile,
  mockRefetchProfile,
  mockProfileState,
  mockRouterPush,
  mockSearchParams,
  mockStepUpVerified,
  mockCreateGrant,
  mockApiKeys,
  mockCreateApiKey,
  mockRequestApiKeyCreationChallenge,
  mockApplyTheme,
  mockUpdateWeekStartDay,
  mockUpdateLanguage,
  mockTogglePush,
  mockPushPreferenceState,
  mockDeviceState,
  mockTranslate,
  mockLocale,
} = vi.hoisted(() => {
  const deviceState: MockDeviceState = { count: 0, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false, refresh: vi.fn() }
  return ({
  mockExportUserData: vi.fn(),
  mockUpdateAiSummary: vi.fn(),
  mockUpdateProactiveAstra: vi.fn(),
  mockShellNoticeSlot: vi.fn(),
  mockUseGamificationProfile: vi.fn(() => ({ profile: null })),
  mockPatchProfile: vi.fn(),
  mockRefetchProfile: vi.fn(),
  mockRouterPush: vi.fn(),
  mockSearchParams: { current: '' },
  mockStepUpVerified: { current: false },
  mockCreateGrant: { consumed: false },
  mockApiKeys: { current: [] as Record<string, unknown>[] },
  mockCreateApiKey: vi.fn(),
  mockRequestApiKeyCreationChallenge: vi.fn(),
  mockApplyTheme: vi.fn(),
  mockUpdateWeekStartDay: vi.fn(),
  mockUpdateLanguage: vi.fn(),
  mockTogglePush: vi.fn(),
  mockPushPreferenceState: { current: { supported: true, subscribed: false, permission: 'default', status: 'not-registered' } as PushPreferenceSnapshot },
  mockDeviceState: { current: deviceState },
  mockTranslate: { current: (key: string, params?: Record<string, string | number>) => key === 'profile.settingsRows.devicesCount' ? [params?.count ?? '', 'of', params?.max ?? ''].join(' ') : key },
  mockLocale: { current: 'en' },
  mockProfileState: {
    current: {
      profile: undefined as ReturnType<typeof createMockProfile> | undefined,
      isLoading: false,
      error: null as Error | null,
    },
  },
}) })

vi.mock('@/lib/actions/profile', () => ({
  exportUserData: mockExportUserData,
  updateAiSummary: mockUpdateAiSummary,
  updateProactiveAstra: mockUpdateProactiveAstra,
  updateWeekStartDay: mockUpdateWeekStartDay,
  updateLanguage: mockUpdateLanguage,
}))

vi.mock('@/hooks/use-push-notification-preferences', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  usePushNotificationPreferences: () => ({
    ...mockPushPreferenceState.current,
    loading: false,
    togglePush: mockTogglePush,
  }),
}))

vi.mock('@/hooks/use-push-subscriptions', () => ({
  usePushSubscriptions: () => mockDeviceState.current,
}))

vi.mock('@/lib/actions/api-keys', () => ({
  createApiKey: mockCreateApiKey,
  revokeApiKey: vi.fn(),
  requestApiKeyCreationChallenge: mockRequestApiKeyCreationChallenge,
}))

vi.mock('@/lib/step-up-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/step-up-storage')>()),
  beginStepUpChallenge: vi.fn(),
  isStepUpVerified: () => mockStepUpVerified.current,
  hasApiKeyCreationGrant: () => mockStepUpVerified.current && !mockCreateGrant.consumed,
  consumeApiKeyCreationGrant: () => {
    mockCreateGrant.consumed = true
  },
  clearApiKeyCreationGrant: () => {
    mockCreateGrant.consumed = true
  },
}))

vi.mock('@/hooks/use-shell-notice-slot', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useShellNoticeSlot: mockShellNoticeSlot,
}))

vi.mock('next-intl', () => ({
  useLocale: () => mockLocale.current,
  useTranslations: () => Object.assign(
    (key: string, params?: Record<string, string | number>) => mockTranslate.current(key, params),
    { raw: (key: string) => key.split('.').reduce<unknown>((message, segment) => (message && typeof message === 'object' ? (message as Record<string, unknown>)[segment] : undefined), mockLocale.current === 'en' ? en : ptBR) },
  ),
}))

vi.mock('@/hooks/use-color-scheme', () => ({
  useColorScheme: () => ({ currentTheme: 'dark', applyTheme: mockApplyTheme, toggleTheme: () => mockApplyTheme('light') }),
}))

vi.mock('next/navigation', () => ({
  usePathname: () => '/profile',
  useRouter: () => ({
    push: mockRouterPush,
    replace: mockRouterPush,
    back: vi.fn(),
    refresh: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(mockSearchParams.current),
}))

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey?: string[] }) => ({
    data: queryKey?.[0] === 'apiKeys' ? mockApiKeys.current : undefined,
    error: null,
    isLoading: false,
    isError: false,
  }),
  useQueryClient: () => ({
    cancelQueries: vi.fn(() => Promise.resolve()),
    getQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
    setQueryData: vi.fn(),
  }),
  useMutation: (options: { mutationFn?: (value: boolean) => unknown }) => ({
    mutate: (value: boolean) => options.mutationFn?.(value),
    isPending: false,
  }),
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ ...mockProfileState.current, patchProfile: mockPatchProfile, refetch: mockRefetchProfile }),
  useTrialExpired: () => true,
}))

vi.mock('@/hooks/use-gamification', () => ({
  useGamificationProfile: mockUseGamificationProfile,
  useStreakInfo: () => ({ data: { currentStreak: 0 } }),
  useReportEvent: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/stores/auth-store', () => ({
  getHeldAccountId: () => 'account-a',
  useAuthStore: (selector: (state: { logout: () => void; isAuthenticated: boolean }) => unknown) =>
    selector({ logout: vi.fn(), isAuthenticated: true }),
  useHeldAccountId: () => 'user-1',
}))

vi.mock('@/components/ui/theme-toggle', () => ({
  ThemeToggle: () => null,
}))

vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))

vi.mock('@/app/(app)/profile/_components/fresh-start-modal', () => ({
  FreshStartModal: ({ open }: { open: boolean }) => open ? <div role="dialog" aria-label="profile.freshStart.heading" /> : null,
}))

vi.mock('@/app/(app)/profile/_components/delete-account-modal', () => ({
  DeleteAccountModal: ({ open }: { open: boolean }) => open ? <div role="dialog" aria-label="profile.deleteAccount.headingAreYouSure" /> : null,
}))

vi.mock('@/app/(app)/profile/_components/profile-nav-card', () => ({
  ProfileNavCard: () => null,
}))




vi.mock('@/components/referral/referral-drawer', () => ({
  ReferralDrawer: ({ open }: { open: boolean; onOpenChange?: (open: boolean) => void }) =>
    open ? <div data-testid="profile-referral-drawer" /> : null,
}))

import ProfilePage from '@/app/(app)/profile/(overview)/page'

import ProfileAccountRoute from '@/app/(app)/profile/account/page'
import ProfilePreferencesRoute from '@/app/(app)/profile/preferences/page'
import { typeRoles } from '@orbit/shared/theme'
import ProfileAiRoute from '@/app/(app)/profile/ai/page'
import ProfileNotificationsRoute from '@/app/(app)/profile/notifications/page'
import { ProfileSubscreen } from '@/app/(app)/profile/_components/profile-subscreen'
import { useOnboardingHold } from '@/stores/onboarding-hold'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'

const PROFILE_ROUTES = { account: ProfileAccountRoute, preferences: ProfilePreferencesRoute, astra: ProfileAiRoute, notifications: ProfileNotificationsRoute }

function say(messages: object, key: string): string {
  const found = key.split('.').reduce<unknown>((message, segment) => (message && typeof message === 'object' ? (message as Record<string, unknown>)[segment] : undefined), messages)
  return typeof found === 'string' ? found : key
}

function speak(locale: 'en' | 'pt-BR') {
  mockLocale.current = locale
  const translator = createTranslator({ locale, messages: locale === 'en' ? en : ptBR, onError: () => {} } as never) as unknown as (key: string, params?: Record<string, string | number>) => string
  mockTranslate.current = (key, params) => translator(key, params)
}

describe('ProfilePage', () => {
  it.each([
    ['profile.settingsRows.editName', 'profile.editName.title'],
    ['profile.settingsRows.startOver', 'profile.freshStart.heading'],
    ['profile.settingsRows.deleteAccount', 'profile.deleteAccount.headingAreYouSure'],
  ] as const)('opens the owned dialog from the %s account action', (label, heading) => {
    render(<ProfileAccountRoute />)
    expect(screen.queryByRole('dialog', { name: heading })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(screen.getByRole('dialog', { name: heading })).toBeInTheDocument()
  })

  describe('the profile pages in Chromium', () => {
    let browserLaunch: BrowserLaunch | undefined
    let browser: Browser
    let stylesheet: string
    registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
    beforeAll(async () => {
      const source = resolve(process.cwd(), 'app/globals.css')
      stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    }, 30_000)
    afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

    const names = { short: { name: 'Ana', email: 'a@b.co' }, long: { name: 'Ana'.repeat(20), email: `${'account'.repeat(8)}@example.com` } }
    it.each((['en', 'pt-BR'] as const).flatMap((locale) => [320, 412, 1280].flatMap((width) => (['account', 'preferences', 'astra', 'notifications'] as const).flatMap((surface) => (['short', 'long'] as const).map((kind) => ({ locale, width, surface, kind }))))))('keeps each control of $surface 44 or more, inside the margin, over nothing and whole in $locale at $width with a $kind name', async ({ locale, width, surface, kind }) => {
      translateProMessages(locale)
      mockProfileState.current.profile = createMockProfile({ ...names[kind], timeZone: 'America/Sao_Paulo', weekStartDay: 1, uses24HourClock: true })
      const Destination = PROFILE_ROUTES[surface]
      const { container, unmount } = render(<Destination />)
      const markup = width >= 1024 ? `<div style="padding-inline:40px">${container.innerHTML}</div>` : container.innerHTML
      unmount()
      const problems = await controlRuleProblems(browser, stylesheet, width, markup, { height: 640 })
      expect(problems, problems.join('\n')).toEqual([])
    }, 60_000)
  })

  const proPlans = [
    { state: 'free', hasProAccess: false, isTrialActive: false, isLifetimePro: false, en: 'Free', pt: 'Grátis' },
    { state: 'trial', hasProAccess: true, isTrialActive: true, isLifetimePro: false, en: 'Trial', pt: 'Teste' },
    { state: 'paid', hasProAccess: true, isTrialActive: false, isLifetimePro: false, en: 'Active', pt: 'Ativo' },
    { state: 'lifetime', hasProAccess: true, isTrialActive: false, isLifetimePro: true, en: 'Lifetime', pt: 'Vitalício' },
  ] as const

  function translateProMessages(locale: 'en' | 'pt-BR') {
    mockLocale.current = locale
    const messages = locale === 'en' ? en : ptBR
    mockTranslate.current = (key, params) => {
      let message: unknown = messages
      for (const segment of key.split('.')) {
        message = message && typeof message === 'object'
          ? (message as Record<string, unknown>)[segment]
          : undefined
      }
      return typeof message === 'string'
        ? message.replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''))
        : key
    }
  }

  describe.each(['en', 'pt-BR'] as const)('Orbit Pro in %s', (locale) => {
    it.each(proPlans)('shows the name and the $state plan as the title, the four places and the plan line that opens Pro', (plan) => {
      speak(locale)
      const messages = locale === 'en' ? en : ptBR
      mockProfileState.current.profile = createMockProfile({
        plan: plan.hasProAccess ? 'pro' : 'free',
        hasProAccess: plan.hasProAccess,
        isTrialActive: plan.isTrialActive,
        isLifetimePro: plan.isLifetimePro,
        trialEndsAt: plan.isTrialActive ? '2099-10-09T12:00:00Z' : null,
      })
      render(<ProfilePage />)
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(messages.nav.profile)
      const title = screen.getByRole('heading', { level: 2 })
      expect(title).toHaveTextContent(mockProfileState.current.profile.name)
      expect(title).toHaveTextContent(plan.hasProAccess ? 'Orbit Pro' : messages.profile.allowance.free)
      const places = within(screen.getByTestId('profile-settings-group-you')).getAllByRole('link')
      expect(places.map((place) => place.getAttribute('href'))).toEqual([...PROFILE_SUBMENUS.map((submenu) => submenu.route), ...(plan.isLifetimePro ? [] : ['/upgrade?from=%2Fprofile'])])
      expect(places.map((place) => place.textContent)).toEqual([...PROFILE_SUBMENUS.map((submenu) => say(messages, submenu.labelKey)), ...(plan.isLifetimePro ? [] : [`Orbit Pro${locale === 'en' ? plan.en : plan.pt}`])])
      expect(screen.getByTestId('profile-settings-group-you')).toHaveTextContent(`Orbit Pro${locale === 'en' ? plan.en : plan.pt}`)
      const usage = within(screen.getByTestId('profile-usage'))
      if (plan.isLifetimePro) {
        expect(usage.queryByRole('link')).not.toBeInTheDocument()
      } else {
        const entry = usage.getByRole('link')
        expect(entry).toHaveAttribute('href', '/upgrade?from=%2Fprofile')
        fireEvent.click(entry)
      }
      expect(mockRouterPush).not.toHaveBeenCalled()
    })
  })


  it.each([true, false])('withholds the Pro entry while the plan is unknown and loading is %s', (isLoading) => {
    mockProfileState.current = { profile: undefined, isLoading, error: isLoading ? null : new Error('load failed') }
    render(<ProfilePage />)
    expect(screen.queryByText('upgrade.pitchTitle')).not.toBeInTheDocument()
  })

  it('keeps the Start over page in front while the profile reloads behind it, and shows the skeleton once the person leaves', () => {
    const view = render(<ProfileSubscreen screen="account" />)
    fireEvent.click(screen.getByRole('button', { name: /profile\.settingsRows\.startOver/ }))
    expect(screen.getByRole('dialog', { name: 'profile.freshStart.heading' })).toBeInTheDocument()
    const loaded = mockProfileState.current
    act(() => useOnboardingHold.getState().setHeld(true))
    mockProfileState.current = { profile: undefined, isLoading: true, error: null }
    view.rerender(<ProfileSubscreen screen="account" />)
    expect(screen.getByRole('dialog', { name: 'profile.freshStart.heading' })).toBeInTheDocument()
    act(() => useOnboardingHold.getState().setHeld(false))
    view.rerender(<ProfileSubscreen screen="account" />)
    expect(screen.queryByRole('dialog', { name: 'profile.freshStart.heading' })).not.toBeInTheDocument()
    mockProfileState.current = loaded
  })

  it.each([['account', 'settings'], ['preferences', 'sentence'], ['astra', 'sentence'], ['notifications', 'settings']] as const)('keeps the way back and the %s shape while the profile loads', (destination, shape) => {
    mockProfileState.current = { profile: undefined, isLoading: true, error: null }
    render(<ProfileSubscreen screen={destination} />)
    expect(document.querySelector('[data-page-skeleton]')).toHaveAttribute('data-page-skeleton', shape)
    expect(screen.getByRole('button', { name: 'common.backToProfile' })).toBeEnabled()
  })

  it.each(['account', 'preferences', 'astra', 'notifications'] as const)('offers recovery for a failed %s load and keeps its settings hidden', (destination) => {
    mockProfileState.current = { profile: undefined, isLoading: false, error: new Error('load failed') }
    const Destination = PROFILE_ROUTES[destination]
    render(<Destination />)
    expect(screen.getByRole('alert')).toHaveTextContent('errors.loadProfileTitleerrors.loadProfile')
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(mockRefetchProfile).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'common.backToProfile' })).toBeInTheDocument()
    expect(screen.queryByTestId('profile-api-keys')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('offers Notion in the sentence of Orbit once the Notion feature is on', async () => {
    speak('en')
    configCache.setAccount('notion-account')
    onTestFinished(() => { configCache.setAccount(null) })
    await configCache.fetch(configCache.getSnapshot(), () => Promise.resolve({ ...DEFAULT_CONFIG, features: { notion_integration: { enabled: true, planRequirement: null } } }))
    const Destination = PROFILE_ROUTES.astra
    render(<Destination />)
    const words = [...document.querySelectorAll('[data-sentence-word]')].map((word) => word.getAttribute('aria-label'))
    expect(words).toHaveLength(5)
    expect(words).toEqual(expect.arrayContaining([expect.stringContaining('Notion')]))
  })

  it.each(['account', 'preferences', 'astra', 'notifications'] as const)('opens %s from Perfil and shows its settings in that screen alone', (destination) => {
    speak('en')
    const top = render(<ProfilePage />)
    const route = PROFILE_SUBMENUS.find((submenu) => submenu.id === destination)!.route
    const entry = screen.getAllByRole('link').find((link) => link.getAttribute('href') === route)!
    fireEvent.click(entry)
    expect(entry).toHaveAttribute('href', route)
    top.unmount()
    const Destination = PROFILE_ROUTES[destination]
    const content = render(<Destination />)
    const words = () => [...document.querySelectorAll('[data-sentence-word]')].map((word) => word.getAttribute('aria-label'))
    if (destination === 'account') {
      const group = screen.getByTestId('profile-settings-group-account')
      for (const label of ['profile.settingsRows.export', 'profile.analytics.title', 'profile.settingsRows.startOver', 'profile.settingsRows.deleteAccount']) expect(group.textContent).toContain(say(en, label))
      expect(within(group).getByRole('button', { name: /Edit name/ })).toBeInTheDocument()
    }
    if (destination === 'preferences') {
      expect(words()).toHaveLength(7)
      expect(words().every((word) => word?.startsWith('Change: '))).toBe(true)
    }
    if (destination === 'astra') {
      expect(words()).toHaveLength(4)
      expect(words().some((word) => word?.includes('Notion'))).toBe(false)
      expect(words()).toEqual(expect.arrayContaining([expect.stringContaining('Google Calendar'), expect.stringMatching(/API key/)]))
      expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    }
    if (destination === 'notifications') {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(say(en, 'profile.notify.title').replace('|', ' '))
      expect(screen.getByRole('switch', { name: say(en, 'profile.settingsRows.alertsOnThisDevice') })).toBeInTheDocument()
      expect(screen.getByText(say(en, 'profile.settingsRows.remindersNote'))).toBeInTheDocument()
    }
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: say(en, 'common.backToProfile') }))
    expect(mockRouterPush).toHaveBeenCalledWith('/profile')
    for (const other of ['account', 'preferences'].filter((id) => id !== destination)) {
      expect(screen.queryByTestId(`profile-settings-group-${other}`)).not.toBeInTheDocument()
    }
    content.unmount()
  })

  it('forwards a checkout return to Astra without dropping settlement parameters', () => {
    mockSearchParams.current = 'subscription=success&keep=1'
    render(<ProfilePage />)
    expect(mockRouterPush).toHaveBeenCalledWith('/profile/ai?subscription=success&keep=1')
  })

  it.each([['#you', '/profile/preferences'], ['#astra', '/profile/ai'], ['#api-keys', '/profile/ai'], ['#notifications', '/profile/notifications'], ['#ending', '/profile/account']])('forwards the saved %s section to %s', (hash, destination) => {
    history.replaceState({}, '', `/profile${hash}`)
    try {
      render(<ProfilePage />)
      expect(mockRouterPush).toHaveBeenCalledWith(destination)
    } finally {
      history.replaceState({}, '', '/')
    }
  })

  it('opens settings through four sub-menu entries instead of rendering their controls on Perfil', () => {
    render(<ProfilePage />)
    for (const path of ['/profile/account', '/profile/preferences', '/profile/ai', '/profile/notifications']) {
      expect(screen.getAllByRole('link').some((link) => link.getAttribute('href') === path)).toBe(true)
    }
    expect(screen.queryByRole('button', { name: /profile.settingsRows.timezone/ })).not.toBeInTheDocument()
    expect(screen.queryByTestId('profile-api-keys')).not.toBeInTheDocument()
  })

  beforeEach(() => {
    clearStepUpState()
    useAppToastStore.setState({ currentToast: null, queue: [] })
    bindStepUpStateToAccount('user-1')
    mockPushPreferenceState.current = { supported: true, subscribed: false, permission: 'default', status: 'not-registered' }
    mockTranslate.current = (key, params) => key === 'profile.settingsRows.devicesCount' ? [params?.count ?? '', 'of', params?.max ?? ''].join(' ') : key
    mockLocale.current = 'en'
    useUIStore.getState().setAstraConversationOpen(false)
    mockExportUserData.mockReset()
    mockUpdateAiSummary.mockReset()
    mockUpdateProactiveAstra.mockReset()
    mockShellNoticeSlot.mockReset()
    mockRefetchProfile.mockReset()
    mockPatchProfile.mockReset()
    Object.defineProperties(URL, {
      createObjectURL: { configurable: true, value: vi.fn(() => 'blob:export') },
      revokeObjectURL: { configurable: true, value: vi.fn() },
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    mockUseGamificationProfile.mockClear()
    mockRouterPush.mockClear()
    mockSearchParams.current = ''
    mockStepUpVerified.current = false
    mockCreateGrant.consumed = false
    mockApiKeys.current = []
    mockCreateApiKey.mockReset()
    mockRequestApiKeyCreationChallenge.mockReset().mockResolvedValue(undefined)
    mockApplyTheme.mockReset()
    mockUpdateWeekStartDay.mockReset().mockResolvedValue(undefined)
    mockUpdateLanguage.mockReset().mockRejectedValue(new Error('save failed'))
    mockTogglePush.mockReset().mockResolvedValue(undefined)
    mockDeviceState.current = { count: 0, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false, refresh: vi.fn().mockResolvedValue(undefined) }
    mockProfileState.current = {
      profile: createMockProfile({
        plan: 'free',
        hasProAccess: false,
        currentStreak: 13,
        aiMessagesUsed: 2,
        aiMessagesLimit: 5,
      }),
      isLoading: false,
      error: null,
    }
  })

  it('renders the other ways out of Perfil in order, with no old section heading', () => {
    render(<ProfilePage />)

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
    const more = screen.getByTestId('profile-settings-group-more')
    const order = ['profile.settingsRows.wrapped', 'shareCard.entry', 'profile.widgetTitle', 'profile.calendarSync.title', 'profile.support.rowTitle', 'profile.aboutRow', 'profile.settingsRows.signOut']
    const places = order.map((label) => more.textContent.indexOf(label) === -1 ? more.innerHTML.indexOf(label) : more.textContent.indexOf(label))
    expect(places.every((place) => place >= 0), order.join()).toBe(true)
    expect(places.filter((_, index) => index !== 1)).toEqual([...places.filter((_, index) => index !== 1)].sort((left, right) => left - right))
    expect(screen.queryByText('profile.wrappedHint')).not.toBeInTheDocument()
    expect(screen.queryByText('profile.aboutRowHint')).not.toBeInTheDocument()
    for (const retired of ['profile.sections.preferences', 'profile.sections.aiFeatures', 'profile.sections.advanced', ['so', 'cial.profileNav.title'].join(''), ['profile.public', 'Profile.title'].join('')]) {
      expect(screen.queryByText(retired)).not.toBeInTheDocument()
    }
  })

  const preferenceWords = () => screen.getAllByRole('button').filter((button) => button.hasAttribute('data-sentence-word'))
  const PREFERENCE_WORD = { language: 0, theme: 1, clock: 2, zone: 3, week: 4, general: 5, motion: 6 } as const

  it('says the clock between the language and the week start, with the chosen format', () => {
    speak('en')
    mockProfileState.current.profile = createMockProfile({ uses24HourClock: true })
    render(<ProfileSubscreen screen="preferences" />)
    const words = preferenceWords()
    expect(words).toHaveLength(7)
    expect(words[PREFERENCE_WORD.clock]).toHaveAccessibleName(/24/)
    expect(words[PREFERENCE_WORD.language]!.compareDocumentPosition(words[PREFERENCE_WORD.clock]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(words[PREFERENCE_WORD.clock]!.compareDocumentPosition(words[PREFERENCE_WORD.week]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens each preference word on its own desk without leaving the page, and sends Support to its form', () => {
    speak('en')
    for (const word of ['language', 'week', 'clock', 'zone'] as const) {
      const view = render(<ProfileSubscreen screen="preferences" />)
      mockRouterPush.mockClear()
      fireEvent.click(preferenceWords()[PREFERENCE_WORD[word]]!)
      expect(mockRouterPush).not.toHaveBeenCalled()
      expect(preferenceWords()[PREFERENCE_WORD[word]]).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('radiogroup')).toBeInTheDocument()
      view.unmount()
    }
    render(<ProfilePage />)
    expect(screen.getByRole('link', { name: new RegExp(say(en, 'profile.support.rowTitle')) })).toHaveAttribute('href', '/support')
  })

  it('turns the theme and the General list on from their sentence words', () => {
    speak('en')
    const write = vi.spyOn(Storage.prototype, 'setItem')
    render(<ProfileSubscreen screen="preferences" />)
    expect(screen.queryByRole('button', { name: 'preferences.themeModeLight' })).not.toBeInTheDocument()
    fireEvent.click(preferenceWords()[PREFERENCE_WORD.theme]!)
    expect(mockApplyTheme).toHaveBeenCalled()

    fireEvent.click(preferenceWords()[PREFERENCE_WORD.general]!)
    expect(write).toHaveBeenCalledWith(expect.stringContaining('orbit_show_general_on_today'), 'true')
    write.mockRestore()
  })

  it('opens widget help inline', async () => {
    render(<ProfilePage />)
    fireEvent.click(screen.getByRole('button', { name: /profile\.widgetTitle/i }))
    await waitForLazyContent()
    expect(screen.getByRole('dialog', { name: 'profile.widgetQuestion' })).toBeInTheDocument()
  })

  it('closes the open desk on a second press of its word, on its own value and on Escape, and saves nothing', () => {
    speak('en')
    render(<ProfileSubscreen screen="preferences" />)
    mockUpdateWeekStartDay.mockClear()
    const word = () => preferenceWords()[PREFERENCE_WORD.week]!
    const chosen = () => screen.getAllByRole('radio').find((option) => option.getAttribute('aria-checked') === 'true')!
    for (const close of [() => fireEvent.click(word()), () => fireEvent.click(chosen()), () => fireEvent.keyDown(document.body, { key: 'Escape' })]) {
      fireEvent.click(word())
      expect(screen.getByRole('radiogroup')).toBeInTheDocument()
      close()
      expect(screen.queryByRole('radiogroup')).toBeNull()
    }
    expect(mockUpdateWeekStartDay).not.toHaveBeenCalled()
  })

  it('moves between the choices of a desk with the arrow keys and saves nothing before a press', () => {
    speak('en')
    render(<ProfileSubscreen screen="preferences" />)
    mockUpdateWeekStartDay.mockClear()
    fireEvent.click(preferenceWords()[PREFERENCE_WORD.week]!)
    fireEvent.keyDown(screen.getAllByRole('radio')[0]!, { key: 'ArrowRight' })
    expect(screen.getAllByRole('radio')[1]).toHaveFocus()
    expect(mockUpdateWeekStartDay).not.toHaveBeenCalled()
  })

  it('keeps the settings on the page when a refresh fails after they loaded', () => {
    speak('en')
    mockProfileState.current = { ...mockProfileState.current, isLoading: false, error: new Error('refresh failed') }
    render(<ProfileSubscreen screen="preferences" />)
    expect(preferenceWords().length).toBeGreaterThan(0)
    expect(screen.queryByText(en.errors.loadProfile)).toBeNull()
  })

  it('opens the API keys at once on the return from the code', () => {
    speak('en')
    mockProfileState.current = { ...mockProfileState.current, profile: createMockProfile({ hasProAccess: false, isTrialActive: false }) }
    mockSearchParams.current = 'view=keys'
    render(<ProfileSubscreen screen="astra" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.profile.keys.lockTitle.replace('|', ' '))
  })

  it('commits a week start choice from its desk', () => {
    speak('en')
    render(<ProfileSubscreen screen="preferences" />)
    fireEvent.click(preferenceWords()[PREFERENCE_WORD.week]!)
    fireEvent.click(screen.getByRole('radio', { name: en.settings.weekStartDay.monday }))
    expect(mockUpdateWeekStartDay).toHaveBeenCalledWith({ weekStartDay: 1 }, 'account-a')
  })

  it('submits a language choice from its desk', async () => {
    speak('en')
    render(<ProfileSubscreen screen="preferences" />)
    fireEvent.click(preferenceWords()[PREFERENCE_WORD.language]!)
    fireEvent.click(screen.getByRole('radio', { name: 'Português' }))
    await waitFor(() => expect(mockUpdateLanguage).toHaveBeenCalledWith({ language: 'pt-BR' }, 'account-a'))
  })

  it('uses the current device switch to enable browser push', () => {
    render(<ProfileSubscreen screen="notifications" />)
    fireEvent.click(screen.getByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' }))
    expect(mockTogglePush).toHaveBeenCalledWith(true)
  })

  it.each([0, 1, 5])('shows one notification switch without a count for %i devices', (count) => {
    mockDeviceState.current.count = count
    render(<ProfileSubscreen screen="notifications" />)
    expect(screen.getAllByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' })).toHaveLength(1)
    expect(screen.getByText('profile.settingsRows.alertsOnThisDevice')).toBeInTheDocument()
    expect(screen.queryByText(`${count} of 5`)).not.toBeInTheDocument()
    expect(screen.queryByText('profile.settingsRows.devices')).not.toBeInTheDocument()
  })

  it('turns a registered device off', () => {
    mockDeviceState.current.count = 5
    mockDeviceState.current.isCurrentDeviceRegistered = true
    render(<ProfileSubscreen screen="notifications" />)
    const control = screen.getByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' })
    expect(control).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(control)
    expect(mockTogglePush).toHaveBeenCalledWith(false)
  })

  it('disables the switch while devices load', () => {
    mockDeviceState.current.count = undefined
    mockDeviceState.current.isLoading = true
    render(<ProfileSubscreen screen="notifications" />)
    const control = screen.getByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' })
    expect(control).toBeDisabled()
    expect(control.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
  })

  it('keeps browser push status empty and reserves the switch while checking', () => {
    mockPushPreferenceState.current = { supported: false, subscribed: false, permission: '', status: 'checking' }
    render(<ProfileSubscreen screen="notifications" />)
    const control = screen.getByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' })
    expect(screen.queryByText('settings.notifications.unsupported')).not.toBeInTheDocument()
    expect(control).toBeDisabled()
    expect(control).toHaveAttribute('aria-busy', 'true')
    expect(control.closest('[aria-busy="true"]')).not.toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent(/^\s*$/)
  })

  it('reports unsupported after browser push checking finishes', () => {
    mockPushPreferenceState.current = { supported: false, subscribed: false, permission: '', status: 'unsupported' }
    render(<ProfileSubscreen screen="notifications" />)
    expect(screen.getByText('settings.notifications.unsupported')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' })).toBeDisabled()
  })

  it('reports the cap only after an enable attempt without prompting or registering', () => {
    mockDeviceState.current.count = 5
    render(<ProfileSubscreen screen="notifications" />)
    expect(screen.queryByText('profile.settingsRows.pushDeviceLimit')).not.toBeInTheDocument()
    const control = screen.getByRole('switch', { name: 'profile.settingsRows.alertsOnThisDevice' })
    expect(control).not.toBeDisabled()
    fireEvent.click(control)
    expect(screen.getByText('profile.settingsRows.pushDeviceLimit')).toBeInTheDocument()
    expect(control).toHaveAttribute('aria-checked', 'false')
    expect(mockTogglePush).not.toHaveBeenCalled()
  })

  it('offers retry when the device list fails', () => {
    mockDeviceState.current.isError = true
    render(<ProfileSubscreen screen="notifications" />)
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(mockDeviceState.current.refresh).toHaveBeenCalledOnce()
  })

  it('keeps the two longest rows in the second column, where a row has more room', () => {
    render(<ProfilePage />)
    const rows = [...screen.getByTestId('profile-settings-group-more').children].map((row) => row.textContent)
    expect(rows.findIndex((row) => row.includes('shareCard.entry')) % 2).toBe(1)
    expect(rows.findIndex((row) => row.includes('profile.calendarSync.title')) % 2).toBe(1)
  })

  it('restores the share progress entry beside Wrapped', () => {
    render(<ProfilePage />)
    expect(screen.getByRole('button', { name: /shareCard\.entry/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /profile\.settingsRows\.wrapped/i })).toHaveAttribute('href', '/wrapped')
  })

  it('ends the second group of Perfil with Sign out', () => {
    render(<ProfilePage />)
    const buttons = within(screen.getByTestId('profile-settings-group-more')).getAllByRole('button')
    expect(buttons.at(-1)).toHaveTextContent('profile.settingsRows.signOut')
  })

  it('routes every More of Orbit row', () => {
    const view = render(<ProfilePage />)
    const freeMore = within(screen.getByTestId('profile-settings-group-more'))

    expect(freeMore.getByRole('link', { name: /profile\.settingsRows\.wrapped/i })).toHaveAttribute('href', '/wrapped')
    expect(freeMore.getByRole('button', { name: /profile\.widgetTitle/i })).toBeInTheDocument()
    const calendarGate = freeMore.getByRole('link', { name: /profile\.calendarSync\.title/i })
    expect(calendarGate).toHaveAttribute('href', '/upgrade?from=%2Fprofile')
    expect(calendarGate).not.toHaveAttribute('aria-disabled', 'true')
    expect(freeMore.getByRole('link', { name: /profile\.support\.rowTitle/i })).toHaveAttribute('href', '/support')
    expect(freeMore.getByRole('link', { name: /profile\.aboutRow/i })).toHaveAttribute('href', '/about')
    expect(freeMore.getByText('common.proBadge')).toBeInTheDocument()

    view.unmount()
    mockRouterPush.mockClear()
    mockProfileState.current = {
      profile: createMockProfile({ plan: 'pro', hasProAccess: true }),
      isLoading: false,
      error: null,
    }
    render(<ProfilePage />)
    const proMore = within(screen.getByTestId('profile-settings-group-more'))
    expect(proMore.getByRole('link', { name: /profile\.calendarSync\.title/i })).toHaveAttribute('href', '/calendar?import=1')
    expect(proMore.queryByText('common.proBadge')).not.toBeInTheDocument()
  })

  it('shows the free daily allowance on Perfil as an enabled route to Pro', () => {
    render(<ProfilePage />)

    const usage = within(screen.getByTestId('profile-usage'))
    expect(usage.getByText('profile.allowance.usage')).toBeInTheDocument()
    expect(usage.queryByText('profile.allowance.spent')).not.toBeInTheDocument()
    const allowanceGate = usage.getByRole('link', { name: /profile\.allowance\.seePro/ })
    expect(allowanceGate).not.toHaveAttribute('aria-label', expect.stringContaining('profile.allowance.manageSubscription'))
    expect(allowanceGate).toHaveAttribute('href', '/upgrade?from=%2Fprofile')
    expect(allowanceGate).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('sends both free Orbit sentence words to Pro', () => {
    speak('en')
    mockProfileState.current.profile = createMockProfile({ plan: 'free', hasProAccess: false, proactiveAstraEnabled: false, aiSummaryEnabled: false })
    render(<ProfileSubscreen screen="astra" />)

    const proactiveGate = screen.getByRole('button', { name: `Change: ${en.profile.orbit.proactiveOff}` })
    const summaryGate = screen.getByRole('button', { name: `Change: ${en.profile.orbit.summaryOff}` })

    fireEvent.click(proactiveGate)
    fireEvent.click(summaryGate)
    expect(mockRouterPush).toHaveBeenNthCalledWith(1, '/upgrade?from=%2Fprofile%2Fai')
    expect(mockRouterPush).toHaveBeenNthCalledWith(2, '/upgrade?from=%2Fprofile%2Fai')
    expect(mockUpdateProactiveAstra).not.toHaveBeenCalled()
  })

  it.each([
    ['pt-BR', false], ['pt-BR', true], ['en', false], ['en', true],
  ] as const)('says the Orbit sentence words in %s for Pro access %s, and each word works', (locale, hasProAccess) => {
    speak(locale)
    const messages = locale === 'pt-BR' ? ptBR : en
    const word = (key: 'proactiveOn' | 'proactiveOff' | 'summaryOn' | 'summaryOff') => messages.profile.orbit.change.replace('{value}', messages.profile.orbit[key])
    mockProfileState.current.profile = createMockProfile({
      plan: hasProAccess ? 'pro' : 'free', hasProAccess, language: locale, proactiveAstraEnabled: true, aiSummaryEnabled: true,
    })
    render(<ProfileSubscreen screen="astra" />)

    const proactive = screen.getByRole('button', { name: word(hasProAccess ? 'proactiveOn' : 'proactiveOff') })
    const summary = screen.getByRole('button', { name: word(hasProAccess ? 'summaryOn' : 'summaryOff') })
    fireEvent.click(proactive)
    fireEvent.click(summary)
    if (hasProAccess) {
      expect(mockUpdateProactiveAstra).toHaveBeenCalledWith({ enabled: false }, 'account-a')
      expect(mockUpdateAiSummary).toHaveBeenCalledWith({ enabled: false }, 'account-a')
      expect(mockRouterPush).not.toHaveBeenCalled()
    } else {
      expect(mockRouterPush).toHaveBeenNthCalledWith(1, '/upgrade?from=%2Fprofile%2Fai')
      expect(mockRouterPush).toHaveBeenNthCalledWith(2, '/upgrade?from=%2Fprofile%2Fai')
      expect(mockUpdateProactiveAstra).not.toHaveBeenCalled()
    }
  })

  const openKeys = () => fireEvent.click(screen.getByRole('button', { name: /Change: .*API key/ }))
  const proProfile = (extra: Partial<ReturnType<typeof createMockProfile>> = {}) => {
    mockProfileState.current = { profile: createMockProfile({ plan: 'pro', hasProAccess: true, ...extra }), isLoading: false, error: null }
  }
  const createdKey = (id: string, key: string) => ({ success: true, response: createMockApiKeyCreateResponse({ id, key }) })

  it('shows only the API key description and the upgrade way to free accounts', () => {
    speak('en')
    render(<ProfileSubscreen screen="astra" />)
    openKeys()

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(en.profile.keys.lockTitle.replace('|', ' '))
    expect(screen.getByText(en.profile.apiKeys.description)).toBeInTheDocument()
    const upgradeRow = screen.getByRole('button', { name: en.profile.apiKeys.unlock })
    expect(screen.queryByText(en.orbitMcp.noKeys)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.profile.apiKeys.create })).not.toBeInTheDocument()
    expect(upgradeRow).toBeEnabled()

    fireEvent.click(upgradeRow)
    expect(mockRouterPush).toHaveBeenCalledWith('/upgrade?from=%2Fprofile%2Fai')
  })

  it('gives the focus back to the words of the API keys after the lock page closes', async () => {
    speak('en')
    render(<ProfileSubscreen screen="astra" />)
    openKeys()
    fireEvent.keyDown(screen.getByRole('button', { name: en.profile.apiKeys.unlock }), { key: 'Escape' })
    await waitFor(() => expect(screen.getByRole('button', { name: /Change: .*API key/ })).toHaveFocus())
  })

  it('locks the API keys of a free trial account behind Pro, never with the trial label', () => {
    speak('en')
    mockProfileState.current = {
      profile: createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: true }),
      isLoading: false,
      error: null,
    }
    render(<ProfileSubscreen screen="astra" />)
    openKeys()

    expect(screen.getByRole('button', { name: en.profile.apiKeys.unlock })).toBeEnabled()
    expect(screen.queryByText('trial.proBadge')).not.toBeInTheDocument()
    expect(screen.queryByText(en.trial.proBadge)).not.toBeInTheDocument()
  })

  it('keeps every free API key state on the enabled lock route', () => {
    speak('en')
    mockStepUpVerified.current = true
    mockApiKeys.current = [{
      id: 'key-1',
      name: 'Work key',
      keyPrefix: 'orb_live_1234',
    }]

    render(<ProfileSubscreen screen="astra" />)
    openKeys()

    const upgradeRow = screen.getByRole('button', { name: en.profile.apiKeys.unlock })
    expect(upgradeRow).toBeEnabled()
    expect(screen.queryByText('Work key')).not.toBeInTheDocument()
    fireEvent.click(upgradeRow)
    expect(mockRouterPush).toHaveBeenCalledWith('/upgrade?from=%2Fprofile%2Fai')
  })

  it('puts the step up before the API key list for Pro accounts', () => {
    speak('en')
    proProfile()
    render(<ProfileSubscreen screen="astra" />)
    openKeys()

    expect(screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction })).toBeInTheDocument()
    expect(screen.queryByText(en.orbitMcp.noKeys)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.profile.apiKeys.create })).not.toBeInTheDocument()
    expect(screen.queryByTestId('profile-api-keys')).not.toBeInTheDocument()
  })

  it('does not unlock API keys from a manually typed return hint', () => {
    speak('en')
    proProfile()
    mockSearchParams.current = 'api-keys=1'
    mockApiKeys.current = [{
      id: 'key-1',
      name: 'Work key',
      keyPrefix: 'orb_live_1234',
    }]

    render(<ProfileSubscreen screen="astra" />)
    openKeys()

    expect(screen.getByRole('button', { name: en.profile.apiKeys.stepUpAction })).toBeInTheDocument()
    expect(screen.queryByText('Work key')).not.toBeInTheDocument()
  })

  it('shows verified keys, asks before it revokes, and creates a read-only scoped key', async () => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    mockApiKeys.current = [{
      id: 'key-1',
      name: 'Work key',
      keyPrefix: 'orb_live_1234',
      scopes: [],
      isReadOnly: false,
      expiresAtUtc: null,
      createdAtUtc: '2026-09-14T12:00:00Z',
      lastUsedAtUtc: null,
      isRevoked: false,
    }]
    mockCreateApiKey.mockResolvedValue(createdKey('key-2', 'orb_secret'))
    render(<ProfileSubscreen screen="astra" />)
    openKeys()

    const keys = within(screen.getByTestId('profile-api-keys'))
    expect(keys.getByText(personalText('Work key'))).toBeInTheDocument()
    expect(keys.getByText(new RegExp(en.orbitMcp.permReadWrite))).toBeInTheDocument()
    fireEvent.click(keys.getByRole('button', { name: en.profile.apiKeys.revokeNamed.replace('{name}', 'Work key') }))
    expect(screen.getByRole('dialog', { name: en.profile.apiKeys.revokeNamedQuestion.replace('{name}', 'Work key') })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.orbitMcp.cancel }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: en.profile.apiKeys.revokeNamedQuestion.replace('{name}', 'Work key') })).not.toBeInTheDocument()
    })

    openApiKeyCreation(en.profile.apiKeys.createScoped)
    await walkApiKeyCreation(en, { name: '  Home automation  ', readOnly: true, scopes: ['readHabits'] })

    await waitFor(() => {
      expect(mockCreateApiKey).toHaveBeenCalledWith({
        name: 'Home automation',
        scopes: ['read_habits'],
        isReadOnly: true,
        expiresAtUtc: null,
      }, 'account-a')
    })
  })

  it('creates a simple key that never expires and shows it once', async () => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    mockCreateApiKey.mockResolvedValue(createdKey('key-2', 'orb_secret'))
    render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(en.profile.apiKeys.create)
    await walkApiKeyCreation(en, { name: 'Personal key' })
    await waitFor(() => expect(mockCreateApiKey).toHaveBeenCalledWith({
      name: 'Personal key', isReadOnly: false, expiresAtUtc: null,
    }, 'account-a'))
    expect(await screen.findByText('orb_secret')).toBeInTheDocument()
  })

  it('resets scoped creation after cancellation and successful creation', async () => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    mockCreateApiKey
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValueOnce(createdKey('key-2', 'orb_secret'))
    const firstView = render(<ProfileSubscreen screen="astra" />)
    openKeys()

    openApiKeyCreation(en.profile.apiKeys.createScoped)
    await walkApiKeyCreation(en, { name: 'First key', scopes: ['readHabits'] })
    expect(await screen.findByText(en.orbitMcp.createKeyError)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.common.close }))
    fireEvent.click(screen.getByRole('button', { name: en.common.discardChangesAction }))
    await waitFor(() => {
      expect(screen.queryByRole('textbox', { name: en.orbitMcp.keyName })).not.toBeInTheDocument()
    })

    openApiKeyCreation(en.profile.apiKeys.createScoped)
    expect(screen.getByRole('textbox', { name: en.orbitMcp.keyName })).toHaveValue('')
    expect(screen.queryByText(en.orbitMcp.createKeyError)).not.toBeInTheDocument()
    await walkApiKeyCreation(en, { name: 'Second key', scopes: ['readHabits'] })
    expect(await screen.findByText('orb_secret')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.orbitMcp.done }))
    await waitFor(() => {
      expect(screen.queryByText('orb_secret')).not.toBeInTheDocument()
    })

    firstView.unmount()
    mockCreateGrant.consumed = false
    render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(en.profile.apiKeys.createScoped)
    expect(screen.getByRole('textbox', { name: en.orbitMcp.keyName })).toHaveValue('')
  })

  it.each(['simple', 'scoped'] as const)('requires a fresh verified grant before creating a second key (%s)', async (mode) => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    mockCreateApiKey
      .mockResolvedValueOnce(createdKey('key-1', 'orb_first'))
      .mockResolvedValueOnce(createdKey('key-2', 'orb_second'))
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    })
    const firstView = render(<ProfileSubscreen screen="astra" />)
    openKeys()

    openApiKeyCreation(en.profile.apiKeys.create)
    await walkApiKeyCreation(en, { name: 'First key' })
    await screen.findByText('orb_first')
    fireEvent.click(screen.getByRole('button', { name: en.orbitMcp.copy }))
    expect(await screen.findByRole('button', { name: en.orbitMcp.copied })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.orbitMcp.done }))
    await waitFor(() => expect(screen.queryByText('orb_first')).not.toBeInTheDocument())

    const second = mode === 'simple' ? en.profile.apiKeys.create : en.profile.apiKeys.createScoped
    openApiKeyCreation(second)
    await waitFor(() => {
      expect(mockRouterPush).toHaveBeenCalledWith('/step-up?operation=keys')
    })
    expect(mockCreateApiKey).toHaveBeenCalledTimes(1)

    firstView.unmount()
    mockStepUpVerified.current = true
    mockCreateGrant.consumed = false
    render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(second)
    await walkApiKeyCreation(en, { name: 'Second key', ...(mode === 'scoped' ? { scopes: ['readHabits' as const] } : {}) })
    await screen.findByText('orb_second')
    expect(mockCreateApiKey).toHaveBeenLastCalledWith(expect.objectContaining({
      isReadOnly: false,
      ...(mode === 'scoped' ? { scopes: ['read_habits'] } : {}),
    }), 'account-a')
    expect(screen.getByRole('button', { name: en.orbitMcp.copy })).toBeInTheDocument()
    expect(readApiKeyExpiryDraft()).toBe('')
  })

  async function createWithDay({ name = 'Work key', scopes }: { name?: string; scopes?: readonly 'readHabits'[] } = {}) {
    reachApiKeyExpiry(name, scopes)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.scopeAction })) })
  }

  function reachApiKeyExpiry(name: string, scopes?: readonly 'readHabits'[]) {
    fireEvent.change(screen.getByRole('textbox', { name: en.orbitMcp.keyName }), { target: { value: name } })
    fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
    fireEvent.click(screen.getByRole('radio', { name: en.orbitMcp.permReadWrite }))
    if (scopes) {
      for (const scope of scopes) fireEvent.click(screen.getByRole('checkbox', { name: en.profile.apiKeys.scopes[scope] }))
      fireEvent.click(screen.getByRole('button', { name: en.common.continue }))
    }
  }

  it.each(['simple', 'scoped'] as const)('retains the expiry day when the API rejects a stale create grant (%s)', async (mode) => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    mockCreateApiKey.mockResolvedValueOnce({ success: false, challengeRequired: true })
      .mockResolvedValueOnce(createdKey('key-2', 'orb_second'))
    const scopes = mode === 'scoped' ? ['readHabits' as const] : undefined
    const label = mode === 'simple' ? en.profile.apiKeys.create : en.profile.apiKeys.createScoped
    retainApiKeyExpiryDraft('2099-12-31T23:59')
    const firstView = render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(label)
    await createWithDay({ scopes })
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/step-up?operation=keys'))
    expect(mockCreateGrant.consumed).toBe(true)
    expect(screen.queryByText(en.orbitMcp.createKeyError)).not.toBeInTheDocument()
    firstView.unmount()
    mockCreateGrant.consumed = false
    render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(label)
    reachApiKeyExpiry('Work key', scopes)
    expect(readApiKeyExpiryDraft()).toBe('2099-12-31T23:59')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.scopeAction })) })
    await screen.findByText('orb_second')
    expect(mockCreateApiKey).toHaveBeenLastCalledWith({
      name: 'Work key', ...(mode === 'scoped' ? { scopes: ['read_habits'] } : {}), isReadOnly: false, expiresAtUtc: expect.stringMatching(/^(2099-12-31|2100-01-01)T/),
    }, 'account-a')
  })

  it.each(['simple', 'scoped'] as const)('drops a late stale create response after account replacement (%s)', async (mode) => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    let rejectGrant!: () => void
    mockCreateApiKey.mockReturnValueOnce(new Promise((resolve) => {
      rejectGrant = () => resolve({ success: false, challengeRequired: true })
    }))
    render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(mode === 'simple' ? en.profile.apiKeys.create : en.profile.apiKeys.createScoped)
    await walkApiKeyCreation(en, { name: 'Personal key', ...(mode === 'scoped' ? { scopes: ['readHabits' as const] } : {}) })
    expect(mockCreateApiKey).toHaveBeenCalledTimes(1)
    act(() => {
      bindStepUpStateToAccount('user-2')
      advanceAccountGeneration()
    })
    await act(async () => {
      rejectGrant()
      await Promise.resolve()
    })
    expect(mockRequestApiKeyCreationChallenge).not.toHaveBeenCalled()
    expect(mockRouterPush).not.toHaveBeenCalled()
    expect(mockCreateGrant.consumed).toBe(false)
    expect(readApiKeyExpiryDraft()).toBe('')
    expect(screen.queryByRole('textbox', { name: en.orbitMcp.keyName })).not.toBeInTheDocument()
    openApiKeyCreation(en.profile.apiKeys.create)
    expect(screen.getByRole('textbox', { name: en.orbitMcp.keyName })).toHaveValue('')
  })

  it('revalidates a retained expiry day after verification and allows clearing it to never', async () => {
    speak('en')
    proProfile()
    mockStepUpVerified.current = true
    mockCreateApiKey.mockResolvedValueOnce({ success: false, challengeRequired: true })
    retainApiKeyExpiryDraft('2099-12-31T23:59')
    const firstView = render(<ProfileSubscreen screen="astra" />)
    openKeys()
    openApiKeyCreation(en.profile.apiKeys.create)
    await createWithDay({ name: 'Personal key' })
    await waitFor(() => expect(mockRouterPush).toHaveBeenCalledWith('/step-up?operation=keys'))
    firstView.unmount()
    mockCreateGrant.consumed = false
    const clock = vi.spyOn(Date, 'now').mockReturnValue(new Date('2100-01-01T00:00:00Z').getTime())
    try {
      render(<ProfileSubscreen screen="astra" />)
      openKeys()
      openApiKeyCreation(en.profile.apiKeys.create)
      reachApiKeyExpiry('Personal key')
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.profile.apiKeys.scopeAction })) })
      expect(screen.getByRole('alert')).toHaveTextContent(en.profile.apiKeys.expiryDayPassed)
      expect(mockCreateApiKey).toHaveBeenCalledTimes(1)
      mockCreateApiKey.mockResolvedValueOnce(createdKey('key-1', 'orb_secret'))
      await act(async () => { fireEvent.click(screen.getByRole('radio', { name: en.common.never })) })
      await screen.findByText('orb_secret')
      expect(mockCreateApiKey).toHaveBeenCalledWith({ name: 'Personal key', isReadOnly: false, expiresAtUtc: null }, 'account-a')
    } finally {
      clock.mockRestore()
    }
  })

  it('shows the trial allowance on Perfil and routes its action to the plan page', () => {
    mockProfileState.current = {
      profile: createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: true, aiMessagesUsed: 2, aiMessagesLimit: 50 }),
      isLoading: false,
      error: null,
    }
    render(<ProfilePage />)

    const usage = within(screen.getByTestId('profile-usage'))
    const entry = usage.getByRole('link', { name: /profile\.allowance\.seePro/ })
    expect(entry).toHaveAttribute('href', '/upgrade?from=%2Fprofile')
    expect(entry.getAttribute('aria-label')).not.toContain('profile.allowance.manageSubscription')
  })

  it.each([false, true])('shows the effective notifications value for Pro with trial=%s', (isTrialActive) => {
    mockProfileState.current = {
      profile: createMockProfile({ hasProAccess: true, isTrialActive, proactiveAstraEnabled: true }),
      isLoading: false, error: null,
    }
    render(<ProfileSubscreen screen="notifications" />)
    const toggle = screen.getByRole('switch', { name: 'profile.proactiveAstra.title' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)
    expect(mockUpdateProactiveAstra).toHaveBeenCalledWith({ enabled: false }, 'account-a')
  })

  it('shows a spent Pro allowance on Perfil and hands subscription management off directly', () => {
    mockProfileState.current = {
      profile: createMockProfile({ plan: 'pro', hasProAccess: true, aiMessagesUsed: 50, aiMessagesLimit: 50 }),
      isLoading: false,
      error: null,
    }
    render(<ProfilePage />)

    const usage = within(screen.getByTestId('profile-usage'))
    expect(usage.getByText('profile.allowance.spent')).toBeInTheDocument()
    const entry = usage.getByRole('link', { name: /profile\.allowance\.manageSubscription/ })
    expect(entry).toHaveAttribute('href', '/upgrade?from=%2Fprofile')
    expect(entry.getAttribute('aria-label')).not.toContain('profile.allowance.seePro')
  })

  it('shows lifetime Pro without advertising a subscription management action', () => {
    mockProfileState.current = {
      profile: createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: false, isLifetimePro: true, aiMessagesUsed: 2, aiMessagesLimit: 50 }),
      isLoading: false,
      error: null,
    }
    render(<ProfilePage />)

    const usage = within(screen.getByTestId('profile-usage'))
    expect(usage.getByText('profile.allowance.usage')).toBeInTheDocument()
    expect(usage.queryByRole('link')).not.toBeInTheDocument()
  })

  it('shows Preparing on the row and says on a page of its own that the file is saved', async () => {
    let finishExport!: (value: Record<string, never>) => void
    mockExportUserData.mockReturnValueOnce(
      new Promise((resolve) => {
        finishExport = resolve
      }),
    )
    render(<ProfileSubscreen screen="account" />)

    const exportRow = screen.getByRole('button', { name: /profile\.settingsRows\.export/i })
    fireEvent.click(exportRow)
    expect(exportRow).toHaveTextContent('dataExport.preparing')

    await act(async () => finishExport({}))
    const done = await screen.findByRole('dialog', { name: 'profile.settingsRows.export' })
    expect(within(done).getByText('dataExport.done')).toBeInTheDocument()
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce()
    fireEvent.click(within(done).getByRole('button', { name: 'common.done' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'profile.settingsRows.export' })).not.toBeInTheDocument())
  })

  it('opens the timezone desk from the zone word', () => {
    speak('en')
    render(<ProfileSubscreen screen="preferences" />)

    fireEvent.click(preferenceWords()[PREFERENCE_WORD.zone]!)

    expect(screen.getByRole('radiogroup', { name: en.profile.timezonePicker.question })).toBeInTheDocument()
  })

  it.each([true, false])('renders answered email consent %s next to the device row and the reminders note', (consent) => {
    mockProfileState.current.profile = createMockProfile({ marketingEmailConsent: consent })
    render(<ProfileSubscreen screen="notifications" />)

    const titles = [...document.querySelectorAll('[data-slot="list-row-title"]')].map((title) => title.textContent)
    expect(titles).toEqual([
      'profile.settingsRows.alertsOnThisDevice',
      'profile.proactiveAstra.title',
      'profile.marketingEmails.title',
    ])
    expect(screen.getAllByRole('switch').map((control) => control.getAttribute('aria-label'))).toEqual([
      'profile.settingsRows.alertsOnThisDevice',
      'profile.marketingEmails.title',
    ])
    expect(screen.getByRole('switch', { name: 'profile.marketingEmails.title' })).toHaveAttribute('aria-checked', String(consent))
    const note = screen.getByText('profile.settingsRows.remindersNote')
    expect(screen.getByRole('switch', { name: 'profile.marketingEmails.title' }).compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('renders only the drawn Notifications rows, and asks the unanswered email question, in order', () => {
    render(<ProfileSubscreen screen="notifications" />)

    const screenElement = document.querySelector('[data-screen="sentence"]')!
    const controls = [...screenElement.querySelectorAll('button, a:not([data-sentence-word]), input, [role="switch"]')]
      .filter((control) => control.closest('[data-screen="sentence"]') === screenElement && !control.closest('.k-top') && !control.closest('[hidden]'))
      .map((control) => `${control.getAttribute('role') ?? control.tagName.toLowerCase()}: ${control.getAttribute('aria-label') ?? control.textContent}`)

    expect(controls, JSON.stringify(controls)).toEqual([
      'switch: profile.settingsRows.alertsOnThisDevice',
      'button: profile.proactiveAstra.titlecommon.proBadge',
      'button: profile.marketingEmails.decline',
      'button: profile.marketingEmails.accept',
    ])
    const text = screenElement.textContent
    const order = ['profile.settingsRows.alertsOnThisDevice', 'profile.proactiveAstra.title', 'profile.marketingEmails.question', 'profile.marketingEmails.questionDescription', 'profile.settingsRows.remindersNote']
    expect(order.map((label) => text.indexOf(label))).toEqual([...order.map((label) => text.indexOf(label))].sort((left, right) => left - right))
    expect(order.every((label) => text.includes(label))).toBe(true)
  })

  it('restores the analytics switch and explains a failed local save', async () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage failed')
    })
    try {
      render(<ProfileSubscreen screen="account" />)
      const control = screen.getByRole('switch', { name: 'profile.analytics.title' })
      fireEvent.click(control)
      await waitFor(() => expect(control).toHaveAttribute('aria-checked', 'true'))
      expect(screen.getByRole('status')).toHaveTextContent('profile.analytics.saveError')
    } finally {
      write.mockRestore()
    }
  })

  it('shows one settings skeleton before the groups arrive', () => {
    mockProfileState.current = {
      profile: createMockProfile({ hasProAccess: false }),
      isLoading: true,
      error: null,
    }
    render(<ProfilePage />)

    expect(screen.getByRole('progressbar', { name: 'profile.loading' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-page-skeleton="settings"]')).toHaveLength(1)
    expect(screen.getAllByRole('heading').map((heading) => heading.tagName)).toEqual(['H1'])
    expect(screen.queryByTestId('profile-settings-groups')).not.toBeInTheDocument()
  })
})

it('keeps the failure and its way to try again while a row reads the profile again', () => {
  mockProfileState.current = { profile: undefined, isLoading: false, error: new Error('load failed') }
  const view = render(<ProfilePage />)
  expect(screen.getByText('errors.loadProfile')).toBeInTheDocument()
  mockProfileState.current = { profile: undefined, isLoading: true, error: null }
  view.rerender(<ProfilePage />)
  expect(screen.getByText('errors.loadProfile')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'common.retry' })).toBeEnabled()
})

it('places the Perfil bell inside the destination scroller and opens Avisos', () => {
  mockTranslate.current = (key) => key
  mockProfileState.current = { profile: createMockProfile(), isLoading: false, error: null }
  mockRouterPush.mockClear()
  const { container } = render(<ShellWide astraRow={{ label: 'Astra', onOpen: () => {} }} items={[]} activeId="perfil" navLabel="Navigation" tabBar={<nav>Tabs</nav>}><ProfilePage /></ShellWide>)
  const bell = screen.getByRole('button', { name: 'notifications.bell' })
  expect(container.querySelector('[data-shell-scroller]')).toContainElement(bell)
  fireEvent.click(bell)
  expect(mockRouterPush).toHaveBeenCalledWith('/notifications')
})
