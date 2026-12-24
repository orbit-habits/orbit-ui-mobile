import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { completeOnboardingOrQueue, useOnboardingCompletionQueue } from '@/hooks/use-onboarding-completion-queue'
import { useRetainedOnboardingGuard, useRetainedOnboardingSession } from '@/hooks/use-retained-onboarding-guard'
import { setOnboardingProPending, useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { runServerAction } from '@/lib/client-action'
import { setApiFetchTranslate } from '@/lib/api-fetch'
import { useVersionGateStore } from '@/stores/version-gate-store'
import React from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Profile } from '@orbit/shared/types/profile'
import type { HabitSetupSuggestion } from '@orbit/shared/types/habit'
import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { RetainedOnboardingOverlay } from '@/components/onboarding/retained-onboarding-overlay'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'
import { useAuthStore } from '@/stores/auth-store'
import { setAccountId } from '@/lib/account-scope'
import AuthLayout from '@/app/(auth)/layout'
import OnboardingLayout from '@/app/(onboarding)/layout'
import { useLoginFlow } from '@/app/(auth)/login/use-login-flow'
import { useBufferOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { installWebLocks } from '@/__tests__/helpers/web-locks'
import { resetAuthStore } from '@/__tests__/support/account-change'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'

const mocks = vi.hoisted(() => {
  const profile = { aiMessagesLimit: 5, aiMessagesUsed: 0, timeZone: 'UTC' as string | null, hasProAccess: true, isTrialActive: false, isLifetimePro: false, trialEndsAt: null as string | null }
  return {
    finalFinish: undefined as (() => Promise<void>) | undefined,
    useRealPush: false,
    isOnline: true,
    wide: false,
    dialogOpenChanges: vi.fn(),
    createHabit: vi.fn(),
    updateHabit: vi.fn(),
    recordCompletion: vi.fn(),
    finishOnboarding: vi.fn(),
    suggest: vi.fn(),
    anonymous: vi.fn(),
    anonymousAvailable: false,
    locale: 'en',
    realProposal: false,
    subscribe: vi.fn(),
    requestPermissionOnly: vi.fn(),
    navigate: vi.fn(),
    refetchProfile: vi.fn(),
    updateTimezone: vi.fn(),
    profileAvailable: true,
    profile,
    push: { supported: true, permission: 'default', status: 'not-registered' },
    liveActions: vi.fn(),
  }
})

const NavigationContext = React.createContext({ url: '/', navigate: mocks.navigate as (url: string) => void })

vi.mock('@/components/onboarding/onboarding-actions-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/onboarding/onboarding-actions-context')>()),
  useLiveOnboardingActions: () => mocks.liveActions(),
}))

vi.mock('@base-ui/react/dialog', async (importOriginal) => {
  const { Dialog } = await importOriginal<typeof import('@base-ui/react/dialog')>()
  type RootProps = Omit<React.ComponentProps<typeof Dialog.Root>, 'children'> & { children: React.ReactNode }
  function ObservedDialogRoot(props: RootProps) {
    return <Dialog.Root {...props} onOpenChange={(...args) => {
      mocks.dialogOpenChanges(...args)
      props.onOpenChange?.(...args)
    }}><Dialog.Trigger>reopen onboarding</Dialog.Trigger>{props.children}</Dialog.Root>
  }
  return { Dialog: { ...Dialog, Root: ObservedDialogRoot } }
})

vi.mock('next-intl', () => ({
  useLocale: () => mocks.locale,
  useTranslations: () => (key: string, values?: Record<string, unknown>) => key === 'habits.flow.progress' ? `${key} ${String(values?.position)}/${String(values?.total)}` : key,
}))
vi.mock('next/navigation', async (importOriginal) => ({ ...(await importOriginal<typeof import('next/navigation')>()), useRouter: () => { const { navigate } = React.useContext(NavigationContext); return { push: navigate, replace: navigate } }, usePathname: () => new URL(React.useContext(NavigationContext).url, 'https://orbit.test').pathname, useSearchParams: () => new URL(React.useContext(NavigationContext).url, 'https://orbit.test').searchParams }))
vi.mock('@/lib/providers', () => ({ Providers: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.isOnline }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => mocks.wide }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: mocks.profileAvailable ? mocks.profile : undefined, refetch: mocks.refetchProfile }) }))
vi.mock('@/lib/actions/profile', () => ({ updateTimezone: mocks.updateTimezone }))
vi.mock('@/hooks/use-habit-suggestion', () => ({
  useHabitSuggestion: () => ({ mutateAsync: mocks.suggest, isPending: false }),
}))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: (isLive: boolean) => ({ available: isLive || mocks.anonymousAvailable, mutateAsync: isLive ? mocks.suggest : mocks.anonymous, verification: null, cancel: vi.fn() }) }))
vi.mock('@/hooks/use-push-notification-preferences', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/hooks/use-push-notification-preferences')>()
  return {
    usePushNotificationPreferences: () => mocks.useRealPush ? original.usePushNotificationPreferences() : mocks.push,
    subscribeToPushNotifications: mocks.subscribe,
    requestWebPushPermission: mocks.requestPermissionOnly,
  }
})
vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, label, accessibleName, 'data-proposed': dataProposed, onClick, disabled, loading, variant = 'primary', size = 'md', descriptionId }: { children: React.ReactNode; label?: string; accessibleName?: string; 'data-proposed'?: string; onClick: () => void; disabled?: boolean; loading?: boolean; variant?: string; size?: string; descriptionId?: string }) => <button type="button" aria-label={accessibleName ?? label} disabled={disabled || loading} onClick={onClick} data-variant={variant} data-size={size} data-proposed={dataProposed} aria-describedby={descriptionId}>{children}</button>,
}))
vi.mock('@/components/ui/toast', () => ({ Toast: ({ message, actionLabel, onAction }: { message: string; actionLabel?: string; onAction?: () => void }) => <div role="status">{message}{actionLabel ? <button type="button" onClick={onAction}>{actionLabel}</button> : null}</div> }))
vi.mock('@/components/onboarding/onboarding-pro-step', () => ({ OnboardingProStep: ({ onFinish, ref }: { onFinish: (destination?: string) => Promise<void>; ref?: React.Ref<{ exit: (destination?: string) => void }> }) => {
  mocks.finalFinish = onFinish
  React.useImperativeHandle(ref, () => ({ exit: (destination?: string) => { void onFinish(destination) } }))
  return <div data-testid="pro-step"><button type="button" onClick={() => void onFinish()}>enter-day</button></div>
} }))
vi.mock('@/components/onboarding/onboarding-complete', () => ({ OnboardingComplete: ({ dueToday, general, onFinish }: { dueToday: boolean; general: boolean; onFinish: () => void }) => <div data-testid="done" data-due-today={String(dueToday)} data-general={String(general)}><button type="button" onClick={onFinish}>finish</button></div> }))

