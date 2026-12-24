import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { plainTitle } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { OverlayHost } from '@/components/ui/overlay-host'
import { accountTimezoneDependency } from '@/lib/offline-mutations'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useUIStore } from '@/stores/ui-store'

const mocks = vi.hoisted(() => ({
  isLive: true, profileAvailable: true, timeZone: null as string | null, aiUsed: 5,
  createHabit: vi.fn(), updateHabit: vi.fn(), finishOnboarding: vi.fn(), suggest: vi.fn(), refetchProfile: vi.fn(), queueTimezone: vi.fn(),
  requestPermissionOutcome: vi.fn(), completed: vi.fn(), event: vi.fn(),
  push: { isSupported: true, permissionStatus: 'undetermined', permissionCanAskAgain: true },
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }),
}))
vi.mock('expo-router', () => ({ useIsFocused: () => true, useRouter: () => ({ navigate: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: mocks.profileAvailable ? { timeZone: mocks.timeZone, aiMessagesLimit: 5, aiMessagesUsed: mocks.aiUsed, hasProAccess: true, isTrialActive: false, isLifetimePro: true, trialEndsAt: null, planExpiresAt: '2999-01-01T00:00:00Z' } : undefined,
    refetch: mocks.refetchProfile,
  }),
}))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: mocks.queueTimezone }))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: (isLive: boolean) => ({ available: isLive && mocks.aiUsed < 5, mutateAsync: mocks.suggest, verification: null, cancel: vi.fn() }) }))
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({ isLoading: false, ...mocks.push, registrationStatus: 'idle', requestPermissionOutcome: mocks.requestPermissionOutcome }),
}))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/posthog')>()), captureGuidedFlowCompleted: mocks.completed, captureGuidedFlowEvent: mocks.event }))
vi.mock('@/components/onboarding/onboarding-actions-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/onboarding/onboarding-actions-context')>()),
  useOnboardingActions: () => ({ createHabit: mocks.createHabit, updateHabit: mocks.updateHabit, deferPushRegistration: vi.fn(), recordCompletion: () => Promise.resolve(), finishOnboarding: mocks.finishOnboarding }),
  useOnboardingIsLive: () => mocks.isLive,
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid', getRandomBytes: (n: number) => new Uint8Array(n), digestStringAsync: () => Promise.resolve(''), CryptoDigestAlgorithm: { SHA256: 'SHA-256' } }))
vi.mock('@/components/onboarding/onboarding-pro-step', () => ({ OnboardingProStep: () => React.createElement('ProStep') }))

interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode; unmount(): void }
const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<void>): Promise<void> } = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const flow = en.onboarding.flow
const trees: TestTree[] = []
const hosts = (tree: TestTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
const texts = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'Text').map(textOf)
const titles = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'View' && node.props.accessibilityRole === 'header' && typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string)
const buttonOf = (tree: TestTree, label: string) => hosts(tree).find((node) => (node.props.accessibilityRole === 'button' || node.props.accessibilityRole === 'radio') && (node.props.accessibilityLabel === label || textOf(node) === label))
const hasButton = (tree: TestTree, label: string) => buttonOf(tree, label) !== undefined

async function mount(): Promise<TestTree> {
  let tree!: TestTree
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await TestRenderer.act(async () => { tree = TestRenderer.create(<QueryClientProvider client={client}><OverlayHost><OnboardingFlow /></OverlayHost></QueryClientProvider>); await Promise.resolve() })
  trees.push(tree)
  return tree
}

async function press(tree: TestTree, label: string) {
  const button = buttonOf(tree, label)
  if (!button) throw new Error(`no button ${label}`)
  await TestRenderer.act(async () => { (button.props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
}

async function typePhrase(tree: TestTree, phrase: string) {
  const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === plainTitle(flow.guided.what.question))!
  await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)(phrase) })
  await press(tree, flow.continue)
}

async function reachReminder(isLive: boolean, phrase = 'Walk every Monday at 18:00') {
  mocks.isLive = isLive
  useOnboardingDraftStore.setState({ introSeen: true })
  const tree = await mount()
  await typePhrase(tree, phrase)
  await press(tree, flow.create)
  return tree
}

async function reachDone(isLive: boolean) {
  const tree = await reachReminder(isLive)
  await press(tree, flow.remind.deny)
  return tree
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.isLive = true
  mocks.profileAvailable = true
  mocks.timeZone = 'UTC'
  mocks.aiUsed = 5
  mocks.push.isSupported = true
  mocks.push.permissionStatus = 'undetermined'
  mocks.push.permissionCanAskAgain = true
  mocks.refetchProfile.mockImplementation(() => Promise.resolve({ data: { timeZone: mocks.timeZone } }))
  mocks.queueTimezone.mockResolvedValue(undefined)
  mocks.createHabit.mockResolvedValue({ id: 'habit-1', title: 'Walk' })
  mocks.updateHabit.mockResolvedValue(undefined)
  mocks.finishOnboarding.mockResolvedValue(undefined)
  mocks.requestPermissionOutcome.mockResolvedValue('granted')
  useOnboardingDraftStore.getState().reset()
  useUIStore.setState({ openOverlayIds: [], astraConversationOpen: false })
})
afterEach(async () => {
  await TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() })
  vi.useRealTimers()
  delete process.env.TZ
})

