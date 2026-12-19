import { createMockProfile } from '@orbit/shared/__tests__/factories'
import React, { Profiler } from 'react'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { I18nManager, StyleSheet } from 'react-native'
import { motionDurations } from '@orbit/shared/theme'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { withTimingCalls } from '@/test-mocks/react-native-reanimated'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import type { HabitSetupSuggestion } from '@orbit/shared/types/habit'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { accountTimezoneDependency } from '@/lib/offline-mutations'
import { OverlayHost } from '@/components/ui/overlay-host'
import { useUIStore } from '@/stores/ui-store'
import { PortalHost } from '@rn-primitives/portal'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type TestNode = ReturnType<typeof TestRenderer.create>['root']

function byType(root: TestNode, type: string): TestNode[] {
  return root.findAll((node) => node.type === type)
}

function oneByType(root: TestNode, type: string): TestNode {
  const nodes = byType(root, type)
  expect(nodes).toHaveLength(1)
  return nodes[0]!
}

function prop<T>(node: TestNode, key: string): T {
  return Reflect.get(node.props, key) as T
}

const mocks = vi.hoisted(() => {
  const profile = { aiMessagesLimit: 5, aiMessagesUsed: 0, timeZone: 'UTC' as string | null, hasProAccess: true, isTrialActive: false, isLifetimePro: false, trialEndsAt: null as string | null }
  return {
    createHabit: vi.fn(),
    updateHabit: vi.fn(),
    finishOnboarding: vi.fn(),
    suggest: vi.fn(),
    anonymous: vi.fn(),
    anonymousAvailable: false,
    locale: 'en',
    realProposal: false,
    requestPermission: vi.fn(),
    requestPermissionOutcome: vi.fn(),
    navigate: vi.fn(),
    refetchProfile: vi.fn(),
  queueTimezone: vi.fn(),
    profileAvailable: true,
    isLive: true,
    profile,
    push: {
      isLoading: false,
      isSupported: true,
      permissionStatus: 'undetermined',
      permissionCanAskAgain: true,
      registrationStatus: 'idle',
    },
  }
})

vi.unmock('@/components/ui/icons')
vi.mock('react-native-svg', async () => {
  const svg = await import('@/test-mocks/react-native-svg')
  return { ...svg, Svg: svg.default }
})

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => undefined },
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: mocks.locale } }),
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ navigate: mocks.navigate, replace: vi.fn() }) }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: mocks.profileAvailable ? mocks.profile : undefined, refetch: mocks.refetchProfile }) }))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: mocks.queueTimezone }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: mocks.suggest, isPending: false }) }))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: (isLive: boolean) => ({ available: isLive || mocks.anonymousAvailable, mutateAsync: isLive ? mocks.suggest : mocks.anonymous, verification: null, cancel: vi.fn() }) }))
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({
    ...mocks.push,
    requestPermission: mocks.requestPermission,
    requestPermissionOutcome: mocks.requestPermissionOutcome,
  }),
}))
vi.mock('@/components/onboarding/onboarding-actions-context', () => ({
  useOnboardingActions: () => ({
    createHabit: mocks.createHabit,
    updateHabit: mocks.updateHabit,
    deferPushRegistration: vi.fn(),
    recordCompletion: () => Promise.resolve(),
    finishOnboarding: mocks.finishOnboarding,
  }),
  useOnboardingIsLive: () => mocks.isLive,
}))
vi.mock('@/components/shell/flow-shell', () => ({
  FlowShell: ({ header, action, notice, children }: { header: React.ReactNode; action: React.ReactNode; notice?: React.ReactNode; children: React.ReactNode }) => React.createElement('FlowShell', null, header, notice, children, action),
}))
vi.mock('@/components/shell/shell-412', async () => {
  const { ShellScrollerClearanceContext, SHELL_SCROLLER_CLEARANCE } = await import('@/components/shell/shell-scroller-clearance')
  return { Shell412: ({ tabBar, children }: { tabBar?: React.ReactNode; children: React.ReactNode }) => React.createElement('Shell412', null, React.createElement(ShellScrollerClearanceContext.Provider, { value: SHELL_SCROLLER_CLEARANCE }, children), tabBar) }
})
vi.mock('@/components/navigation/bottom-tab-bar', () => ({ BottomTabBar: ({ items, activeId, onSelect }: { items: { id: string; label: string }[]; activeId: string; onSelect: (id: string) => void }) => React.createElement('TabBar', { items, activeId, onSelect }) }))
vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, label, onClick, disabled, loading, variant = 'primary', size = 'md', hint }: { children: React.ReactNode; label?: string; onClick: () => void; disabled?: boolean; loading?: boolean; variant?: string; size?: string; hint?: string }) => React.createElement('PillButton', { label, onClick, disabled: disabled || loading, variant, size, hint }, children),
}))
vi.mock('@/components/ui/app-toast', () => ({ Toast: ({ message }: { message: string }) => React.createElement('Toast', { message }) }))
vi.mock('@/components/onboarding/onboarding-welcome', () => ({
  OnboardingWelcome: ({ sentence, onChange }: { sentence: string; onChange: (value: string) => void }) => React.createElement('SentenceInput', { value: sentence, onChangeText: onChange }),
}))
vi.mock('@/components/onboarding/onboarding-create-habit', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/onboarding/onboarding-create-habit')>()
  return {
  OnboardingCreateHabit: (props: React.ComponentProps<typeof original.OnboardingCreateHabit>) => {
    if (mocks.realProposal) return <original.OnboardingCreateHabit {...props} />
    const { emoji, proposed, schedule, canSaveRepeatWeeks, onToggleDay, onTimeChange } = props
    return React.createElement('Schedule', { emoji, proposed, intervalWeeks: schedule.intervalWeeks, canSaveRepeatWeeks, onToggleDay, onTimeChange })
  }
} })
vi.mock('@/components/onboarding/onboarding-remind', () => ({ OnboardingRemind: ({ state }: { state: string }) => React.createElement('ReminderState', { state }) }))
vi.mock('@/components/onboarding/onboarding-pro-step', () => ({ OnboardingProStep: ({ onFinish, ref }: { onFinish: (destination?: string) => Promise<void>; ref?: React.Ref<{ exit: (destination?: string) => void }> }) => {
  React.useImperativeHandle(ref, () => ({ exit: (destination?: string) => { void onFinish(destination) } }))
  return React.createElement('ProStep', { onFinish })
} }))
vi.mock('@/components/onboarding/onboarding-complete', () => ({ OnboardingComplete: ({ dueToday, general, onFinish }: { dueToday: boolean; general: boolean; onFinish: () => void }) => React.createElement('Done', { dueToday, general, onFinish }) }))