async function reminderScreen() {
  await waitFor(() => expect(document.querySelector('[data-onboarding-flow]')).toHaveAttribute('data-view', 'remind'))
  return screen.getByRole('heading', { level: 1 })
}

function actions(): OnboardingActions {
  return {
    createHabit: mocks.createHabit,
    updateHabit: mocks.updateHabit,
    createHabitsBulk: vi.fn(),
    logHabit: vi.fn(),
    createGoal: vi.fn(),
    setWeekStartDay: vi.fn(),
    deferPushRegistration: vi.fn(),
    recordCompletion: mocks.recordCompletion,
    finishOnboarding: mocks.finishOnboarding,
  }
}

function RetainedRecoverySource({ profile }: Readonly<{ profile: Profile }>) {
  const pendingPro = useOnboardingProPending()
  const completionQueued = useOnboardingCompletionQueue()
  const pushRegistrationFailed = useOnboardingDraftStore((state) => state.pushRegistrationFailed)
  const required = useRetainedOnboardingGuard(profile, completionQueued, pushRegistrationFailed)
  const session = useRetainedOnboardingSession(required || pendingPro)
  const authenticated = useAuthStore((state) => state.isAuthenticated)
  return authenticated && session.open
    ? <RetainedOnboardingOverlay finalStepOnly={pendingPro} onExit={session.dismiss} />
    : <span>destination ready</span>
}

function mount(isLive: boolean) {
  return render(<OnboardingActionsProvider actions={actions()} isLive={isLive}><OnboardingFlow /></OnboardingActionsProvider>)
}

async function reachReminder(isLive: boolean) {
  if (isLive) mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
  mount(isLive)
  typePhrase('Walk every Monday at 18:00')
  fireEvent.click(await answerOpenStepsUntilCreate())
  await reminderScreen()
}

const originalTimeZone = process.env.TZ

const flowView = () => document.querySelector('[data-onboarding-flow]')!.getAttribute('data-view')
function progress() {
  const [, position, total] = /(\d+)\/(\d+)$/.exec(screen.getByRole('progressbar').getAttribute('aria-label')!)!
  return { position: Number(position), total: Number(total) }
}
const pick = (name: string) => fireEvent.click(screen.queryByRole('button', { name }) ?? screen.getByRole('radio', { name }))
const dayButton = (day: string) => screen.getByRole('button', { name: `onboarding.flow.when.daysLong.${day}` })
const sentenceWords = () => within(screen.getByRole('heading', { level: 1 })).getAllByRole('button')
const emojiWell = () => screen.getByRole('button', { name: 'habits.form.emojiOpenPicker' })
const typePhrase = (value: string) => {
  fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
}

async function answerOpenStepsUntilCreate(mode = 'fixed') {
  for (let guard = 0; guard < 6; guard += 1) {
    await act(async () => {})
    const create = screen.queryByRole('button', { name: 'onboarding.flow.create' })
    if (create) return create
    if (flowView() === 'mode') pick(`onboarding.flow.guided.mode.${mode}`)
    else pick('onboarding.flow.continue')
  }
  return screen.getByRole('button', { name: 'onboarding.flow.create' })
}

async function reachDone(isLive: boolean) {
  await reachReminder(isLive)
  fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.deny' }))
  await screen.findByTestId('done')
}

