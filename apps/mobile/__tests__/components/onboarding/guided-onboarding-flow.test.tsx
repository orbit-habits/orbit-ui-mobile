import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import NetInfo from '@react-native-community/netinfo'
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { buildOnboardingHabitInput, buildOnboardingScheduleFromPhrase, plainTitle } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import OnboardingScreen from '@/app/(onboarding)/index'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useUIStore } from '@/stores/ui-store'
import { OverlayHost } from '@/components/ui/overlay-host'
import { QUESTION_FLOW_ID } from '../../../../../tools/android-boot.mjs'

const mocks = vi.hoisted(() => ({
  language: 'en', isLive: true, pro: true, reducedMotion: false, suggestionAvailable: false,
  createHabit: vi.fn(), updateHabit: vi.fn(), finishOnboarding: vi.fn(), suggest: vi.fn(), permission: vi.fn(),
  navigate: vi.fn(), replace: vi.fn(), completed: vi.fn(), event: vi.fn(),
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('expo-router', () => ({ useIsFocused: () => true, useRouter: () => ({ navigate: mocks.navigate, replace: mocks.replace }) }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => mocks.reducedMotion }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: { timeZone: 'UTC', aiMessagesLimit: 5, aiMessagesUsed: 0, hasProAccess: mocks.pro, isTrialActive: false, isLifetimePro: mocks.pro, trialEndsAt: null, planExpiresAt: mocks.pro ? '2999-01-01T00:00:00Z' : null },
    refetch: vi.fn(),
  }),
}))
vi.mock('@/hooks/use-onboarding-suggestion', () => ({ useOnboardingSuggestion: () => ({ available: mocks.suggestionAvailable, mutateAsync: mocks.suggest, verification: null, cancel: vi.fn() }) }))
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({ isLoading: false, isSupported: true, permissionStatus: 'undetermined', permissionCanAskAgain: true, registrationStatus: 'idle', requestPermissionOutcome: mocks.permission }),
}))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: vi.fn() }))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/posthog')>()), captureGuidedFlowCompleted: mocks.completed, captureGuidedFlowEvent: mocks.event }))
vi.mock('@/components/onboarding/onboarding-actions-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/onboarding/onboarding-actions-context')>()),
  useOnboardingActions: () => ({ createHabit: mocks.createHabit, updateHabit: mocks.updateHabit, deferPushRegistration: vi.fn(), recordCompletion: () => Promise.resolve(), finishOnboarding: mocks.finishOnboarding }),
  useOnboardingIsLive: () => mocks.isLive,
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid', getRandomBytes: (n: number) => new Uint8Array(n), digestStringAsync: () => Promise.resolve(''), CryptoDigestAlgorithm: { SHA256: 'SHA-256' } }))
vi.mock('@/components/onboarding/onboarding-pro-step', () => ({ OnboardingProStep: () => React.createElement('ProStep') }))
vi.mock('@/components/shell/flow-shell', () => ({
  FlowShell: ({ header, action, notice, children }: { header: React.ReactNode; action: React.ReactNode; notice?: React.ReactNode; children: React.ReactNode }) => React.createElement('FlowShell', null, header, notice, children, action),
}))
vi.mock('@/components/ui/app-text-input', () => ({ AppTextInput: (props: Record<string, unknown>) => React.createElement('TextInput', props) }))


interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode; unmount(): void }
const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<void>): Promise<void> } = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true


const trees: TestTree[] = []
type Messages = typeof en

async function mount(guided = true): Promise<TestTree> {
  let tree!: TestTree
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await TestRenderer.act(async () => { tree = TestRenderer.create(<QueryClientProvider client={client}><OverlayHost><OnboardingFlow /></OverlayHost></QueryClientProvider>); await Promise.resolve() })
  trees.push(tree)
  return tree
}

const hosts = (tree: TestTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
const visibleText = (node: TestNode) => node.findAll((inner) => inner.type === 'Text').map(textOf).join('')
const texts = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'Text').map(textOf)
const heading = (tree: TestTree) => {
  const node = hosts(tree).filter((host) => host.props.accessibilityRole === 'header' && (typeof host.props.accessibilityLabel === 'string' || host.type === 'View')).at(-1)
  return node ? (typeof node.props.accessibilityLabel === 'string' ? node.props.accessibilityLabel : node.findAll((inner) => inner.type === 'Text' && !inner.findAll((deeper) => deeper !== inner && deeper.type === 'Text').length).map(textOf).join(' ')) : undefined
}
const titles = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'View' && node.props.accessibilityRole === 'header' && typeof node.props.accessibilityLabel === 'string').map((node) => node.props.accessibilityLabel as string)