describe('the day of the first habit follows the time zone of the account', () => {
  it.each([
    ['UTC', '2026-09-14T02:00:00.000Z', 'America/Sao_Paulo', false],
    ['America/Sao_Paulo', '2026-09-14T00:30:00.000Z', 'UTC', true],
  ])('uses the %s device at %s with the %s profile weekday', async (device, instant, profile, dueToday) => {
    process.env.TZ = device
    vi.setSystemTime(new Date(instant))
    mocks.timeZone = profile
    const tree = await reachDone(true)
    expect(titles(tree)).toContain(plainTitle(dueToday ? flow.done.title : flow.done.notTodayTitle))
  })

  it('waits for the profile time zone before it saves a signed-in habit', async () => {
    process.env.TZ = 'UTC'
    vi.setSystemTime(new Date('2026-09-14T02:00:00.000Z'))
    mocks.timeZone = 'America/Sao_Paulo'
    mocks.profileAvailable = false
    const tree = await reachDone(true)
    expect(mocks.refetchProfile).toHaveBeenCalledOnce()
    expect(titles(tree)).toContain(plainTitle(flow.done.notTodayTitle))
  })

  it('sets a loaded null time zone before it creates the habit in the device day', async () => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.setSystemTime(new Date('2026-09-14T00:30:00.000Z'))
    mocks.timeZone = null
    const tree = await reachDone(true)
    expect(mocks.queueTimezone).toHaveBeenCalledWith(expect.objectContaining({ type: 'setTimeZone', endpoint: API.profile.timezone, payload: { timeZone: 'America/Sao_Paulo' } }))
    expect(mocks.queueTimezone.mock.invocationCallOrder[0]).toBeLessThan(mocks.createHabit.mock.invocationCallOrder[0]!)
    expect(titles(tree)).toContain(plainTitle(flow.done.notTodayTitle))
  })

  it('queues a null time zone before an offline habit save', async () => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.setSystemTime(new Date('2026-09-14T00:30:00.000Z'))
    mocks.timeZone = null
    mocks.queueTimezone.mockResolvedValue({ queued: true, queuedMutationId: 'timezone-1' })
    await reachDone(true)
    expect(mocks.queueTimezone).toHaveBeenCalledOnce()
    expect(mocks.createHabit).toHaveBeenCalledOnce()
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ title: expect.any(String) }), accountTimezoneDependency('timezone-1'))
  })
})

describe('the habit that the first question saves', () => {
  it('never saves a repeat interval that a signed-out draft cannot carry', async () => {
    mocks.isLive = false
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, 'Clean every 3 weeks on Monday at 18:00')
    await press(tree, flow.create)
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 1, days: ['Monday'] }))
  })

  it('keeps the repeat interval for a signed-in run, which saves it', async () => {
    const tree = await reachReminder(true, 'Clean every 3 weeks on Monday at 18:00')
    expect(tree).toBeDefined()
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 3 }))
  })

  it('never offers a reminder to a habit with no day of its own, and ends it as a habit with no set days', async () => {
    mocks.isLive = true
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, 'Meditate at 07:00')
    await press(tree, en.onboarding.flow.guided.mode.fixed)
    await press(tree, flow.continue)
    await press(tree, flow.continue)
    await press(tree, flow.create)
    expect(titles(tree)).toContain(plainTitle(flow.remind.noDayTitle))
    expect(hasButton(tree, flow.guided.remind.allow)).toBe(false)
    expect(hasButton(tree, flow.remind.setDays)).toBe(true)
    await press(tree, flow.remind.continue)
    expect(titles(tree)).toContain(plainTitle(flow.done.generalTitle))
  })

  it('tells the done screen that a weekday habit that skips today is not in the day', async () => {
    vi.setSystemTime(new Date(2026, 8, 16))
    mocks.isLive = false
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, 'Walk every Monday and Thursday at 18:00')
    await press(tree, flow.create)
    await press(tree, flow.remind.deny)
    expect(titles(tree)).toContain(plainTitle(flow.done.signedOutTitle))
    expect(titles(tree)).not.toContain(plainTitle(flow.done.title))
  })

  it.each([true, false])('takes nothing from a late answer of Orbit after the habit is saved, isLive=%s', async (isLive) => {
    mocks.aiUsed = 0
    let release!: (value: unknown) => void
    mocks.suggest.mockReturnValue(new Promise((resolve) => { release = resolve }))
    mocks.isLive = isLive
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, 'Read every Monday at 18:00')
    await press(tree, flow.create)
    await TestRenderer.act(async () => { release({ emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], dueTime: null, isFlexible: false, flexibleTarget: null, subHabits: [], checklistItems: [] }); await Promise.resolve() })
    await press(tree, flow.remind.deny)
    const saved = [...mocks.createHabit.mock.calls, ...mocks.updateHabit.mock.calls].map((call) => JSON.stringify(call))
    expect(saved.join('')).not.toContain('📖')
  })
})