describe('OnboardingFlow state model', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Reflect.deleteProperty(navigator, 'serviceWorker')
    if (originalTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimeZone
  })

  beforeEach(() => {
    mocks.useRealPush = false
    mocks.isOnline = true
    mocks.wide = false
    vi.clearAllMocks()
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    setApiFetchTranslate((key) => key)
    mocks.finishOnboarding.mockReset()
    mocks.recordCompletion.mockReset().mockResolvedValue(undefined)
    mocks.suggest.mockReset()
    vi.useRealTimers()
    Object.assign(mocks.profile, createMockProfile({ hasProAccess: true, isTrialActive: false, plan: 'pro' }))
    mocks.profile.aiMessagesUsed = 0
    mocks.profile.timeZone = 'UTC'
    mocks.locale = 'en'
    mocks.realProposal = false
    mocks.anonymousAvailable = false
    mocks.anonymous.mockReset()
    mocks.profileAvailable = true
    mocks.refetchProfile.mockResolvedValue({ data: mocks.profile })
    mocks.updateTimezone.mockResolvedValue(undefined)
    mocks.push.supported = true
    mocks.push.permission = 'default'
    mocks.push.status = 'not-registered'
    mocks.createHabit.mockResolvedValue({ id: 'habit-1', title: 'Walk' })
    mocks.subscribe.mockResolvedValue({ supported: true, subscribed: true, permission: 'granted', status: 'registered' })
    mocks.requestPermissionOnly.mockResolvedValue('granted')
    useOnboardingDraftStore.getState().reset()
    useOnboardingDraftStore.setState({ introSeen: true })
    useAppToastStore.setState({ currentToast: null, queue: [] })
    useUIStore.setState({ openOverlayIds: [] })
    mocks.liveActions.mockReturnValue(actions())
  })

  it.each(['suggestion', 'creation'])('announces a stale %s once before onboarding completes', async (operation) => {
    const staleAction = () => runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action')))
    if (operation === 'suggestion') mocks.suggest.mockImplementation(staleAction)
    else {
      mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
      mocks.createHabit.mockImplementation(staleAction)
    }
    render(<RetainedOnboardingOverlay />)
    const dialog = await screen.findByRole('dialog')
    const region = dialog.querySelector('[data-update-live-region]')
    expect(region).toBeEmptyDOMElement()
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk every Monday at 18:00' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' })) })
    if (operation === 'creation') {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.create' })) })
    }
    expect(region).toHaveTextContent('errors.api.appUpdated')
    expect(screen.getAllByText('errors.api.appUpdated')).toHaveLength(1)
    expect(dialog).toContainElement(screen.getByRole('button', { name: 'errors.api.reload' }))
    expect(screen.queryByTestId('done')).not.toBeInTheDocument()
  })

  it.each([true, false])('announces a stale finish once in onboarding when isLive=%s', async (isLive) => {
    await reachDone(isLive)
    const dialog = screen.getByRole('dialog')
    const region = dialog.querySelector('[data-update-live-region]')
    expect(region).toBeEmptyDOMElement()
    mocks.finishOnboarding.mockImplementation(() => runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action'))))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'finish' })) })
    expect(region).toHaveTextContent('errors.api.appUpdated')
    expect(screen.getAllByText('errors.api.appUpdated')).toHaveLength(1)
    expect(dialog).toContainElement(screen.getByRole('button', { name: 'errors.api.reload' }))
  })

  it.each(['offline', 'ONBOARDING_LIMIT', 'ONBOARDING_UNAVAILABLE', 'proof unavailable', 'daily ceiling', 'error'])('keeps the manual drawing after %s', async (reason) => {
    mocks.anonymousAvailable = reason !== 'offline'
    mocks.anonymous.mockRejectedValue(new Error(reason))
    mount(false)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk every Monday at 18:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    await waitFor(() => expect(flowView()).toBe('summary'))
    expect(emojiWell()).not.toHaveAttribute('data-proposed')
    expect(document.querySelector('.k-say .k-add')).toBeNull()
    expect(mocks.suggest).not.toHaveBeenCalled()
    expect(progress()).toEqual({ position: 2, total: 3 })
  })

  it.each([
    { locale: 'pt-BR', sentence: 'Meditar dez minutos depois do café, menos aos domingos' },
    { locale: 'en', sentence: 'Read every day except for Sunday' },
    { locale: 'en', sentence: 'Read not this Sunday' },
    { locale: 'en', sentence: 'Read but not next Saturday' },
    { locale: 'pt-BR', sentence: 'Ler todo dia exceto no próximo domingo' },
    { locale: 'pt-BR', sentence: 'Ler não no próximo domingo' },
    { locale: 'pt-BR', sentence: 'Ler menos neste sábado' },
  ])('keeps $sentence unresolved and permits a manual Monday schedule', async ({ locale, sentence }) => {
    mocks.locale = locale
    mocks.realProposal = true
    mount(false)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: sentence } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    await waitFor(() => expect(flowView()).toBe('mode'))
    pick('onboarding.flow.guided.mode.fixed')
    for (const day of ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']) {
      expect(dayButton(day)).toHaveAttribute('aria-pressed', 'false')
    }
    fireEvent.click(dayButton('monday'))
    fireEvent.click(await answerOpenStepsUntilCreate())
    await reminderScreen()
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ days: ['Monday'] }))
  })

  it.each([
    { locale: 'en', sentence: 'Read every Monday at 18:00', title: 'Read' },
    { locale: 'pt-BR', sentence: 'Meditar dez minutos depois do café, menos aos domingos', title: 'Meditar dez minutos depois do café, menos aos domingos' },
  ])('reads the signed-out sentence through Orbit in $locale without adding a tour step', async ({ locale, sentence, title }) => {
    mocks.locale = locale
    mocks.realProposal = true
    mocks.anonymousAvailable = true
    mocks.anonymous.mockResolvedValue({ emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'], isFlexible: false, flexibleTarget: null, dueTime: '18:00', subHabits: [], checklistItems: [] })
    mount(false)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: sentence } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    await waitFor(() => expect(flowView()).toBe('summary'))
    expect(screen.queryByRole('img', { name: /^(Astra|Orbit)$/ })).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(new RegExp(title, 'i'))
    expect(mocks.anonymous).toHaveBeenCalledWith({ title: sentence, language: locale })
    expect(mocks.suggest).not.toHaveBeenCalled()
    expect(progress()).toEqual({ position: 2, total: 3 })
    expect(screen.queryByText(/meetAstra/)).toBeNull()
  })

  it('ignores a dialog open request after onboarding has completed', async () => {
    await reachDone(true)
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await waitFor(() => expect(screen.queryByTestId('done')).toBeNull())
    mocks.dialogOpenChanges.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'reopen onboarding' }))
    expect(mocks.dialogOpenChanges).toHaveBeenCalledWith(true, expect.anything())
    expect(screen.queryByTestId('done')).toBeNull()
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('keeps Reload reachable inside the done dialog when finishing fails', async () => {
    const reload = vi.fn()
    mocks.finishOnboarding.mockImplementation(async () => {
      useAppToastStore.getState().showError('Account changed', 'Reload', reload)
      throw Object.assign(new Error('Account changed'), { code: 'ACCOUNT_CHANGED', status: 409 })
    })
    await reachDone(false)
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))

    const dialog = screen.getByRole('dialog')
    await waitFor(() => expect(dialog.querySelector('[role="alert"]')).toHaveTextContent('Account changed'))
    const action = screen.getByRole('button', { name: 'Reload' })
    act(() => { fireEvent.click(action) })
    expect(reload).toHaveBeenCalledOnce()
    expect(dialog.querySelector('[role="alert"]')).toBeNull()
    expect(dialog).toBeInTheDocument()
  })

  it('drops the typed habit when another account replaces the tab', async () => {
    vi.stubGlobal('fetch', vi.fn())
    holdAccount('user-1')
    render(<RetainedOnboardingOverlay />)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk every Monday at 18:00' } })
    expect(screen.getByLabelText('onboarding.flow.guided.what.question')).toHaveValue('Walk every Monday at 18:00')

    await replaceAccountWith('user-2')

    expect(screen.getByLabelText('onboarding.flow.guided.what.question')).toHaveValue('')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each(['signed-out', 'at-limit', 'failed', 'empty', 'suggested'])('keeps onboarding emoji explicit on the %s path', async (path) => {
    if (path === 'at-limit') mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
    mocks.suggest.mockResolvedValue({ emoji: path === 'suggested' ? '🌱' : null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    if (path === 'failed') mocks.suggest.mockRejectedValue(new Error('Unavailable'))
    mount(path !== 'signed-out')
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Get ready for the run' } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    const create = await answerOpenStepsUntilCreate()
    expect(emojiWell().textContent).toBe(path === 'suggested' ? '🌱' : 'habits.form.emoji')
    if (path === 'suggested') expect(emojiWell()).toHaveAccessibleDescription('habits.form.proposedByAstra')
    expect(emojiWell().hasAttribute('data-proposed')).toBe(path === 'suggested')
    expect(mocks.createHabit).not.toHaveBeenCalled()
    fireEvent.click(create)
    await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ emoji: path === 'suggested' ? '🌱' : null })))
  })

  it('never shows or saves a repeat interval a signed-out draft cannot carry', async () => {
    mount(false)
    typePhrase('Clean every 3 weeks on Monday')
    await answerOpenStepsUntilCreate()
    fireEvent.click(sentenceWords()[1]!)
    pick('onboarding.flow.guided.mode.fixed')
    expect(dayButton('monday')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'onboarding.flow.when.intervalMore' })).toBeNull()
    fireEvent.click(await answerOpenStepsUntilCreate())
    await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 1, days: ['Monday'] })))
  })

  it('keeps the repeat interval for a signed-in run, which saves it', async () => {
    mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
    mount(true)
    typePhrase('Clean every 3 weeks on Monday')
    await answerOpenStepsUntilCreate()
    fireEvent.click(sentenceWords()[1]!)
    pick('onboarding.flow.guided.mode.fixed')
    expect(screen.getByRole('button', { name: 'onboarding.flow.when.intervalMore' })).toBeInTheDocument()
    fireEvent.click(await answerOpenStepsUntilCreate())
    await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 3 })))
  })

  it('never offers a reminder to a habit with no day of its own', async () => {
    mount(false)
    typePhrase('Meditate at 07:00')
    fireEvent.click(await answerOpenStepsUntilCreate())
    expect(await reminderScreen()).toHaveTextContent('onboarding.flow.remind.noDayTitle')
    expect(screen.queryByRole('button', { name: 'onboarding.flow.guided.remind.allow' })).toBeNull()
    expect(screen.getByRole('button', { name: 'onboarding.flow.remind.setDays' })).toBeInTheDocument()
  })

  it('tells the done screen a weekday habit that skips today is not in the day', async () => {
    vi.setSystemTime(new Date(2026, 8, 16))
    mount(false)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk every Monday and Thursday at 18:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.create' }))
    await reminderScreen()
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.deny' }))
    await waitFor(() => expect(screen.getByTestId('done')).toHaveAttribute('data-due-today', 'false'))
    expect(screen.getByTestId('done')).toHaveAttribute('data-general', 'false')
  })

  it.each([
    ['UTC', '2026-09-14T02:00:00.000Z', 'America/Sao_Paulo', false],
    ['America/Sao_Paulo', '2026-09-14T00:30:00.000Z', 'UTC', true],
  ])('uses the %s device at %s with the %s profile weekday', async (deviceTimeZone, instant, profileTimeZone, dueToday) => {
    process.env.TZ = deviceTimeZone
    vi.setSystemTime(new Date(instant))
    mocks.profile.timeZone = profileTimeZone
    await reachDone(true)
    expect(screen.getByTestId('done')).toHaveAttribute('data-due-today', String(dueToday))
  })

  it('waits for the profile timezone before saving a signed-in habit', async () => {
    process.env.TZ = 'UTC'
    vi.setSystemTime(new Date('2026-09-14T02:00:00.000Z'))
    mocks.profile.timeZone = 'America/Sao_Paulo'
    mocks.profileAvailable = false
    await reachDone(true)
    expect(mocks.refetchProfile).toHaveBeenCalledOnce()
    expect(screen.getByTestId('done')).toHaveAttribute('data-due-today', 'false')
  })

  it('sets a loaded null timezone before creating in the device account day', async () => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.setSystemTime(new Date('2026-09-14T00:30:00.000Z'))
    mocks.profile.timeZone = null
    holdAccount('user-1')
    await reachDone(true)
    expect(mocks.updateTimezone).toHaveBeenCalledWith({ timeZone: 'America/Sao_Paulo' }, 'user-1')
    expect(mocks.updateTimezone.mock.invocationCallOrder[0]).toBeLessThan(mocks.createHabit.mock.invocationCallOrder[0]!)
    expect(screen.getByTestId('done')).toHaveAttribute('data-due-today', 'false')
  })

  it('never tells the done screen a habit with no day is in the day', async () => {
    mount(false)
    typePhrase('Meditate at 07:00')
    fireEvent.click(await answerOpenStepsUntilCreate())
    expect(await reminderScreen()).toHaveTextContent('onboarding.flow.remind.noDayTitle')
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.continue' }))
    await waitFor(() => expect(screen.getByTestId('done')).toBeInTheDocument())
    expect(screen.getByTestId('done')).toHaveAttribute('data-due-today', 'false')
    expect(screen.getByTestId('done')).toHaveAttribute('data-general', 'true')
  })

  it('dismisses the overlay directly with Escape', async () => {
    mount(true)
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByLabelText('onboarding.flow.guided.what.question')).not.toBeInTheDocument()
      expect(dialog).not.toBeInTheDocument()
    })
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('keeps the overlay until Escape completion settles', async () => {
    let finish!: () => void
    mocks.finishOnboarding.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    mount(true)
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
    expect(screen.getByLabelText('onboarding.flow.guided.what.question')).toBeInTheDocument()
    expect(dialog).toBeInTheDocument()
    await act(async () => { finish() })
    await waitFor(() => {
      expect(screen.queryByLabelText('onboarding.flow.guided.what.question')).not.toBeInTheDocument()
      expect(dialog).not.toBeInTheDocument()
    })
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('shows the flushed final step once and clears only its account flag', async () => {
    holdAccount('account-1')
    setOnboardingProPending('account-1', true)
    setOnboardingProPending('account-2', true)
    function PendingHost() {
      return useOnboardingProPending() ? <RetainedOnboardingOverlay finalStepOnly /> : null
    }
    render(<PendingHost />)
    await screen.findByTestId('pro-step')
    expect(screen.queryByTestId('done')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'enter-day' }))
    await waitFor(() => expect(screen.queryByTestId('pro-step')).not.toBeInTheDocument())
    expect(localStorage.getItem('orbit_onboarding_pro_pending:account-1')).toBeNull()
    expect(localStorage.getItem('orbit_onboarding_pro_pending:account-2')).toBe('1')
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('rejects final completion when the server detects another held account', async () => {
    mocks.profile.hasProAccess = false
    mocks.finishOnboarding.mockRejectedValueOnce(Object.assign(new Error('Account changed'), { code: 'ACCOUNT_CHANGED', status: 409 }))
    mount(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await screen.findByTestId('done')
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await screen.findByTestId('pro-step')
    await expect(mocks.finalFinish!()).rejects.toThrow('Account changed')
    expect(screen.getByTestId('pro-step')).toBeInTheDocument()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it.each(['trial', 'free'])('Escape preserves the final %s ending from a decision', async (plan) => {
    Object.assign(mocks.profile, createMockProfile({ hasProAccess: plan === 'trial', isTrialActive: plan === 'trial', isLifetimePro: false }))
    mount(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    await screen.findByTestId('done')
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await screen.findByTestId('pro-step')
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
  })

  it.each(['trial', 'free'])('Skip reaches Done then the final %s step before completion', async (plan) => {
    Object.assign(mocks.profile, createMockProfile({ hasProAccess: plan === 'trial', isTrialActive: plan === 'trial', isLifetimePro: false }))
    mount(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await screen.findByTestId('done')
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await screen.findByTestId('pro-step')
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'enter-day' }))
    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
  })

  it('keeps the Done screen until the final step finishes', async () => {
    mocks.profile.hasProAccess = false
    await reachDone(true)
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await screen.findByTestId('pro-step')
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'enter-day' }))
    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByTestId('pro-step')).toBeNull())
  })

  it('counts each rendered decision once and drops the progress bar on the done screen', async () => {
    mount(false)
    expect(progress()).toEqual({ position: 1, total: 3 })
    expect(screen.getByLabelText('onboarding.flow.guided.what.question')).toBeInTheDocument()

    typePhrase('Meditate at 07:00')
    expect(flowView()).toBe('mode')
    expect(progress()).toEqual({ position: 2, total: 4 })

    fireEvent.click(await answerOpenStepsUntilCreate())
    await reminderScreen()
    expect(progress().position).toBe(progress().total)

    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.continue' }))
    await screen.findByTestId('done')
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('explains the empty continue action and keeps the account action in the signed-out stack', () => {
    mount(false)
    const continueButton = screen.getByRole('button', { name: 'onboarding.flow.continue' })
    const accountButton = screen.getByRole('button', { name: 'onboarding.flow.what.haveAccount' })
    expect(accountButton).toHaveAttribute('data-variant', 'ghost')
    expect(continueButton.parentElement).toContainElement(accountButton)
    fireEvent.click(continueButton)
    expect(screen.getByText('onboarding.flow.what.continueReason')).toBeInTheDocument()
    expect(flowView()).toBe('what')

    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk' } })
    expect(screen.queryByText('onboarding.flow.what.continueReason')).not.toBeInTheDocument()
  })

  it('ends device onboarding when choosing sign-in', () => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone: false })
    mount(false)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.what.haveAccount' }))
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
  })

  it('hides the account action for a signed-in account', () => {
    mount(true)
    expect(screen.queryByRole('button', { name: 'onboarding.flow.what.haveAccount' })).not.toBeInTheDocument()
  })

  it('puts icon-only Back before the progress bar and keeps Skip last', async () => {
    mount(false)
    expect(screen.queryByRole('button', { name: 'onboarding.flow.back' })).toBeNull()
    const header = () => screen.getByRole('progressbar').parentElement!
    expect(header().querySelectorAll('button')).toHaveLength(1)
    expect(header().querySelector('button')).toBe(screen.getByRole('button', { name: 'onboarding.flow.skip' }))

    typePhrase('Walk every Monday at 18:00')
    const back = screen.getByRole('button', { name: 'onboarding.flow.back' })
    expect(back.textContent).toBe('')
    expect(back.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect([...header().querySelectorAll('button')]).toEqual([back, screen.getByRole('button', { name: 'onboarding.flow.skip' })])
    expect(back.compareDocumentPosition(screen.getByRole('progressbar')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(await answerOpenStepsUntilCreate())
    await reminderScreen()
    expect(screen.getByRole('button', { name: 'onboarding.flow.back' }).textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' }))
    expect(flowView()).toBe('summary')
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' }))
    expect(flowView()).toBe('what')
    expect(screen.queryByRole('button', { name: 'onboarding.flow.back' })).toBeNull()
    expect(screen.getByLabelText('onboarding.flow.guided.what.question')).toHaveValue('Walk every Monday at 18:00')
  })

  it('uses a ghost button for the reminder deny action', async () => {
    await reachReminder(false)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('onboarding.flow.guided.remind.question')
    expect(screen.getByRole('button', { name: 'onboarding.flow.remind.deny' })).toHaveAttribute('data-variant', 'ghost')
  })

  it('records a Pro account completion before Done without a router callback', async () => {
    holdAccount('native-link-pro-account')
    Object.assign(mocks.profile, createMockProfile({ hasCompletedOnboarding: false, hasProAccess: true, plan: 'pro' }))
    let completeAccount!: () => void
    mocks.recordCompletion.mockImplementationOnce(() => new Promise<void>((resolve) => { completeAccount = resolve }))
    await reachReminder(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.deny' }))
    await waitFor(() => expect(mocks.recordCompletion).toHaveBeenCalledOnce())
    expect(screen.queryByTestId('done')).not.toBeInTheDocument()
    await act(async () => { completeAccount() })
    await screen.findByTestId('done')
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    expect(screen.getByTestId('done')).toBeInTheDocument()
  })

  it('blocks repeated Skip and other actions while recording completion', async () => {
    let completeAccount!: () => void
    mocks.recordCompletion.mockImplementationOnce(() => new Promise<void>((resolve) => { completeAccount = resolve }))
    mount(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await waitFor(() => expect(mocks.recordCompletion).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'onboarding.flow.skip' }).closest('[inert]')).not.toBeNull()
    expect(screen.getByLabelText('onboarding.flow.guided.what.question').closest('[inert]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(mocks.recordCompletion).toHaveBeenCalledOnce()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    await act(async () => { completeAccount() })
    await screen.findByTestId('done')
  })

  it.each(['offline queue', 'profile refresh'] as const)('retains the paid Pro source through %s until a plain exit', async (completion) => {
    holdAccount('paid-pro-source')
    const profile = createMockProfile({ hasCompletedOnboarding: false, hasProAccess: true, plan: 'pro' })
    Object.assign(mocks.profile, profile)
    mocks.isOnline = false
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    mocks.recordCompletion.mockImplementation(() => completeOnboardingOrQueue('paid-pro-source'))
    function OwningComposition({ completed = false }: { completed?: boolean }) {
      const queued = useOnboardingCompletionQueue()
      const required = useRetainedOnboardingGuard({ ...profile, hasCompletedOnboarding: completed }, completion === 'offline queue' && queued)
      const session = useRetainedOnboardingSession(required)
      return session.open ? <RetainedOnboardingOverlay onExit={session.dismiss} /> : <span>destination ready</span>
    }
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const source = render(<QueryClientProvider client={queryClient}><OwningComposition /></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await screen.findByTestId('done')
    source.rerender(<QueryClientProvider client={queryClient}><OwningComposition completed /></QueryClientProvider>)
    expect(screen.getByTestId('done')).toBeInTheDocument()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    expect(mocks.navigate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))
    await screen.findByText('destination ready')
    source.unmount()
    render(<QueryClientProvider client={queryClient}><OwningComposition completed /></QueryClientProvider>)
    expect(screen.queryByTestId('done')).not.toBeInTheDocument()
    expect(screen.getByText('destination ready')).toBeInTheDocument()
  })

  it('keeps the current step and offers recovery when recording completion fails', async () => {
    mocks.recordCompletion.mockRejectedValueOnce(new Error('unavailable'))
    mount(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await screen.findByText('completionFailed')
    expect(screen.queryByTestId('done')).not.toBeInTheDocument()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'errorScreen.reload' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await screen.findByTestId('done')
  })

  it.each(['signed-out Done', 'signed-in unfinished Done', 'signed-in Pro pending'] as const)('keeps the finish of %s across a new context', async (mode) => {
    const isLive = mode !== 'signed-out Done'
    if (isLive) {
      holdAccount('native-link-account')
      Object.assign(mocks.profile, createMockProfile({ hasCompletedOnboarding: false, hasProAccess: false, isTrialActive: false }))
    }
    await reachDone(isLive)
    if (mode === 'signed-in Pro pending') {
      fireEvent.click(screen.getByRole('button', { name: 'finish' }))
      await screen.findByTestId('pro-step')
    }
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    if (isLive) {
      function PendingInNewContext() { return useOnboardingProPending() ? <RetainedOnboardingOverlay finalStepOnly /> : <span>first step would be owed</span> }
      expect(mocks.profile).toHaveProperty('hasCompletedOnboarding', false)
      cleanup()
      render(<PendingInNewContext />)
      expect(screen.queryByText('first step would be owed')).not.toBeInTheDocument()
      expect(screen.getAllByTestId('pro-step')).toHaveLength(1)
    } else {
      const persistedDraft = localStorage.getItem('orbit-onboarding-draft')!
      const persisted = JSON.parse(persistedDraft)
      expect(persisted.state.onboardingLocallyDone).toBe(true)
      cleanup()
      useOnboardingDraftStore.setState({ onboardingLocallyDone: false })
      localStorage.setItem('orbit-onboarding-draft', persistedDraft)
      render(<NavigationContext.Provider value={{ url: '/login?from=onboarding', navigate: mocks.navigate }}><AuthLayout><span>new context sign-in</span></AuthLayout></NavigationContext.Provider>)
      await screen.findByText('new context sign-in')
      expect(mocks.navigate).not.toHaveBeenCalled()
    }
  })

  it('finishes onboarding and closes the overlay from the done button', async () => {
    await reachDone(true)
    fireEvent.click(screen.getByRole('button', { name: 'finish' }))

    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByTestId('done')).toBeNull())
  })

  it('moves on while Astra reads and persists its flexible cadence when the person chose nothing', async () => {
    let resolveSuggestion!: (value: HabitSetupSuggestion) => void
    mocks.suggest.mockReturnValue(new Promise<HabitSetupSuggestion>((resolve) => { resolveSuggestion = resolve }))
    mount(true)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk 3 times a week' } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    expect(screen.getByRole('button', { name: 'onboarding.flow.create' })).toBeTruthy()
    await act(async () => { resolveSuggestion({ emoji: '🚶', frequencyUnit: 'Week', frequencyQuantity: 1, days: [], isFlexible: true, flexibleTarget: 3, dueTime: null, subHabits: [], checklistItems: [] }) })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.create' }))
    await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({
      frequencyUnit: 'Week', frequencyQuantity: 3, intervalWeeks: 1, isFlexible: true,
    })))
  })

  describe('a late Orbit answer', () => {
    const dailyAnswer: HabitSetupSuggestion = { emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }

    function holdAnswer() {
      let release!: (value: HabitSetupSuggestion) => void
      mocks.suggest.mockReturnValueOnce(new Promise<HabitSetupSuggestion>((resolve) => { release = resolve }))
      return () => act(async () => { release(dailyAnswer) })
    }

    it('keeps the day the person picked and does not mark the schedule as proposed', async () => {
      const release = holdAnswer()
      mount(true)
      typePhrase('Read')
      pick('onboarding.flow.guided.mode.fixed')
      fireEvent.click(dayButton('monday'))
      await release()
      expect(document.querySelector('fieldset.k-week')).not.toHaveAttribute('data-proposed')
      fireEvent.click(await answerOpenStepsUntilCreate())
      await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ days: ['Monday'] })))
    })

    it.each([
      { path: 'Back', steps: ['phrase', 'continue'] },
      { path: 'Create', steps: ['create', 'phrase', 'continue'] },
      { path: 'an edit that is typed back', steps: ['phrase', 'Reads', 'Read', 'continue'] },
    ])('keeps the day on Continue with the phrase of a settled read after $path', async ({ steps }) => {
      mocks.realProposal = true
      const release = holdAnswer()
      mount(true)
      typePhrase('Read')
      pick('onboarding.flow.guided.mode.fixed')
      fireEvent.click(dayButton('monday'))
      await release()
      for (const step of steps) {
        if (step === 'create') { fireEvent.click(await answerOpenStepsUntilCreate()); await reminderScreen() }
        else if (step === 'phrase') { while (flowView() !== 'what') fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' })) }
        else if (step.startsWith('Read')) fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: step } })
        else fireEvent.click(screen.getByRole('button', { name: `onboarding.flow.${step}` }))
      }
      fireEvent.click(await answerOpenStepsUntilCreate())
      await waitFor(() => expect(mocks.createHabit.mock.calls.length + mocks.updateHabit.mock.calls.length).toBeGreaterThan(0))
      const saved = mocks.updateHabit.mock.calls.at(-1)?.[1] ?? mocks.createHabit.mock.calls.at(-1)?.[0]
      expect(saved).toEqual(expect.objectContaining({ days: ['Monday'] }))
    })

    it('keeps the interval the person set', async () => {
      const release = holdAnswer()
      mount(true)
      typePhrase('Read every Monday')
      await answerOpenStepsUntilCreate()
      fireEvent.click(sentenceWords()[1]!)
      pick('onboarding.flow.guided.mode.fixed')
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.when.intervalMore' }))
      await release()
      fireEvent.click(await answerOpenStepsUntilCreate())
      await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 2 })))
    })

    it('takes no field from an answer for a sentence the person changed', async () => {
      const release = holdAnswer()
      mocks.suggest.mockReturnValueOnce(new Promise<HabitSetupSuggestion>(() => {}))
      mount(true)
      fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Read' } })
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' }))
      fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Walk' } })
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
      await release()
      await answerOpenStepsUntilCreate()
      expect(emojiWell().textContent).toBe('habits.form.emoji')
      expect(emojiWell()).not.toHaveAttribute('data-proposed')
    })

    it('takes nothing from an answer that arrives after the habit is saved', async () => {
      const release = holdAnswer()
      mount(true)
      fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Read' } })
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
      fireEvent.click(await answerOpenStepsUntilCreate())
      await reminderScreen()
      await release()
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' }))
      expect(emojiWell().textContent).toBe('habits.form.emoji')
      expect(emojiWell()).not.toHaveAttribute('data-proposed')
    })
  })

  it.each([
    [{ emoji: '🧾', frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }, {}],
    [{ emoji: '🧹', frequencyUnit: 'Week' as const, frequencyQuantity: 2, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }, { frequencyUnit: 'Week', frequencyQuantity: 2 }],
  ])('persists the exact Astra cadence', async (suggestion, expected) => {
    mocks.suggest.mockResolvedValue(suggestion)
    mount(true)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: 'Astra cadence' } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'onboarding.flow.create' }))
    await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining(expected)))
    const request = mocks.createHabit.mock.calls[0]?.[0]
    expect(request).not.toHaveProperty('isGeneral')
    expect(request).not.toHaveProperty('isFlexible')
  })

  it.each([
    ['a time', 'Water the plants at 9am', { title: 'Water the plants', frequencyUnit: 'Day', dueTime: '09:00', emoji: '🌿' }],
    ['a repeat', 'Water the plants 3 times a week', { title: 'Water the plants', frequencyUnit: 'Week', frequencyQuantity: 3, isFlexible: true, dueTime: '07:00', emoji: '🌿' }],
    ['a day', 'Water the plants every monday', { title: 'Water the plants', frequencyUnit: 'Day', days: ['Monday'], dueTime: '07:00', emoji: '🌿' }],
    ['an emoji', '💧 Water the plants', { title: '💧 Water the plants', frequencyUnit: 'Day', dueTime: '07:00', emoji: null }],
    ['a bare interval', 'Water the plants every 2 weeks', { title: 'Water the plants', frequencyUnit: 'Week', frequencyQuantity: 2, dueTime: '07:00', emoji: '🌿' }],
    ['no emoji when the sentence holds only a text sign', 'Buy Coca-Cola® zero', { title: 'Buy Coca-Cola® zero', frequencyUnit: 'Day', dueTime: '07:00', emoji: '🌿' }],
  ] as const)('keeps %s the person typed in the sentence when the Orbit suggestion proposes another value', async (_field, sentence, expected) => {
    mocks.suggest.mockResolvedValue({ emoji: '🌿', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    mount(true)
    fireEvent.change(screen.getByLabelText('onboarding.flow.guided.what.question'), { target: { value: sentence } })
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'onboarding.flow.create' }))
    await waitFor(() => expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining(expected)))
  })

  it.each([
    ['general', 'Journal'],
    ['flexible', 'Walk 3 times a week at 18:00'],
  ])('sends explicit fixed mode when correcting a %s habit after Back', async (_mode, sentence) => {
    mount(false)
    typePhrase(sentence)
    fireEvent.click(await answerOpenStepsUntilCreate())
    await reminderScreen()

    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' }))
    fireEvent.click(sentenceWords()[1]!)
    pick('onboarding.flow.guided.mode.fixed')
    fireEvent.click(dayButton('monday'))
    fireEvent.click(await answerOpenStepsUntilCreate())

    await waitFor(() => expect(mocks.updateHabit).toHaveBeenCalledWith(
      'habit-1',
      expect.objectContaining({ isGeneral: false, isFlexible: false }),
    ))
  })

  it.each([true, false])('closes with the saved habit, not as a skip, after a habit exists when isLive=%s', async (isLive) => {
    await reachReminder(isLive)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.skip' }))
    await screen.findByTestId('done')
    expect(mocks.createHabit).toHaveBeenCalledOnce()
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
  })

  it('offers reminder permission in anonymous onboarding through the real push state hook', async () => {
    mocks.useRealPush = true
    setAccountId(null)
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn() })
    vi.stubGlobal('PushManager', class PushManager {})
    const registration = { pushManager: { getSubscription: vi.fn(async () => null) } }
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
      register: vi.fn(async () => registration), ready: Promise.resolve(registration),
    } })
    await reachReminder(false)
    const allow = await screen.findByRole('button', { name: 'onboarding.flow.guided.remind.allow' })
    fireEvent.click(allow)
    await waitFor(() => expect(mocks.requestPermissionOnly).toHaveBeenCalledOnce())
    expect(mocks.subscribe).not.toHaveBeenCalled()
  })

  it('asks for browser permission on the signed-out path', async () => {
    await reachReminder(false)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.guided.remind.allow' }))
    await waitFor(() => expect(mocks.requestPermissionOnly).toHaveBeenCalledOnce())
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ reminderEnabled: false }))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: true }))
  })

  it('shows a denied permission outcome instead of reporting success', async () => {
    mocks.subscribe.mockResolvedValue({ supported: true, subscribed: false, permission: 'denied', status: 'denied' })
    await reachReminder(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.guided.remind.allow' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('onboarding.flow.remind.deniedTitle'))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
    expect(screen.queryByTestId('done')).toBeNull()
  })

  it('does not offer Allow when permission was already refused', async () => {
    mocks.push.permission = 'denied'
    await reachReminder(true)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('refused')
    expect(screen.queryByRole('button', { name: 'onboarding.flow.guided.remind.allow' })).toBeNull()
  })

  it('does not offer Allow on an unsupported device', async () => {
    mocks.push.supported = false
    await reachReminder(true)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('unsupported')
    expect(screen.queryByRole('button', { name: 'onboarding.flow.guided.remind.allow' })).toBeNull()
  })

  it('keeps registration failure separate from denial', async () => {
    mocks.subscribe.mockRejectedValue(new Error('registration failed'))
    await reachReminder(true)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.guided.remind.allow' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('onboarding.flow.remind.failedTitle'))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
  })

  it.each([true, false])('persists Not now as reminders off when isLive=%s', async (isLive) => {
    await reachReminder(isLive)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.deny' }))
    await waitFor(() => expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false })))
  })

  it('surfaces deferred registration failure after sign-in and retries it', async () => {
    useOnboardingDraftStore.setState({
      habits: [{ title: 'Walk', dueTime: '18:00' }],
      pushPermissionGranted: true,
      pushRegistrationFailed: true,
    })
    mount(true)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('failed')
    expect(screen.queryByRole('button', { name: 'onboarding.flow.back' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.retry' }))

    await waitFor(() => expect(mocks.subscribe).toHaveBeenCalledOnce())
    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
  })

  it.each(['onboarding.flow.retry', 'onboarding.flow.remind.continue'])('dismisses the retained paid Pro recovery session after %s succeeds', async (choice) => {
    let completeRecovery!: () => void
    mocks.finishOnboarding.mockImplementationOnce(() => new Promise<void>((resolve) => { completeRecovery = resolve }))
    holdAccount('paid-pro-recovery')
    const profile = createMockProfile({ hasCompletedOnboarding: true, hasProAccess: true, plan: 'pro', isTrialActive: false })
    Object.assign(mocks.profile, profile)
    useOnboardingDraftStore.setState({
      habits: [{ title: 'Walk', dueTime: '18:00' }],
      pushPermissionGranted: true,
      pushRegistrationFailed: true,
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const source = render(<QueryClientProvider client={queryClient}><RetainedRecoverySource profile={profile} /></QueryClientProvider>)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('failed')
    fireEvent.click(screen.getByRole('button', { name: choice }))
    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(useOnboardingDraftStore.getState().pushRegistrationFailed).toBe(true)
    await act(async () => { completeRecovery() })
    await screen.findByText('destination ready')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
    expect(mocks.subscribe).toHaveBeenCalledTimes(choice === 'onboarding.flow.retry' ? 1 : 0)
    expect(useOnboardingDraftStore.getState().pushRegistrationFailed).toBe(false)
    expect(useOnboardingDraftStore.getState().habits).toEqual([])
    source.unmount()
    render(<QueryClientProvider client={queryClient}><RetainedRecoverySource profile={profile} /></QueryClientProvider>)
    expect(screen.getByText('destination ready')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each(['registration', 'completion'])('keeps the retained paid Pro recovery open after %s fails', async (failure) => {
    holdAccount('paid-pro-recovery-failure')
    const profile = createMockProfile({ hasCompletedOnboarding: true, hasProAccess: true, plan: 'pro', isTrialActive: false })
    Object.assign(mocks.profile, profile)
    useOnboardingDraftStore.setState({
      habits: [{ title: 'Walk', dueTime: '18:00' }],
      pushPermissionGranted: true,
      pushRegistrationFailed: true,
    })
    if (failure === 'registration') mocks.subscribe.mockRejectedValueOnce(new Error('registration failed'))
    else mocks.finishOnboarding.mockRejectedValueOnce(new Error('completion failed'))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={queryClient}><RetainedRecoverySource profile={profile} /></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.retry' }))
    await waitFor(() => expect(mocks.subscribe).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.getByRole('button', { name: 'onboarding.flow.retry' })).toBeEnabled())
    expect(mocks.finishOnboarding).toHaveBeenCalledTimes(failure === 'completion' ? 1 : 0)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('failed')
    expect(screen.queryByText('destination ready')).not.toBeInTheDocument()
    expect(useOnboardingDraftStore.getState().pushRegistrationFailed).toBe(true)
    expect(useOnboardingDraftStore.getState().habits).toHaveLength(1)
  })

  it('locks both reminder choices until Allow completes', async () => {
    let resolveSubscription!: (value: { supported: true; subscribed: true; permission: 'granted'; status: 'registered' }) => void
    mocks.subscribe.mockReturnValue(new Promise((resolve) => { resolveSubscription = resolve }))
    await reachReminder(true)

    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.guided.remind.allow' }))
    const notNow = screen.getByRole('button', { name: 'onboarding.flow.remind.deny' })
    expect(notNow).toBeDisabled()
    fireEvent.click(notNow)
    expect(mocks.updateHabit).not.toHaveBeenCalled()

    resolveSubscription({ supported: true, subscribed: true, permission: 'granted', status: 'registered' })
    await waitFor(() => expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: true })))
    expect(mocks.updateHabit).toHaveBeenCalledOnce()
    expect(await screen.findByTestId('done')).toBeInTheDocument()
  })

  it('keeps header Back inside the pending reminder decision', async () => {
    let resolveSubscription!: (value: { supported: true; subscribed: true; permission: 'granted'; status: 'registered' }) => void
    mocks.subscribe.mockReturnValue(new Promise((resolve) => { resolveSubscription = resolve }))
    await reachReminder(true)

    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.guided.remind.allow' }))
    fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.back' }))

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByTestId('schedule')).toBeNull()

    resolveSubscription({ supported: true, subscribed: true, permission: 'granted', status: 'registered' })
    expect(await screen.findByTestId('done')).toBeInTheDocument()
  })

  it('clears deferred push recovery before Escape finishes onboarding', async () => {
    useOnboardingDraftStore.setState({
      habits: [{ title: 'Walk', dueTime: '18:00' }],
      pushPermissionGranted: true,
      pushRegistrationFailed: true,
    })
    mount(true)

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => expect(mocks.finishOnboarding).toHaveBeenCalledOnce())
    expect(useOnboardingDraftStore.getState().pushRegistrationFailed).toBe(false)
    expect(useOnboardingDraftStore.getState().habits).toEqual([])
  })
})