async function press(tree: TestTree, label: string) {
  const button = hosts(tree).find((node) => (node.props.accessibilityRole === 'button' || node.props.accessibilityRole === 'radio') && (node.props.accessibilityLabel === label || textOf(node) === label))
  if (!button) throw new Error(`no button ${label}`)
  await TestRenderer.act(async () => { (button.props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
}

async function typePhrase(tree: TestTree, messages: Messages, phrase: string) {
  const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === plainTitle(messages.onboarding.flow.guided.what.question))!
  await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)(phrase) })
  await press(tree, messages.onboarding.flow.continue)
}

function progress(tree: TestTree): string | undefined {
  return hosts(tree).find((node) => node.props.accessibilityRole === 'progressbar' || (typeof node.props.accessibilityLabel === 'string' && /^(Step|Passo) \d/.test(node.props.accessibilityLabel)))?.props.accessibilityLabel as string | undefined
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.language = 'en'
  mocks.isLive = true
  mocks.pro = true
  mocks.reducedMotion = false
  mocks.suggestionAvailable = false
  mocks.createHabit.mockResolvedValue({ id: 'habit-1', title: 'Walk' })
  mocks.updateHabit.mockResolvedValue(undefined)
  mocks.finishOnboarding.mockResolvedValue(undefined)
  mocks.permission.mockResolvedValue('granted')
  useOnboardingDraftStore.setState({ introSeen: false, habits: [] })
})
afterEach(async () => {
  await TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() })
})

it('draws on the first screen of a new install the resource id that the Android release boot check waits for', async () => {
  const tree = await mount()
  expect(hosts(tree).map((node) => node.props.testID)).toContain(QUESTION_FLOW_ID)
})