const mountedTrees: ReturnType<typeof TestRenderer.create>[] = []

async function mount(isLive: boolean) {
  mocks.isLive = isLive
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => {
    tree = TestRenderer.create(<OverlayHost><OnboardingFlow /></OverlayHost>)
  })
  mountedTrees.push(tree)
  return tree
}

async function enterSentence(tree: ReturnType<typeof TestRenderer.create>, sentence: string) {
  await TestRenderer.act(() => prop<(value: string) => void>(oneByType(tree.root, 'SentenceInput'), 'onChangeText')(sentence))
}

async function click(tree: ReturnType<typeof TestRenderer.create>, label: string) {
  const button = byType(tree.root, 'PillButton').find((node) => (node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label)
  expect(button).toBeDefined()
  await TestRenderer.act(() => prop<() => void>(button!, 'onClick')())
}

function renderedText(tree: ReturnType<typeof TestRenderer.create>): unknown[] {
  return byType(tree.root, 'Text').map((node) => node.props.children)
}

async function pressBack(tree: ReturnType<typeof TestRenderer.create>) {
  const back = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.back')
  expect(back).toBeDefined()
  await TestRenderer.act(() => prop<() => void>(back!, 'onPress')())
}

async function pressTextAction(tree: ReturnType<typeof TestRenderer.create>, label: string) {
  const action = findTextAction(tree, label)
  await TestRenderer.act(() => prop<() => void>(action, 'onClick')())
}

function findTextAction(tree: ReturnType<typeof TestRenderer.create>, label: string): TestNode {
  const action = byType(tree.root, 'PillButton').find((node) => (node.props.label ?? node.props.accessibilityLabel ?? node.props.children) === label)
  expect(action).toBeDefined()
  return action!
}

async function reachReminder(isLive: boolean) {
  if (isLive) mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
  const tree = await mount(isLive)
  await enterSentence(tree, 'Walk every Monday at 18:00')
  await click(tree, 'onboarding.flow.continue')
  await click(tree, 'onboarding.flow.create')
  expect(oneByType(tree.root, 'ReminderState')).toBeDefined()
  return tree
}

function isCounterText(node: TestNode): boolean {
  const children = Reflect.get(node.props, 'children')
  return Array.isArray(children) && children[0] === 'Orbit · '
}

function headerCounter(tree: ReturnType<typeof TestRenderer.create>): string {
  const counters = byType(tree.root, 'Text').filter(isCounterText)
  expect(counters).toHaveLength(1)
  const children = Reflect.get(counters[0]!.props, 'children') as [string, TestNode, string, string]
  return `${children[0]}${prop<string>(children[1], 'children')}${children[2]}${children[3]}`
}

async function reachDone(isLive: boolean) {
  const tree = await reachReminder(isLive)
  await pressTextAction(tree, 'onboarding.flow.remind.deny')
  expect(oneByType(tree.root, 'Done')).toBeDefined()
  return tree
}

async function selectTab(tree: ReturnType<typeof TestRenderer.create>, id: string) {
  await TestRenderer.act(() => prop<(value: string) => void>(oneByType(tree.root, 'TabBar'), 'onSelect')(id))
}

describe('OnboardingFlow state model', () => {
  const originalTimeZone = process.env.TZ

  afterEach(async () => {
    await TestRenderer.act(() => { for (const tree of mountedTrees.splice(0)) tree.update(<></>) })
    if (originalTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimeZone
  })

  beforeEach(() => {
    I18nManager.isRTL = false
    __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
    vi.clearAllMocks()
    mocks.suggest.mockReset()
    vi.useRealTimers()
    useUIStore.setState({ openOverlayIds: [], astraConversationOpen: false })
    Object.assign(mocks.profile, createMockProfile({ hasProAccess: true, isTrialActive: false, plan: 'pro' }))
    mocks.profile.aiMessagesUsed = 0
    mocks.profile.timeZone = 'UTC'
    mocks.locale = 'en'
    mocks.realProposal = false
    mocks.anonymousAvailable = false
    mocks.anonymous.mockReset()
    mocks.profileAvailable = true
    mocks.refetchProfile.mockResolvedValue({ data: mocks.profile })
    mocks.queueTimezone.mockResolvedValue(undefined)
    mocks.push.isSupported = true
    mocks.push.permissionStatus = 'undetermined'
    mocks.push.permissionCanAskAgain = true
    mocks.push.registrationStatus = 'idle'
    mocks.createHabit.mockResolvedValue({ id: 'habit-1', title: 'Walk' })
    mocks.requestPermission.mockResolvedValue(true)
    mocks.requestPermissionOutcome.mockResolvedValue('granted')
    useOnboardingDraftStore.getState().reset()
  })

  it.each(['offline', 'ONBOARDING_LIMIT', 'ONBOARDING_UNAVAILABLE', 'proof unavailable', 'daily ceiling', 'error'])('keeps the manual drawing after %s', async (reason) => {
    mocks.anonymousAvailable = reason !== 'offline'
    mocks.anonymous.mockRejectedValue(new Error(reason))
    const tree = await mount(false)
    await enterSentence(tree, 'Walk every Monday at 18:00')
    await click(tree, 'onboarding.flow.continue')
    expect(prop<boolean>(oneByType(tree.root, 'Schedule'), 'proposed')).toBe(false)
    expect(mocks.suggest).not.toHaveBeenCalled()
    expect(headerCounter(tree)).toBe('Orbit · 02 / 03')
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
    const tree = await mount(false)
    await enterSentence(tree, sentence)
    await click(tree, 'onboarding.flow.continue')
    const sunday = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.when.daysLong.sunday')!
    expect(prop<{ selected: boolean }>(sunday, 'accessibilityState').selected).toBe(false)
    for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']) {
      const button = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === `onboarding.flow.when.daysLong.${day}`)!
      expect(prop<{ selected: boolean }>(button, 'accessibilityState').selected).toBe(false)
    }
    const monday = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.when.daysLong.monday')!
    await TestRenderer.act(() => prop<() => void>(monday, 'onPress')())
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ days: ['Monday'] }))
  })

  it.each([
    { locale: 'en', sentence: 'Read every Monday at 18:00', title: 'Read' },
    { locale: 'pt-BR', sentence: 'Meditar dez minutos depois do café, menos aos domingos', title: 'Meditar dez minutos depois do café, menos aos domingos' },
  ])('reads the signed-out sentence through Astra in $locale without adding a tour step', async ({ locale, sentence, title }) => {
    mocks.locale = locale
    mocks.realProposal = true
    mocks.anonymousAvailable = true
    mocks.anonymous.mockResolvedValue({ emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'], isFlexible: false, flexibleTarget: null, dueTime: '18:00', subHabits: [], checklistItems: [] })
    const tree = await mount(false)
    await enterSentence(tree, sentence)
    await click(tree, 'onboarding.flow.continue')
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'orbit-mascot')).toHaveLength(1)
    expect(renderedText(tree)).toContain(title)
    expect(renderedText(tree)).toContain('onboarding.flow.when.astraRead')
    expect(mocks.anonymous).toHaveBeenCalledWith({ title: sentence, language: locale })
    expect(mocks.suggest).not.toHaveBeenCalled()
    expect(headerCounter(tree)).toBe('Orbit · 02 / 03')
    expect(renderedText(tree).join('')).not.toContain('meetAstra')
  })

  it('presents decisions, completion and the plan through the shared native window', async () => {
    Object.assign(mocks.profile, createMockProfile({ hasProAccess: false, isTrialActive: false }))
    const tree = await mount(true)
    function expectHosted() {
      const window = oneByType(tree.root, 'Modal')
      expect(window.props).toMatchObject({ visible: true, transparent: true, statusBarTranslucent: true, navigationBarTranslucent: true, animationType: 'fade' })
      const host = window.findAll((node) => node.type === PortalHost).find((node) => typeof node.props.name === 'string')!
      expect(host).toBeDefined()
      expect(host.findAll((node) => typeof node.type === 'string' && node.props.role === 'dialog')).toHaveLength(1)
    }
    expectHosted()
    await click(tree, 'onboarding.flow.skip')
    expect(oneByType(tree.root, 'Done')).toBeDefined()
    expectHosted()
    await TestRenderer.act(() => prop<() => void>(oneByType(tree.root, 'Done'), 'onFinish')())
    expect(oneByType(tree.root, 'ProStep')).toBeDefined()
    expectHosted()
  })

  it.each(['trial', 'free'])('Skip reaches Done then the final %s step before completion', async (plan) => {
    Object.assign(mocks.profile, createMockProfile({ hasProAccess: plan === 'trial', isTrialActive: plan === 'trial', isLifetimePro: false }))
    const tree = await mount(true)
    await click(tree, 'onboarding.flow.skip')
    expect(oneByType(tree.root, 'Done')).toBeDefined()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    await TestRenderer.act(() => prop<() => void>(oneByType(tree.root, 'Done'), 'onFinish')())
    expect(oneByType(tree.root, 'ProStep')).toBeDefined()
    expect(mocks.finishOnboarding).not.toHaveBeenCalled()
    await TestRenderer.act(() => prop<() => Promise<void>>(oneByType(tree.root, 'ProStep'), 'onFinish')())
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('keeps the selected Done tab until the final step finishes', async () => {
    mocks.profile.hasProAccess = false
    const tree = await reachDone(true)
    await selectTab(tree, 'calendario')
    expect(oneByType(tree.root, 'ProStep')).toBeDefined()
    expect(mocks.navigate).not.toHaveBeenCalled()
    await TestRenderer.act(() => prop<() => Promise<void>>(oneByType(tree.root, 'ProStep'), 'onFinish')())
    expect(mocks.navigate).toHaveBeenCalledWith('/calendar')
  })

  it('counts each rendered decision once and drops the counter on the done screen', async () => {
    const tree = await mount(false)
    expect(headerCounter(tree)).toBe('Orbit · 01 / 03')
    expect(oneByType(tree.root, 'SentenceInput')).toBeDefined()

    await enterSentence(tree, 'Meditate at 07:00')
    await click(tree, 'onboarding.flow.continue')
    expect(headerCounter(tree)).toBe('Orbit · 02 / 03')
    expect(oneByType(tree.root, 'Schedule')).toBeDefined()

    await click(tree, 'onboarding.flow.create')
    expect(headerCounter(tree)).toBe('Orbit · 03 / 03')
    expect(oneByType(tree.root, 'ReminderState')).toBeDefined()

    await click(tree, 'onboarding.flow.remind.continue')
    expect(oneByType(tree.root, 'Done')).toBeDefined()
    expect(prop<Record<string, number>[]>(oneByType(tree.root, 'ScrollView'), 'contentContainerStyle')).toContainEqual({ paddingBottom: 96 })
    expect(byType(tree.root, 'Text').filter(isCounterText)).toHaveLength(0)
  })

  it('explains the empty continue action and puts the signed-out account action in the stack', async () => {
    const tree = await mount(false)
    const continueButton = findTextAction(tree, 'onboarding.flow.continue')
    const accountButton = findTextAction(tree, 'onboarding.flow.what.haveAccount')
    expect(continueButton.props).toMatchObject({ disabled: true, hint: 'onboarding.flow.what.continueReason' })
    expect(renderedText(tree)).toContain('onboarding.flow.what.continueReason')
    expect(accountButton.props.variant).toBe('ghost')
    expect(byType(tree.root, 'View').some((node) => node.props.style && Reflect.get(node.props.style, 'gap') === 8 && node.findAll((child) => child === accountButton).length === 1)).toBe(true)

    await enterSentence(tree, 'Walk')
    expect(renderedText(tree)).not.toContain('onboarding.flow.what.continueReason')
    expect(findTextAction(tree, 'onboarding.flow.continue').props.hint).toBeUndefined()
  })

  it('ends device onboarding when choosing sign-in', async () => {
    useOnboardingDraftStore.setState({ onboardingLocallyDone: false })
    const tree = await mount(false)
    await click(tree, 'onboarding.flow.what.haveAccount')
    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
  })

  it('hides the account action for a signed-in account', async () => {
    const tree = await mount(true)
    expect(byType(tree.root, 'PillButton').some((node) => node.props.children === 'onboarding.flow.what.haveAccount')).toBe(false)
  })

  it('enters the next step body with the shared base duration', async () => {
    const durations = motionDurations as unknown as Record<string, number>
    const originalBase = durations.base
    durations.base = 333
    try {
      const tree = await mount(false)
      await enterSentence(tree, 'Walk every Monday at 18:00')
      const callsBeforeContinue = withTimingCalls.length
      await click(tree, 'onboarding.flow.continue')
      const stepCalls = withTimingCalls.slice(callsBeforeContinue).filter((call) => (call.config as { duration: number }).duration !== motionDurations.press)
      expect(stepCalls).toHaveLength(1)
      expect(stepCalls[0]).toMatchObject({ value: 1, config: { duration: 333 } })
    } finally {
      durations.base = originalBase!
    }
  })

  it('puts icon-only Back before the counter and keeps Skip last', async () => {
    const tree = await mount(false)
    expect(byType(tree.root, 'Pressable').filter((node) => node.props.accessibilityLabel === 'onboarding.flow.back')).toHaveLength(0)
    const header = byType(oneByType(tree.root, 'FlowShell'), 'View')[0]!
    expect(header.findAll((node) => String(node.type) === 'PillButton')).toHaveLength(1)

    await enterSentence(tree, 'Walk every Monday at 18:00')
    await click(tree, 'onboarding.flow.continue')
    const back = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.back')
    expect(back).toBeDefined()
    expect(back!.props.accessibilityRole).toBe('button')
    expect(byType(back!, 'Text')).toHaveLength(0)
    const ordered = header.findAll((node) => String(node.type) === 'Pressable' || isCounterText(node))
    expect(ordered[0]).toBe(back)
    expect(isCounterText(ordered[1]!)).toBe(true)
    const controls = header.findAll((node) => String(node.type) === 'Pressable' || String(node.type) === 'PillButton')
    expect(controls[0]).toBe(back)
    expect(controls.at(-1)).toBe(findTextAction(tree, 'onboarding.flow.skip'))
    expect(findTextAction(tree, 'onboarding.flow.skip').props).toMatchObject({ variant: 'ghost', size: 'sm' })

    await click(tree, 'onboarding.flow.create')
    expect(byType(tree.root, 'Pressable').filter((node) => node.props.accessibilityLabel === 'onboarding.flow.back')).toHaveLength(1)
    expect(header.findAll((node) => String(node.type) === 'PillButton')).toHaveLength(0)
    await pressBack(tree)
    expect(oneByType(tree.root, 'Schedule')).toBeDefined()
    await pressBack(tree)
    expect(oneByType(tree.root, 'SentenceInput').props.value).toBe('Walk every Monday at 18:00')
    expect(byType(tree.root, 'Pressable').filter((node) => node.props.accessibilityLabel === 'onboarding.flow.back')).toHaveLength(0)
  })

  it.each([320, 412].flatMap((width) => [false, true].map((rtl) => ({ width, rtl }))))(
    'keeps a 48 target and mirrors the arrow at $width with RTL=$rtl', async ({ width, rtl }) => {
      I18nManager.isRTL = rtl
      __setWindowDimensions({ width, height: 892, scale: 1, fontScale: 1 })
      const tree = await mount(false)
      await enterSentence(tree, 'Walk')
      await click(tree, 'onboarding.flow.continue')
      const back = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.back')!
      const target = controlStyle(back)
      expect(target.width).toBeGreaterThanOrEqual(48)
      expect(target.minHeight).toBeGreaterThanOrEqual(48)
      const arrow = oneByType(back, 'Svg')
      expect(arrow.props).toMatchObject({ width: 20, height: 20, accessible: false })
      const transformOwners = ['View', 'Svg', 'Path'].flatMap((type) => byType(back, type)).filter((node) => {
        if (node.props['data-slot'] === 'press-scale') return false
        const style = StyleSheet.flatten(node.props.style) as { transform?: unknown } | undefined
        return style?.transform !== undefined
      })
      expect(transformOwners).toHaveLength(1)
      expect(transformOwners[0]!.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' })
      expect(StyleSheet.flatten(transformOwners[0]!.props.style)).toMatchObject({ transform: [{ translateX: rtl ? -1 : 1 }, { scaleX: rtl ? -1 : 1 }] })
    },
  )

  it('renders nothing on press in and press out of Back', async () => {
    let renders = 0
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = TestRenderer.create(<Profiler id="onboarding" onRender={() => { renders += 1 }}><OverlayHost><OnboardingFlow /></OverlayHost></Profiler>) })
    mountedTrees.push(tree)
    await enterSentence(tree, 'Walk')
    await click(tree, 'onboarding.flow.continue')
    const back = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.back')!
    const before = renders
    await TestRenderer.act(() => { prop<(() => void) | undefined>(back, 'onPressIn')?.() })
    await TestRenderer.act(() => { prop<(() => void) | undefined>(back, 'onPressOut')?.() })
    expect(renders - before).toBe(0)
  })

  it('uses a ghost button for the reminder deny action', async () => {
    const tree = await reachReminder(false)
    expect(prop<string>(oneByType(tree.root, 'ReminderState'), 'state')).toBe('ask')
    expect(findTextAction(tree, 'onboarding.flow.remind.deny').props.variant).toBe('ghost')
  })

  it.each([
    ['calendario', '/calendar'],
    ['hoje', '/'],
  ])('finishes onboarding and closes the overlay before the %s tab navigates', async (id, route) => {
    const tree = await reachDone(true)
    await selectTab(tree, id)

    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
    expect(mocks.navigate).toHaveBeenCalledWith(route)
    expect(prop<boolean>(oneByType(tree.root, 'Modal'), 'visible')).toBe(false)
  })

  it('sends a signed-out tab through the sign-in handoff rather than a protected route', async () => {
    const tree = await reachDone(false)
    await selectTab(tree, 'calendario')

    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(prop<boolean>(oneByType(tree.root, 'Modal'), 'visible')).toBe(false)
  })

  it('finishes onboarding and closes the overlay from the done button', async () => {
    const tree = await reachDone(true)
    await TestRenderer.act(() => prop<() => void>(oneByType(tree.root, 'Done'), 'onFinish')())

    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
    expect(prop<boolean>(oneByType(tree.root, 'Modal'), 'visible')).toBe(false)
  })

  it.each(['signed-out', 'at-limit', 'failed', 'empty', 'suggested'])('keeps onboarding emoji explicit on the %s path', async (path) => {
    if (path === 'at-limit') mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
    mocks.suggest.mockResolvedValue({ emoji: path === 'suggested' ? '🌱' : null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    if (path === 'failed') mocks.suggest.mockRejectedValue(new Error('Unavailable'))
    const tree = await mount(path !== 'signed-out')
    await enterSentence(tree, 'Get ready for the run')
    await click(tree, 'onboarding.flow.continue')
    expect(oneByType(tree.root, 'Schedule').props).toMatchObject({ emoji: path === 'suggested' ? '🌱' : '◎', proposed: path === 'empty' || path === 'suggested' })
    expect(mocks.createHabit).not.toHaveBeenCalled()
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ emoji: path === 'suggested' ? '🌱' : null }))
  })

  it('never shows or saves a repeat interval a signed-out draft cannot carry', async () => {
    const tree = await mount(false)
    await enterSentence(tree, 'Clean every 3 weeks on Monday')
    await click(tree, 'onboarding.flow.continue')
    const scheduleScreen = oneByType(tree.root, 'Schedule')
    expect(prop<boolean>(scheduleScreen, 'canSaveRepeatWeeks')).toBe(false)
    expect(prop<number>(scheduleScreen, 'intervalWeeks')).toBe(1)
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 1, days: ['Monday'] }))
  })

  it('keeps the repeat interval for a signed-in run, which saves it', async () => {
    mocks.profile.aiMessagesUsed = mocks.profile.aiMessagesLimit
    const tree = await mount(true)
    await enterSentence(tree, 'Clean every 3 weeks on Monday')
    await click(tree, 'onboarding.flow.continue')
    const scheduleScreen = oneByType(tree.root, 'Schedule')
    expect(prop<boolean>(scheduleScreen, 'canSaveRepeatWeeks')).toBe(true)
    expect(prop<number>(scheduleScreen, 'intervalWeeks')).toBe(3)
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ intervalWeeks: 3 }))
  })

  it('never offers a reminder to a habit with no day of its own', async () => {
    const tree = await mount(false)
    await enterSentence(tree, 'Meditate at 07:00')
    await click(tree, 'onboarding.flow.continue')
    await click(tree, 'onboarding.flow.create')
    expect(prop<string>(oneByType(tree.root, 'ReminderState'), 'state')).toBe('no-day')
    expect(byType(tree.root, 'PillButton').some((node) => node.props.children === 'onboarding.flow.remind.allow')).toBe(false)
    expect(findTextAction(tree, 'onboarding.flow.remind.setDays')).toBeDefined()
  })

  it('tells the done screen a weekday habit that skips today is not in the day', async () => {
    vi.setSystemTime(new Date(2026, 8, 16))
    const tree = await mount(false)
    await enterSentence(tree, 'Walk every Monday and Thursday at 18:00')
    await click(tree, 'onboarding.flow.continue')
    await click(tree, 'onboarding.flow.create')
    await pressTextAction(tree, 'onboarding.flow.remind.deny')
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'dueToday')).toBe(false)
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'general')).toBe(false)
  })

  it.each([
    ['UTC', '2026-09-14T02:00:00.000Z', 'America/Sao_Paulo', false],
    ['America/Sao_Paulo', '2026-09-14T00:30:00.000Z', 'UTC', true],
  ])('uses the %s device at %s with the %s profile weekday', async (deviceTimeZone, instant, profileTimeZone, dueToday) => {
    process.env.TZ = deviceTimeZone
    vi.setSystemTime(new Date(instant))
    mocks.profile.timeZone = profileTimeZone
    const tree = await reachDone(true)
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'dueToday')).toBe(dueToday)
  })

  it('waits for the profile timezone before saving a signed-in habit', async () => {
    process.env.TZ = 'UTC'
    vi.setSystemTime(new Date('2026-09-14T02:00:00.000Z'))
    mocks.profile.timeZone = 'America/Sao_Paulo'
    mocks.profileAvailable = false
    const tree = await reachDone(true)
    expect(mocks.refetchProfile).toHaveBeenCalledOnce()
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'dueToday')).toBe(false)
  })

  it('sets a loaded null timezone before creating in the device account day', async () => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.setSystemTime(new Date('2026-09-14T00:30:00.000Z'))
    mocks.profile.timeZone = null
    const tree = await reachDone(true)
    expect(mocks.queueTimezone).toHaveBeenCalledWith(expect.objectContaining({ type: 'setTimeZone', endpoint: API.profile.timezone, payload: { timeZone: 'America/Sao_Paulo' } }))
    expect(mocks.queueTimezone.mock.invocationCallOrder[0]).toBeLessThan(mocks.createHabit.mock.invocationCallOrder[0]!)
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'dueToday')).toBe(false)
  })

  it('queues a null timezone before an offline habit save', async () => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.setSystemTime(new Date('2026-09-14T00:30:00.000Z'))
    mocks.profile.timeZone = null
    mocks.queueTimezone.mockResolvedValue({ queued: true, queuedMutationId: 'timezone-1' })
    const tree = await reachDone(true)
    expect(mocks.queueTimezone).toHaveBeenCalledOnce()
    expect(mocks.createHabit).toHaveBeenCalledOnce()
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ title: expect.any(String) }), accountTimezoneDependency('timezone-1'))
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'dueToday')).toBe(false)
  })

  it('never tells the done screen a habit with no day is in the day', async () => {
    const tree = await mount(false)
    await enterSentence(tree, 'Meditate at 07:00')
    await click(tree, 'onboarding.flow.continue')
    await click(tree, 'onboarding.flow.create')
    expect(prop<string>(oneByType(tree.root, 'ReminderState'), 'state')).toBe('no-day')
    await click(tree, 'onboarding.flow.remind.continue')
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'dueToday')).toBe(false)
    expect(prop<boolean>(oneByType(tree.root, 'Done'), 'general')).toBe(true)
  })

  it('gives skip a ghost small button', async () => {
    const tree = await mount(false)
    const skip = findTextAction(tree, 'onboarding.flow.skip')
    expect(skip.props).toMatchObject({ variant: 'ghost', size: 'sm' })
  })

  it('moves on while Astra reads and persists its flexible cadence when the person chose nothing', async () => {
    let resolveSuggestion!: (value: HabitSetupSuggestion) => void
    mocks.suggest.mockReturnValue(new Promise<HabitSetupSuggestion>((resolve) => { resolveSuggestion = resolve }))
    const tree = await mount(true)
    await enterSentence(tree, 'Walk 3 times a week')
    await click(tree, 'onboarding.flow.continue')
    expect(byType(tree.root, 'PillButton').some((node) => node.props.children === 'onboarding.flow.create')).toBe(true)
    await TestRenderer.act(() => resolveSuggestion({ emoji: '🚶', frequencyUnit: 'Week', frequencyQuantity: 1, days: [], isFlexible: true, flexibleTarget: 3, dueTime: null, subHabits: [], checklistItems: [] }))
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({
      frequencyUnit: 'Week', frequencyQuantity: 3, intervalWeeks: 1, isFlexible: true,
    }))
  })

  describe('a late Orbit answer', () => {
    const dailyAnswer: HabitSetupSuggestion = { emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }

    function holdAnswer() {
      let release!: (value: HabitSetupSuggestion) => void
      mocks.suggest.mockReturnValueOnce(new Promise<HabitSetupSuggestion>((resolve) => { release = resolve }))
      return () => TestRenderer.act(() => release(dailyAnswer))
    }

    function dayButton(tree: ReturnType<typeof TestRenderer.create>, day: string) {
      const button = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === `onboarding.flow.when.daysLong.${day}`)
      expect(button).toBeDefined()
      return button!
    }

    function dayIsSelected(tree: ReturnType<typeof TestRenderer.create>, day: string) {
      return prop<{ selected: boolean }>(dayButton(tree, day), 'accessibilityState').selected
    }

    it('keeps the day the person picked and does not mark the schedule as proposed', async () => {
      mocks.realProposal = true
      const release = holdAnswer()
      const tree = await mount(true)
      await enterSentence(tree, 'Read')
      await click(tree, 'onboarding.flow.continue')
      await TestRenderer.act(() => prop<() => void>(dayButton(tree, 'monday'), 'onPress')())
      await release()
      expect(dayIsSelected(tree, 'monday')).toBe(true)
      expect(renderedText(tree)).not.toContain('onboarding.flow.when.astraRead')
    })

    it.each([
      { path: 'Back', steps: ['back', 'continue'] },
      { path: 'Create', steps: ['create', 'back', 'back', 'continue'] },
      { path: 'an edit that is typed back', steps: ['back', 'Reads', 'Read', 'continue'] },
    ])('keeps the day on Continue with the phrase of a settled read after $path', async ({ steps }) => {
      mocks.realProposal = true
      const release = holdAnswer()
      const tree = await mount(true)
      await enterSentence(tree, 'Read')
      await click(tree, 'onboarding.flow.continue')
      await TestRenderer.act(() => prop<() => void>(dayButton(tree, 'monday'), 'onPress')())
      await release()
      for (const step of steps) {
        if (step.startsWith('Read')) await enterSentence(tree, step)
        else if (step === 'back') await pressBack(tree)
        else await click(tree, `onboarding.flow.${step}`)
      }
      expect(dayIsSelected(tree, 'monday')).toBe(true)
      expect(renderedText(tree)).not.toContain('onboarding.flow.when.astraRead')
    })

    it('keeps the interval the person set', async () => {
      mocks.realProposal = true
      const release = holdAnswer()
      const tree = await mount(true)
      await enterSentence(tree, 'Read every Monday')
      await click(tree, 'onboarding.flow.continue')
      const more = byType(tree.root, 'Pressable').find((node) => node.props.accessibilityLabel === 'onboarding.flow.when.intervalMore')
      expect(more).toBeDefined()
      await TestRenderer.act(() => prop<() => void>(more!, 'onPress')())
      await release()
      expect(renderedText(tree)).toContain(2)
      expect(renderedText(tree)).not.toContain('onboarding.flow.when.astraRead')
    })

    it('takes no field from an answer for a sentence the person changed', async () => {
      const release = holdAnswer()
      mocks.suggest.mockReturnValueOnce(new Promise<HabitSetupSuggestion>(() => {}))
      const tree = await mount(true)
      await enterSentence(tree, 'Read')
      await click(tree, 'onboarding.flow.continue')
      await pressBack(tree)
      await enterSentence(tree, 'Walk')
      await click(tree, 'onboarding.flow.continue')
      await release()
      expect(oneByType(tree.root, 'Schedule').props).toMatchObject({ emoji: '◎', proposed: false })
    })

    it('takes nothing from an answer that arrives after the habit is saved', async () => {
      const release = holdAnswer()
      const tree = await mount(true)
      await enterSentence(tree, 'Read')
      await click(tree, 'onboarding.flow.continue')
      await click(tree, 'onboarding.flow.create')
      expect(oneByType(tree.root, 'ReminderState')).toBeDefined()
      await release()
      await pressBack(tree)
      expect(oneByType(tree.root, 'Schedule').props).toMatchObject({ emoji: '◎', proposed: false })
    })
  })

  it.each([
    [{ emoji: '🧾', frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }, {}],
    [{ emoji: '🧹', frequencyUnit: 'Week' as const, frequencyQuantity: 2, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }, { frequencyUnit: 'Week', frequencyQuantity: 2 }],
  ])('persists the exact Astra cadence', async (suggestion, expected) => {
    mocks.suggest.mockResolvedValue(suggestion)
    const tree = await mount(true)
    await enterSentence(tree, 'Astra cadence')
    await click(tree, 'onboarding.flow.continue')
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining(expected))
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
    const tree = await mount(true)
    await enterSentence(tree, sentence)
    await click(tree, 'onboarding.flow.continue')
    await click(tree, 'onboarding.flow.create')
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining(expected))
  })

  it.each([
    ['general', 'Journal'],
    ['flexible', 'Walk 3 times a week at 18:00'],
  ])('sends explicit fixed mode when correcting a %s habit after Back', async (_mode, sentence) => {
    const tree = await mount(false)
    await enterSentence(tree, sentence)
    await click(tree, 'onboarding.flow.continue')
    await click(tree, 'onboarding.flow.create')

    await pressBack(tree)
    await TestRenderer.act(() => prop<(day: string) => void>(oneByType(tree.root, 'Schedule'), 'onToggleDay')('Monday'))
    await click(tree, 'onboarding.flow.create')

    expect(mocks.updateHabit).toHaveBeenCalledWith(
      'habit-1',
      expect.objectContaining({ isGeneral: false, isFlexible: false }),
    )
  })

  it.each([true, false])('removes Skip after a habit exists when isLive=%s', async (isLive) => {
    const tree = await reachReminder(isLive)
    expect(renderedText(tree)).not.toContain('onboarding.flow.skip')
    await pressBack(tree)
    expect(oneByType(tree.root, 'Schedule')).toBeDefined()
    expect(renderedText(tree)).not.toContain('onboarding.flow.skip')
  })

  it('asks for native permission on the signed-out path', async () => {
    const tree = await reachReminder(false)
    await click(tree, 'onboarding.flow.remind.allow')
    expect(mocks.requestPermissionOutcome).toHaveBeenCalledWith(false)
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ reminderEnabled: false }))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: true }))
  })

  it('keeps a denial distinct from a successful permission grant', async () => {
    mocks.requestPermissionOutcome.mockResolvedValue('denied')
    const tree = await reachReminder(true)
    await click(tree, 'onboarding.flow.remind.allow')
    expect(oneByType(tree.root, 'ReminderState').props.state).toBe('denied')
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
    expect(byType(tree.root, 'Done')).toHaveLength(0)
  })

  it('does not offer Allow when permission was already refused', async () => {
    mocks.push.permissionStatus = 'denied'
    mocks.push.permissionCanAskAgain = false
    const tree = await reachReminder(true)
    expect(oneByType(tree.root, 'ReminderState').props.state).toBe('refused')
    expect(byType(tree.root, 'PillButton').some((node) => node.props.children === 'onboarding.flow.remind.allow')).toBe(false)
  })

  it('does not offer Allow on an unsupported device', async () => {
    mocks.push.isSupported = false
    const tree = await reachReminder(true)
    expect(oneByType(tree.root, 'ReminderState').props.state).toBe('unsupported')
    expect(byType(tree.root, 'PillButton').some((node) => node.props.children === 'onboarding.flow.remind.allow')).toBe(false)
  })

  it('keeps registration failure separate from denial', async () => {
    mocks.requestPermissionOutcome.mockResolvedValue('failed')
    const tree = await reachReminder(true)
    await click(tree, 'onboarding.flow.remind.allow')
    expect(oneByType(tree.root, 'ReminderState').props.state).toBe('failed')
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
  })

  it.each([true, false])('persists Not now as reminders off when isLive=%s', async (isLive) => {
    const tree = await reachReminder(isLive)
    await pressTextAction(tree, 'onboarding.flow.remind.deny')
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: false }))
  })

  it('surfaces deferred registration failure after sign-in and retries it', async () => {
    useOnboardingDraftStore.setState({
      habits: [{ title: 'Walk', dueTime: '18:00' }],
      pushPermissionGranted: true,
      pushRegistrationFailed: true,
    })
    const tree = await mount(true)

    expect(oneByType(tree.root, 'ReminderState').props.state).toBe('failed')
    expect(byType(tree.root, 'Pressable').filter((node) => node.props.accessibilityLabel === 'onboarding.flow.back')).toHaveLength(0)
    await click(tree, 'onboarding.flow.retry')

    expect(mocks.requestPermissionOutcome).toHaveBeenCalledWith(true)
    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
  })

  it('locks both reminder choices until Allow completes', async () => {
    let resolvePermission!: (value: 'granted') => void
    mocks.requestPermissionOutcome.mockReturnValue(new Promise((resolve) => { resolvePermission = resolve }))
    const tree = await reachReminder(true)

    await click(tree, 'onboarding.flow.remind.allow')
    const notNow = findTextAction(tree, 'onboarding.flow.remind.deny')
    expect(notNow.props.disabled).toBe(true)
    await TestRenderer.act(() => prop<() => void>(notNow, 'onClick')())
    expect(mocks.updateHabit).not.toHaveBeenCalled()

    await TestRenderer.act(() => resolvePermission('granted'))
    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', expect.objectContaining({ reminderEnabled: true }))
    expect(mocks.updateHabit).toHaveBeenCalledOnce()
    expect(oneByType(tree.root, 'Done')).toBeDefined()
  })

  it('keeps header Back inside the pending reminder decision', async () => {
    let resolvePermission!: (value: 'granted') => void
    mocks.requestPermissionOutcome.mockReturnValue(new Promise((resolve) => { resolvePermission = resolve }))
    const tree = await reachReminder(true)

    await click(tree, 'onboarding.flow.remind.allow')
    await pressBack(tree)

    expect(oneByType(tree.root, 'ReminderState')).toBeDefined()
    expect(byType(tree.root, 'Schedule')).toHaveLength(0)

    await TestRenderer.act(() => resolvePermission('granted'))
    expect(oneByType(tree.root, 'Done')).toBeDefined()
  })

  it('clears deferred push recovery before hardware Back finishes onboarding', async () => {
    useOnboardingDraftStore.setState({
      habits: [{ title: 'Walk', dueTime: '18:00' }],
      pushPermissionGranted: true,
      pushRegistrationFailed: true,
    })
    const tree = await mount(true)

    await TestRenderer.act(() => prop<() => void>(oneByType(tree.root, 'Modal'), 'onRequestClose')())

    expect(mocks.finishOnboarding).toHaveBeenCalledOnce()
    expect(useOnboardingDraftStore.getState().pushRegistrationFailed).toBe(false)
    expect(useOnboardingDraftStore.getState().habits).toEqual([])
  })
})