function BufferedOnboarding() {
  const actions = useBufferOnboardingActions()
  return <OnboardingActionsProvider actions={actions} isLive={false}><OnboardingFlow /></OnboardingActionsProvider>
}

function LoginContext() {
  const flow = useLoginFlow()
  return <div>Entrar {flow.referralCode} {flow.step} {flow.errorKey}</div>
}

function LoginEntry({ initialUrl }: Readonly<{ initialUrl: string }>) {
  const [url, setUrl] = React.useState(initialUrl)
  React.useLayoutEffect(() => {
    const previousUrl = window.location.href
    const replaceState = window.history.replaceState.bind(window.history)
    replaceState(null, '', initialUrl)
    const replacement = vi.spyOn(window.history, 'replaceState').mockImplementation((...arguments_) => {
      replaceState(...arguments_)
      if (arguments_[2]) React.startTransition(() => setUrl(window.location.pathname + window.location.search + window.location.hash))
    })
    return () => { replacement.mockRestore(); replaceState(null, '', previousUrl) }
  }, [initialUrl])
  const navigation = React.useMemo(() => ({ url, navigate: setUrl }), [url])
  const pathname = new URL(url, 'https://orbit.test').pathname
  return <NavigationContext.Provider value={navigation}><output aria-label="Current URL">{url}</output>{pathname === '/onboarding'
    ? <OnboardingLayout><BufferedOnboarding /></OnboardingLayout>
    : <AuthLayout><LoginContext /></AuthLayout>}</NavigationContext.Provider>
}