describe.each([{ language: 'en', messages: en }, { language: 'pt-BR', messages: ptBR }] as const)('Android guided onboarding in $language',({ language, messages }) => {
  const flow = messages.onboarding.flow
  const guided = flow.guided
  beforeEach(() => { mocks.language = language })

  it('explains Orbit on three intro screens before the first question, reaches it in three taps, and offers the header skip there', async () => {
    const tree = await mount()
    for (const [index, intro] of [guided.intro.talk, guided.intro.routine, guided.intro.restart].entries()) {
      expect(heading(tree)).toBe(plainTitle(intro.title))
      expect(useOnboardingDraftStore.getState().introSeen, `the intro is not seen on screen ${index}`).toBe(false)
      expect(texts(tree)).toContain(intro.body)
      expect(texts(tree)).toContain(guided.intro.skip)
      expect(hosts(tree).filter((node) => node.props.accessibilityLabel === flow.skip), `intro screen ${index} has one skip, and it opens the first question`).toHaveLength(0)
      await press(tree, flow.continue)
    }
    expect(heading(tree)).toBe(plainTitle(guided.what.question))
    expect(useOnboardingDraftStore.getState().introSeen).toBe(true)
    expect(hosts(tree).filter((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === flow.skip), 'the first question has one header skip').toHaveLength(1)
    await press(tree, flow.skip)
    expect(titles(tree), 'the header skip leaves onboarding').toContain(plainTitle(flow.done.skippedTitle))
  })

  it('continues from the first question on Enter, so the title holds no line break', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    const question = plainTitle(guided.what.question)
    const field = () => hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === question)
    await TestRenderer.act(() => { (field()!.props.onChangeText as (value: string) => void)(language === 'en' ? 'Walk' : 'Caminhar') })
    expect(field()!.props.submitBehavior).toBe('submit')
    await TestRenderer.act(async () => { (field()!.props.onSubmitEditing as () => void)(); await Promise.resolve() })
    expect(field()).toBeUndefined()
  })

  it.each([0, 1, 2])('skips the intro from screen %i straight to the first question, and never shows it again', async (screenIndex) => {
    const tree = await mount()
    for (let index = 0; index < screenIndex; index += 1) await press(tree, flow.continue)
    await press(tree, guided.intro.skip)
    expect(heading(tree)).toBe(plainTitle(guided.what.question))
    const again = await mount()
    expect(heading(again)).toBe(plainTitle(guided.what.question))
  })

  it.each([0, 1, 2])('shows the intro again from its first screen to a person who quit on screen %i', async (screenIndex) => {
    const tree = await mount()
    for (let index = 0; index < screenIndex; index += 1) await press(tree, flow.continue)
    const again = await mount()
    expect(heading(again)).toBe(plainTitle(guided.intro.talk.title))
  })

  it('goes from a phrase with a schedule and a time straight to the summary', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(progress(tree)).toBe(messages.habits.flow.progress.replace('{position}', '2').replace('{total}', '3'))
  })

  it('asks how it repeats when the phrase has no schedule, then the days, then the summary', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Meditate' : 'Meditar')
    expect(heading(tree)).toContain(flow.sentence.modeQuestion)
    await press(tree, guided.mode.fixed)
    expect(heading(tree)).toContain(flow.when.daysLabel)
    await press(tree, guided.days.everyDay)
    expect(heading(tree)).toContain(flow.sentence.want)
  })

  it('keeps no set time on the first walk, and does not ask for the hour again after a step back', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    const none = () => hosts(tree).find((node) => node.props.accessibilityRole === 'radio' && textOf(node) === guided.time.none)?.props.accessibilityState
    await typePhrase(tree, messages, language === 'en' ? 'Meditate' : 'Meditar')
    await press(tree, guided.mode.oneTime)
    expect(none()).toMatchObject({ checked: false })
    await press(tree, guided.time.none)
    expect(none()).toMatchObject({ checked: true })
    await press(tree, flow.continue)
    await press(tree, flow.back)
    expect(none()).toMatchObject({ checked: true })
    await press(tree, flow.continue)
    await press(tree, flow.create)
    expect(mocks.createHabit.mock.calls[0]?.[0]).not.toMatchObject({ dueTime: '08:00' })
  })

  it('fills the phrase and advances in one press of a starter', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await press(tree, flow.what.starterLabels.walk)
    expect(heading(tree)).toContain(flow.sentence.want)
  })

  it('reaches the reminder offer from the water starter with its 8:00 time', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await press(tree, flow.what.starterLabels.water)
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(summaryRow(tree, guided.summary.what)?.props.accessibilityLabel).toBe(changeLabel(guided.summary.what, language === 'en' ? 'Drink water' : 'Beber água'))
    expect(String(summaryRow(tree, guided.summary.time)?.props.accessibilityLabel)).toMatch(/8:00\sAM|08:00/)
    await press(tree, flow.create)
    expect(heading(tree)).toMatch(new RegExp(guided.remind.question.replace('{time}', '(7:45\\sAM|07:45)').replace('?', '\\?')))
    expect(hosts(tree).filter((node) => node.props.accessibilityRole === 'button').map((node) => node.props.accessibilityLabel ?? textOf(node))).toEqual(expect.arrayContaining([guided.remind.allow, flow.remind.deny]))
    expect(texts(tree)).not.toContain(flow.remind.noTimeTitle)
  })

  it('opens the step of a summary value and returns to the summary with the answer', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday' : 'Caminhar toda segunda')
    const timeRow = summaryRow(tree, guided.summary.time)!
    await TestRenderer.act(() => { (timeRow.props.onPress as () => void)() })
    expect(heading(tree)).toContain(guided.time.question)
    await press(tree, guided.time.none)
    expect(heading(tree)).toContain(flow.sentence.want)
    await press(tree, flow.continue)
    expect(heading(tree)!.replaceAll(/\s/g, '')).toContain(`,${flow.when.anyTime.replaceAll(/\s/g, '')}`)
  })

  const optionCards = (tree: TestTree) => hosts(tree).filter((node) => node.props.accessibilityRole === 'radio').map((node) => node.props.accessibilityLabel)
  const changePrefix = (part: string) => flow.sentence.change.replace('{part}', part).split('{value}')[0]!
  const summaryRow = (tree: TestTree, part: string) => hosts(tree).find((node) => node.props.accessibilityRole === 'button' && String(node.props.accessibilityLabel).startsWith(changePrefix(part)))
  const changeLabel = (part: string, value: string) => `${changePrefix(part)}${value.charAt(0).toLowerCase()}${value.slice(1)}`
  const radios = (tree: TestTree) => hosts(tree).filter((node) => node.props.accessibilityRole === 'radiogroup')

  it('asks the period beside the count, with one quick option for each period and no segmented control', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Meditate' : 'Meditar')
    await press(tree, guided.mode.flexible)
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(progress(tree)).toBe(messages.habits.flow.progress.replace('{position}', '3').replace('{total}', '6'))
    expect(optionCards(tree)).toEqual([flow.when.units.day, flow.when.units.week, flow.when.units.month, flow.when.units.year])
    expect(radios(tree), 'the periods are the one group of quick options').toHaveLength(1)
    await press(tree, flow.when.units.month)
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(radios(tree), 'the periods are the one group of quick options').toHaveLength(1)
    await press(tree, flow.when.quantityMore)
    await press(tree, flow.continue)
    expect(progress(tree)).toBe(messages.habits.flow.progress.replace('{position}', '4').replace('{total}', '6'))
    await press(tree, flow.continue)
    expect(heading(tree)).toContain(flow.sentence.want)
    await press(tree, flow.back)
    await press(tree, flow.back)
    expect(radios(tree).map((node) => node.props.accessibilityLabel)).toEqual([flow.when.frequencyUnitLabel])
  })

  it('opens the repeat from its sentence word, takes a new period there, and returns to the summary with the answer', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Meditate' : 'Meditar')
    await press(tree, guided.mode.interval)
    await press(tree, flow.when.units.week)
    await press(tree, flow.continue)
    await press(tree, flow.continue)
    expect(heading(tree)).toContain(flow.sentence.want)
    await TestRenderer.act(() => { (summaryRow(tree, guided.summary.mode)!.props.onPress as () => void)() })
    await press(tree, guided.mode.interval)
    await press(tree, flow.when.units.day)
    await press(tree, flow.continue)
    await press(tree, flow.continue)
    expect(heading(tree)).toContain(flow.sentence.want)
    await press(tree, flow.create)
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ frequencyUnit: 'Day', frequencyQuantity: 2 }))
  })

  it('has no period value on the summary of a habit with set days', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday' : 'Caminhar toda segunda')
    expect(radios(tree).map((node) => node.props.accessibilityLabel)).not.toContain(flow.when.frequencyUnitLabel)
  })

  it('shows the emoji as a summary value that opens the emoji picker, and saves the chosen emoji', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    expect(summaryRow(tree, guided.summary.what)?.props.accessibilityLabel).toBe(changeLabel(guided.summary.what, language === 'en' ? 'Walk' : 'Caminhar'))
    await press(tree, messages.habits.form.emojiOpenPicker)
    expect(texts(tree)).toContain(messages.habits.form.emojiPickerTitle)
    const option = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && String(node.props.accessibilityLabel).startsWith(`${messages.habits.form.emoji}: `))!
    const chosen = String(option.props.accessibilityLabel).slice(`${messages.habits.form.emoji}: `.length)
    await TestRenderer.act(async () => { (option.props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toContain(flow.sentence.want)
    await press(tree, flow.create)
    expect(mocks.createHabit).toHaveBeenCalledWith(expect.objectContaining({ emoji: chosen }))
  })

  it('keeps the typed habit on the summary after a failed create, offers retry, and opens no dialog', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    mocks.createHabit.mockRejectedValueOnce(new Error('offline'))
    const tree = await mount()
    const phrase = language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00'
    await typePhrase(tree, messages, phrase)
    await press(tree, flow.create)
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(texts(tree)).toContain(flow.createFailed)
    expect(hosts(tree).some((node) => node.props.testID === 'result-dialog')).toBe(false)
    expect(mocks.createHabit).toHaveBeenCalledWith(buildOnboardingHabitInput({ sentence: phrase, locale: language, emoji: '', reminderEnabled: false, schedule: buildOnboardingScheduleFromPhrase(phrase, language) }))
    await press(tree, flow.retry)
    expect(mocks.createHabit).toHaveBeenCalledTimes(2)
  })

  it('says on the summary that there is no connection', async () => {
    const connection = vi.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: false } as Awaited<ReturnType<typeof NetInfo.fetch>>)
    onTestFinished(() => { connection.mockRestore() })
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(texts(tree)).toContain(messages.habits.flow.orbit.offline)
  })

  it('saves only the created habit on a close after Create, and states a failed save on the step in view', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    const phrase = language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00'
    const created = buildOnboardingHabitInput({ sentence: phrase, locale: language, emoji: '', reminderEnabled: false, schedule: buildOnboardingScheduleFromPhrase(phrase, language, true) })
    const alerts = () => hosts(tree).filter((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert').map(textOf)
    await typePhrase(tree, messages, phrase)
    await press(tree, flow.create)
    await press(tree, flow.back)
    expect(heading(tree)).toContain(flow.sentence.want)
    const whatRow = summaryRow(tree, guided.summary.what)!
    await TestRenderer.act(() => { (whatRow.props.onPress as () => void)() })
    const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === plainTitle(guided.what.question))!
    await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)(language === 'en' ? 'Read every Friday at 07:00' : 'Ler toda sexta às 07:00') })
    mocks.updateHabit.mockRejectedValueOnce(new Error('offline'))

    await press(tree, flow.skip)

    expect(mocks.updateHabit).toHaveBeenCalledWith('habit-1', created)
    expect(heading(tree)).toBe(plainTitle(guided.what.question))
    expect(alerts()).toContain(flow.completionFailed)
    expect(hosts(tree).some((node) => node.props.testID === 'result-dialog')).toBe(false)

    await press(tree, flow.skip)

    expect(mocks.updateHabit).toHaveBeenLastCalledWith('habit-1', created)
    expect(alerts()).not.toContain(flow.completionFailed)
  })

  const openPhraseFromSummary = async (tree: TestTree) => {
    const whatRow = summaryRow(tree, guided.summary.what)!
    await TestRenderer.act(() => { (whatRow.props.onPress as () => void)() })
  }
  const editPhrase = async (tree: TestTree, phrase: string) => {
    const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === plainTitle(guided.what.question))!
    await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)(phrase) })
    await press(tree, flow.continue)
  }

  it('leaves the summary with one Back after the repeat changes to just once there', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    await TestRenderer.act(() => { (summaryRow(tree, guided.summary.mode)!.props.onPress as () => void)() })
    await press(tree, guided.mode.oneTime)
    expect(texts(tree)).toContain(flow.create)
    await press(tree, flow.back)
    expect(texts(tree)).not.toContain(flow.create)
  })

  it('returns to the summary when Continue follows a phrase edited from the summary', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    await openPhraseFromSummary(tree)
    expect(heading(tree)).toBe(plainTitle(guided.what.question))
    await editPhrase(tree, language === 'en' ? 'Read every Friday at 07:00' : 'Ler toda sexta às 07:00')
    expect(heading(tree)).toContain(flow.sentence.want)
    expect(summaryRow(tree, guided.summary.what)?.props.accessibilityLabel).toBe(changeLabel(guided.summary.what, language === 'en' ? 'Read' : 'Ler'))
  })

  it('asks the repeat question when the phrase edited from the summary gave no repeat', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    await openPhraseFromSummary(tree)
    await editPhrase(tree, language === 'en' ? 'Read a book' : 'Ler um livro')
    expect(heading(tree)).toContain(flow.sentence.modeQuestion)
  })

  it('goes back from a phrase edited from the summary to the summary, before Create and after Create then Back', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    await openPhraseFromSummary(tree)
    await press(tree, flow.back)
    expect(heading(tree)).toContain(flow.sentence.want)
    await press(tree, flow.create)
    await press(tree, flow.back)
    await openPhraseFromSummary(tree)
    await press(tree, flow.back)
    expect(heading(tree)).toContain(flow.sentence.want)
  })

  it.each([
    { name: 'the Pro plan, then opens Today', pro: true, isLive: true, action: flow.done.seeDay },
    { name: 'the free plan, then the Pro step', pro: false, isLive: true, action: flow.continue },
    { name: 'a person with no account, then the sign-in', pro: false, isLive: false, action: flow.done.signIn },
  ])('ends the first habit on the last screen with no dialog over it: $name', async ({ pro, isLive, action }) => {
    mocks.pro = pro
    mocks.isLive = isLive
    if (!isLive) mocks.createHabit.mockImplementation((input: Parameters<ReturnType<typeof useOnboardingDraftStore.getState>['bufferHabit']>[0]) => Promise.resolve({ id: String(useOnboardingDraftStore.getState().bufferHabit(input)) }))
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every Monday at 18:00' : 'Caminhar toda segunda às 18:00')
    await press(tree, flow.create)
    expect(texts(tree)).toContain(guided.remind.line)
    await press(tree, guided.remind.allow)
    expect(mocks.permission).toHaveBeenCalledTimes(1)
    expect(titles(tree)).toHaveLength(1)
    expect(hosts(tree).some((node) => node.props.testID === 'result-dialog-centre')).toBe(false)
    expect(mocks.completed).toHaveBeenCalledWith('onboarding', 3, false)
    await press(tree, action)
    expect(tree.root.findAll((node) => node.type === 'ProStep')).toHaveLength(!pro && isLive ? 1 : 0)
  })

  it('declines reminders with no permission request', async () => {
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await typePhrase(tree, messages, language === 'en' ? 'Walk every day at 18:00' : 'Caminhar todo dia às 18:00')
    await press(tree, flow.create)
    await press(tree, flow.remind.deny)
    expect(mocks.permission).not.toHaveBeenCalled()
    expect(texts(tree)).toContain(flow.done.remindersOffBody)
  })

  it('opens the login from the account link before sign-in', async () => {
    mocks.isLive = false
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount()
    await press(tree, flow.what.haveAccount)
    expect(mocks.replace).toHaveBeenCalledWith('/login')
  })
})