describe('the reminder question and the push that waits for the account', () => {
  it('asks for the native permission on the signed-out path and keeps the habit saved with reminders on', async () => {
    const tree = await reachReminder(false)
    await press(tree, flow.guided.remind.allow)
    expect(mocks.requestPermissionOutcome).toHaveBeenCalledWith(false)
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ reminderEnabled: false }))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: true }))
  })

  it.each([
    { outcome: 'denied', title: flow.remind.deniedTitle },
    { outcome: 'failed', title: flow.remind.failedTitle },
  ])('keeps a $outcome answer distinct from a grant, with the habit saved and reminders off', async ({ outcome, title }) => {
    mocks.requestPermissionOutcome.mockResolvedValue(outcome)
    const tree = await reachReminder(true)
    await press(tree, flow.guided.remind.allow)
    expect(titles(tree)).toContain(plainTitle(title))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
    expect(titles(tree)).not.toContain(plainTitle(flow.done.title))
  })

  it('does not offer Allow when the device already refused the permission', async () => {
    mocks.push.permissionStatus = 'denied'
    mocks.push.permissionCanAskAgain = false
    const tree = await reachReminder(true)
    expect(titles(tree)).toContain(plainTitle(flow.remind.refusedTitle))
    expect(hasButton(tree, flow.guided.remind.allow)).toBe(false)
  })

  it('does not offer Allow on a device that cannot receive reminders', async () => {
    mocks.push.isSupported = false
    const tree = await reachReminder(true)
    expect(titles(tree)).toContain(plainTitle(flow.remind.unsupportedTitle))
    expect(hasButton(tree, flow.guided.remind.allow)).toBe(false)
  })

  it.each([true, false])('persists Not now as reminders off when isLive=%s', async (isLive) => {
    const tree = await reachReminder(isLive)
    await press(tree, flow.remind.deny)
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
  })

  it('locks both reminder choices until Allow completes, and keeps Back inside the decision', async () => {
    vi.setSystemTime(new Date(2026, 8, 14, 12))
    let resolvePermission!: (value: 'granted') => void
    mocks.requestPermissionOutcome.mockReturnValue(new Promise((resolve) => { resolvePermission = resolve }))
    const tree = await reachReminder(true)
    await press(tree, flow.guided.remind.allow)
    const state = (label: string) => buttonOf(tree, label)?.props.accessibilityState as { busy?: boolean; disabled?: boolean } | undefined
    expect(state(flow.guided.remind.allow)?.busy).toBe(true)
    expect(state(flow.remind.deny)?.disabled).toBe(true)
    await TestRenderer.act(() => { (buttonOf(tree, flow.remind.deny)?.props.onPress as (() => void) | undefined)?.() })
    expect(mocks.updateHabit).not.toHaveBeenCalled()
    const back = buttonOf(tree, flow.back)
    if (back) await TestRenderer.act(() => { (back.props.onPress as () => void)() })
    expect(state(flow.guided.remind.allow)?.busy).toBe(true)
    await TestRenderer.act(async () => { resolvePermission('granted'); await Promise.resolve(); await Promise.resolve() })
    expect(mocks.updateHabit).toHaveBeenCalledOnce()
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: true }))
    expect(titles(tree)).toContain(plainTitle(flow.done.title))
  })

  it('surfaces a deferred registration failure after sign-in, with no Back, and retries it', async () => {
    useOnboardingDraftStore.setState({ habits: [{ title: 'Walk', dueTime: '18:00' }], pushPermissionGranted: true, pushRegistrationFailed: true })
    const tree = await mount()
    expect(titles(tree)).toContain(plainTitle(flow.remind.failedTitle))
    expect(hasButton(tree, flow.back)).toBe(false)
    await press(tree, flow.retry)
    expect(mocks.requestPermissionOutcome).toHaveBeenCalledWith(true)
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('clears the deferred push recovery before hardware Back finishes onboarding', async () => {
    useOnboardingDraftStore.setState({ habits: [{ title: 'Walk', dueTime: '18:00' }], pushPermissionGranted: true, pushRegistrationFailed: true })
    const tree = await mount()
    await TestRenderer.act(() => { (hosts(tree).find((node) => node.type === 'Modal')!.props.onRequestClose as () => void)() })
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
    expect(useOnboardingDraftStore.getState().pushRegistrationFailed).toBe(false)
    expect(useOnboardingDraftStore.getState().habits).toEqual([])
  })
})

describe('the window of the introduction over the page', () => {
  it('registers one open window while a signed-in introduction is open, so the Orbit of the page stops', async () => {
    mocks.isLive = true
    useOnboardingDraftStore.setState({ introSeen: true })
    await mount()
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
  })
})