describe('login context through the owning onboarding layouts', () => {
  beforeEach(async () => {
    installWebLocks()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    await resetAuthStore()
    localStorage.clear()
    document.cookie = 'referral_code=;max-age=0;path=/'
    useOnboardingDraftStore.setState({ ...useOnboardingDraftStore.getInitialState(), introSeen: true })
    await useOnboardingDraftStore.persist.rehydrate()
    mocks.navigate.mockReset()
    mocks.profileAvailable = false
    mocks.push.supported = false
    useUIStore.setState({ openOverlayIds: [] })
  })
  afterEach(() => { vi.unstubAllGlobals(); mocks.navigate.mockReset() })

  it.each(['shortcut', 'completion'] as const)('preserves referral and return URL through the %s exit', async (exit) => {
    render(<LoginEntry initialUrl="/login?ref=friend-42&returnUrl=%2Fcalendar" />)
    await waitFor(() => expect(screen.getByLabelText('Current URL')).toHaveTextContent('/onboarding?ref=friend-42&returnUrl=%2Fcalendar'))
    expect(screen.queryByText(/Entrar/)).not.toBeInTheDocument()
    if (exit === 'shortcut') {
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.what.haveAccount' }))
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.continue' }))
      typePhrase('Walk every Monday at 18:00')
      fireEvent.click(await answerOpenStepsUntilCreate())
      await reminderScreen()
      fireEvent.click(screen.getByRole('button', { name: 'onboarding.flow.remind.continue' }))
      fireEvent.click(await screen.findByRole('button', { name: 'finish' }))
    }
    await screen.findByText(/Entrar friend-42/)
    const destination = new URL(screen.getByLabelText('Current URL').textContent!, 'https://orbit.test')
    expect(destination.pathname).toBe('/login')
    expect(destination.searchParams.get('ref')).toBe('friend-42')
    expect(destination.searchParams.get('returnUrl')).toBe('/calendar')
    expect(destination.searchParams.get('from')).toBe(exit === 'completion' ? 'onboarding' : null)
    expect(document.cookie).toContain('referral_code=friend-42')
    expect(useOnboardingDraftStore.getState().habits).toHaveLength(exit === 'completion' ? 1 : 0)
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
  })

  it.each([
    ['email=person%40example.com&code=123456&ref=friend-42&returnUrl=%2Fcalendar', 'code'],
    ['googleError=1&returnUrl=%2Fcalendar', 'auth.errors.googleError'],
  ])('opens an in-progress sign-in directly: %s', async (query, state) => {
    render(<LoginEntry initialUrl={`/login?${query}`} />)
    expect(await screen.findByText(new RegExp(`Entrar.*${state}`))).toBeInTheDocument()
    const clean = new URLSearchParams(query)
    clean.delete('email')
    clean.delete('code')
    expect(screen.getByLabelText('Current URL').textContent).toBe(`/login?${clean.toString()}`)
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})