describe.each([false, true])('Android guided onboarding with reduced motion %s', (reducedMotion) => {
  it('keeps the same intro text and shows it still under reduced motion', async () => {
    mocks.reducedMotion = reducedMotion
    const tree = await mount()
    expect(texts(tree)).toContain(en.onboarding.flow.guided.intro.talk.body)
    expect(hosts(tree).find((node) => node.type === 'Modal')?.props.animationType).toBe(reducedMotion ? 'none' : 'fade')
  })
})

it('sends the suggestion the same body as the current flow', async () => {
  mocks.suggestionAvailable = true
  mocks.suggest.mockResolvedValue({ emoji: '🚶', frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'], dueTime: '07:00', isFlexible: false, flexibleTarget: null, subHabits: [], checklistItems: [] })
  useOnboardingDraftStore.setState({ introSeen: true })
  const tree = await mount()
  await typePhrase(tree, en, 'Walk')
  expect(mocks.suggest).toHaveBeenCalledWith({ title: 'Walk', language: 'en' })
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.want)
  const emojiControl = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === en.habits.form.emojiOpenPicker)!
  expect(visibleText(emojiControl)).toBe('🚶')
  expect(emojiControl.props.accessibilityHint).toBe(en.habits.form.proposedByAi)
})

function holdAnswer() {
  mocks.suggestionAvailable = true
  let resolveRead!: (value: unknown) => void
  let rejectRead!: (reason: Error) => void
  mocks.suggest.mockReturnValue(new Promise((resolve, reject) => { resolveRead = resolve; rejectRead = reject }))
  useOnboardingDraftStore.setState({ introSeen: true })
  return {
    release: (value: unknown) => TestRenderer.act(async () => { resolveRead(value); await Promise.resolve() }),
    reject: () => TestRenderer.act(async () => { rejectRead(new Error('offline')); await Promise.resolve() }),
  }
}
const walkAnswer = { emoji: '🚶', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], dueTime: null, isFlexible: false, flexibleTarget: null, subHabits: [], checklistItems: [] }

it('keeps the phrase step when the person edits the phrase while Orbit reads', async () => {
  const { release } = holdAnswer()
  const tree = await mount()
  await typePhrase(tree, en, 'Read')
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.modeQuestion)
  await press(tree, en.onboarding.flow.back)
  expect(heading(tree)).toBe(plainTitle(en.onboarding.flow.guided.what.question))
  const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === plainTitle(en.onboarding.flow.guided.what.question))!
  await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)('Walk') })
  await release({ ...walkAnswer, emoji: '📖' })
  expect(heading(tree)).toBe(plainTitle(en.onboarding.flow.guided.what.question))
})

it('moves on to the repeat question while Orbit reads and opens the summary when the answer arrives for an untouched person', async () => {
  const { release } = holdAnswer()
  const tree = await mount()
  await typePhrase(tree, en, 'Walk')
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.modeQuestion)
  expect(hosts(tree).find((node) => node.props.accessibilityRole === 'radio' && node.props.accessibilityLabel === en.onboarding.flow.guided.mode.flexible)).toBeDefined()
  await release(walkAnswer)
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.want)
})

it('stays on the repeat question without the reading status when the read fails, and takes the repeat the person chooses', async () => {
  const { reject } = holdAnswer()
  const tree = await mount()
  await typePhrase(tree, en, 'Walk')
  expect(hosts(tree).find((node) => node.props.testID === 'question-flow')?.props.accessibilityLabel).toBe(en.habits.flow.what.reading)
  await reject()
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.modeQuestion)
  expect(texts(tree)).not.toContain(en.habits.flow.what.reading)
  await press(tree, en.onboarding.flow.guided.mode.oneTime)
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.want)
})

it('keeps a repeat the person chose while Orbit reads, and takes the emoji of Orbit', async () => {
  const { release } = holdAnswer()
  const tree = await mount()
  await typePhrase(tree, en, 'Walk')
  await press(tree, en.onboarding.flow.guided.mode.flexible)
  await press(tree, en.onboarding.flow.when.units.week)
  await press(tree, en.onboarding.flow.when.quantityLess)
  await press(tree, en.onboarding.flow.continue)
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.want)
  await release(walkAnswer)
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.want)
  expect(heading(tree)).toContain('2 times a week')
  await press(tree, en.onboarding.flow.continue)
  expect(visibleText(hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === en.habits.form.emojiOpenPicker)!)).toBe('🚶')
  await press(tree, en.onboarding.flow.create)
  expect(heading(tree)).not.toBe(plainTitle(en.onboarding.flow.guided.summary.question))
})

it('shows the emoji of Orbit as proposed when the person chose a repeat while it read, and goes on to the reminder', async () => {
  const { release } = holdAnswer()
  const tree = await mount()
  await typePhrase(tree, en, 'Walk')
  await press(tree, en.onboarding.flow.guided.mode.oneTime)
  expect(heading(tree)).toContain(en.onboarding.flow.sentence.want)
  await release(walkAnswer)
  await press(tree, en.onboarding.flow.continue)
  const emojiControl = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === en.habits.form.emojiOpenPicker)!
  expect(visibleText(emojiControl)).toBe('🚶')
  expect(emojiControl.props.accessibilityHint).toBe(en.habits.form.proposedByAi)
  await press(tree, en.onboarding.flow.create)
  expect(hosts(tree).some((node) => node.props.accessibilityRole === 'button' && textOf(node) === en.onboarding.flow.guided.remind.allow)).toBe(true)
})

describe('the one steps window of the guided onboarding', () => {
  const stepsWindow = (tree: TestTree) => tree.root.findAll((node) => node.type === 'Modal' && node.props.transparent !== true)
  const doneTitle = en.onboarding.flow.done.skippedTitle

  async function skipFromFirstQuestion(tree: TestTree) {
    for (let screen = 0; screen < 3; screen += 1) await press(tree, en.onboarding.flow.continue)
    await press(tree, en.onboarding.flow.skip)
  }

  it.each(['ios', 'android'] as const)('on %s shows the done screen inside the steps window, with no dismissal and no second window', async (os) => {
    const platform = await import('react-native')
    platform.Platform.OS = os
    try {
      const tree = await mount()
      await skipFromFirstQuestion(tree)
      expect(titles(tree)).toContain(plainTitle(doneTitle))
      expect(stepsWindow(tree)).toHaveLength(1)
      expect(stepsWindow(tree)[0]!.props.visible).toBe(true)
    } finally {
      platform.Platform.OS = 'android'
    }
  })

  it('on iOS shows the Pro step inside the steps window after a push recovery', async () => {
    mocks.pro = false
    useOnboardingDraftStore.setState({ introSeen: true, habits: [{ title: 'Walk', dueTime: '18:00' }], pushPermissionGranted: true, pushRegistrationFailed: true })
    const platform = await import('react-native')
    platform.Platform.OS = 'ios'
    try {
      const tree = await mount()
      await press(tree, en.onboarding.flow.remind.continue)
      expect(tree.root.findAll((node) => node.type === 'ProStep')).toHaveLength(1)
      expect(stepsWindow(tree)).toHaveLength(1)
    } finally {
      platform.Platform.OS = 'android'
    }
  })
})

describe.each([{ language: 'en', messages: en }, { language: 'pt-BR', messages: ptBR }].flatMap((entry) => [true, false].map((guided) => ({ ...entry, guided }))))('a new signed-out Android start with a habit in the device draft, $language, guided $guided', ({ language, messages, guided }) => {
  const flow = messages.onboarding.flow
  const firstQuestion = guided ? flow.guided.what.question : flow.what.title
  let analytics: typeof import('@/lib/posthog')
  let sent: string[]
  beforeEach(async () => {
    // The "Walk" starter is due on Monday, Wednesday and Friday. Saturday 23:00 UTC is a Saturday or a Sunday in every zone from UTC-12 to UTC+14,
    // so the last screen is the saved plan in the zone that tools/mobile-saved-plan-weekday.test.mjs picks too.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T23:00:00Z') })
    mocks.language = language
    mocks.isLive = false
    analytics = await vi.importActual<typeof import('@/lib/posthog')>('@/lib/posthog')
    sent = []
    analytics.setPreAccountRelay({ step: (event) => sent.push(event.name), finish: () => undefined, close: () => undefined })
    mocks.completed.mockImplementation(analytics.captureGuidedFlowCompleted)
  })
  afterEach(() => { vi.useRealTimers(); analytics.setPreAccountRelay(null); mocks.completed.mockReset() })

  async function closeOnReminderQuestion() {
    mocks.createHabit.mockImplementation((input: Parameters<ReturnType<typeof useOnboardingDraftStore.getState>['bufferHabit']>[0]) => Promise.resolve({ id: String(useOnboardingDraftStore.getState().bufferHabit(input)), title: input.title }))
    useOnboardingDraftStore.setState({ introSeen: true })
    const tree = await mount(guided)
    const field = hosts(tree).find((node) => node.type === 'TextInput')!
    await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)(flow.what.starters.walk) })
    await press(tree, flow.continue)
    await press(tree, flow.create)
    await TestRenderer.act(() => { for (const open of trees.splice(0)) open.unmount() })
    useOnboardingDraftStore.setState({ introSeen: false })
  }

  it.each(['android', 'ios'] as const)('opens the saved plan on %s, and the draft keeps one habit', async (platform) => {
    await closeOnReminderQuestion()
    const [habit] = useOnboardingDraftStore.getState().habits
    Platform.OS = platform
    try {
      const tree = await mount(guided)
      expect(titles(tree)).toContain(plainTitle(flow.done.signedOutTitle))
      expect(texts(tree)).not.toContain(firstQuestion)
      expect(texts(tree)).not.toContain(flow.guided.intro.talk.title)
      expect(useUIStore.getState().openOverlayIds, 'a signed-out start is a route of its own, with no page behind it to hold still').toHaveLength(0)
      await press(tree, flow.done.signIn)
      expect(useOnboardingDraftStore.getState().habits).toHaveLength(1)
      expect(sent, 'a resumed start runs no questions').not.toContain('guided_flow_completed')
    } finally {
      Platform.OS = 'android'
    }
  })
})

it('waits for the device draft to rehydrate before it picks the first step of the signed-out route', async () => {
  mocks.isLive = false
  const habit = buildOnboardingHabitInput({ sentence: 'Walk every day at 18:00', locale: 'en', emoji: '', reminderEnabled: false, schedule: buildOnboardingScheduleFromPhrase('Walk every day at 18:00', 'en') })
  useOnboardingDraftStore.setState({ _hasHydrated: false })
  let tree!: TestTree
  await TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={new QueryClient()}><OverlayHost><OnboardingScreen /></OverlayHost></QueryClientProvider>) })
  trees.push(tree)
  expect(texts(tree)).toEqual([])
  await TestRenderer.act(() => { useOnboardingDraftStore.setState({ habits: [habit], _hasHydrated: true }) })
  expect(titles(tree)).toContain(plainTitle(en.onboarding.flow.done.title))
  expect(texts(tree)).not.toContain(en.onboarding.flow.what.title)
})
