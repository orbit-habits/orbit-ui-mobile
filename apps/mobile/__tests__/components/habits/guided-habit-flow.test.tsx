import { useState, type ReactNode } from 'react'
import { AccessibilityInfo, StyleSheet, Text } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactTestInstance } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { plainTitle, buildCreateHabitRequest, buildEmptyHabitFormValues, buildUpdateHabitRequest } from '@orbit/shared/utils'
import { i18n } from '@/lib/i18n'
import '@/stores/auth-store'
import { __focusHost, __getFocusedNativeTag, __getNativeHost, __setTouchMode, __setWindowDimensions } from '@/test-mocks/react-native'
import { __nextTask } from '@/__tests__/support/focus-event'
import { press, renderNavigation } from '../ui/navigation-render'

const state = vi.hoisted(() => ({
  helpers: null as ReturnType<typeof useHabitForm> | null, read: vi.fn(), interpret: vi.fn(), online: true, pro: true, goalToggle: vi.fn(), upgrade: vi.fn(), messagesUsed: 0, timeZone: 'UTC', profileLoaded: true, reducedMotion: false, reminderTimes: [] as number[],
  templates: [{ id: 'template-1', name: 'Manhã', items: ['Separar roupa'] }],
}))

vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => state.reducedMotion }))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n: { language: i18n.language } }),
}))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: !state.profileLoaded ? undefined : { timeZone: state.timeZone, uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: state.messagesUsed, aiMessagesLimit: 5 } }),
  useHasProAccess: () => state.pro,
}))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: state.online }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }) }))
vi.mock('@/hooks/use-reminder-permission', () => ({ useReminderPermission: (_enabled: boolean, onToggle: () => void) => ({ toggleReminder: onToggle, showNotice: true }) }))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn(), captureGuidedFlowCompleted: vi.fn() }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: state.templates, isLoading: false, isError: false, refetch: vi.fn() }),
  useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/habits/use-linkable-goals', async () => {
  const { createMockGoal } = await import('@orbit/shared/__tests__/factories')
  return { useLinkableGoals: () => ({ data: [createMockGoal({ id: 'goal-1', title: 'Correr 5 km', progressPercentage: 40 })], isSuccess: true, isLoading: false, isError: false, refetch: vi.fn() }) }
})
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))
vi.mock('@/hooks/use-tags', () => ({
  useTags: () => ({ tags: [{ id: 'tag-1', name: 'Saúde', color: '#7c3aed' }] }),
  useCreateTag: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateTag: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeleteTag: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useSuggestTags: () => ({ isPending: false, mutateAsync: vi.fn() }),
}))
vi.mock('@/hooks/use-habit-queries', () => ({ useHabits: () => ({ data: undefined }) }))
vi.mock('@/hooks/use-astra-allowance-copy', () => ({ useAstraAllowanceCopy: () => (key: string) => key }))

const submit = vi.fn()
const close = vi.fn()
const helpers = () => state.helpers!
let queryClient: QueryClient

interface HarnessProps {
  mode?: 'create' | 'edit'; saveError?: string | null; lockedGeneral?: boolean | null; initial?: Record<string, unknown>; parentField?: ReactNode; subHabits?: boolean
  goalIds?: string[]; subHabitTitles?: string[]; parentValue?: string; linkedGoals?: { id: string; title: string }[]; onSuggestSetup?: GuidedHabitFields['onSuggestSetup']
}

function Harness({ mode = 'create', saveError = null, lockedGeneral = null, initial = {}, parentField, subHabits = true, goalIds = [], subHabitTitles, parentValue, linkedGoals, onSuggestSetup }: Readonly<HarnessProps>) {
  const formHelpers = useHabitForm({ initialData: { dueDate: '', ...initial } })
  const tags = useTagSelection()
  const [reminderTimes, setReminderTimes] = useState([0, 15])
  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  state.helpers = formHelpers
  state.reminderTimes = reminderTimes
  const fields: GuidedHabitFields = {
    tags, selectedGoalIds: goalIds, atGoalLimit: false, onToggleGoal: state.goalToggle, reminderTimes, onReminderTimesChange: setReminderTimes, onUpgrade: state.upgrade, pendingChecklistItem, onPendingChecklistItemChange: setPendingChecklistItem,
    parentField, children: subHabits ? () => <Text>sub-habit-editor</Text> : undefined, subHabitTitles, parentValue, linkedGoals, onSuggestSetup,
  }
  return (
    <QueryClientProvider client={queryClient}>
      <GuidedHabitFlow mode={mode} formHelpers={formHelpers} fields={fields} lockedGeneral={lockedGeneral} fromConversation={false} pending={false}
        saveError={saveError} createLabel="Criar tarefa" onSubmit={submit} onClose={close} />
    </QueryClientProvider>
  )
}

type Tree = ReturnType<typeof renderNavigation>
const flowCopy = () => (i18n.language === 'en' ? en : ptBR).habits.flow
const copy = () => (i18n.language === 'en' ? en : ptBR)
const matches = (label: string | undefined, name: string | RegExp) => (typeof name === 'string' ? label === name || (label ?? '').startsWith(`${name}, `) : name.test(label ?? ''))
const control = (tree: Tree, name: string | RegExp) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && matches(node.props.accessibilityLabel ?? (node.props.testID?.startsWith('button-') ? textIn(node) : undefined), name))
const heading = (tree: Tree) => {
  const title = tree.hosts().find((node) => node.props.accessibilityRole === 'header' && typeof node.props.accessibilityLabel === 'string')
  if (title) return title.props.accessibilityLabel as string
  const asked = tree.hosts().find((node) => (node.props as { accessibilityLiveRegion?: string }).accessibilityLiveRegion === 'polite' && typeof node.props.children === 'string')
  return (asked?.props.children as string | undefined) ?? ''
}
const whatTitle = () => plainTitle(copy().habits.sentence.title)
const atSummary = (tree: Tree) => heading(tree) === '' && tree.hosts().some((node) => node.props.testID === 'button-primary-sm' && typeof node.props.onPress === 'function')
type Part = 'what' | 'type' | 'when' | 'time' | 'duration' | 'remind' | 'slip'
const partOf = (host: unknown): string | undefined => {
  for (let at = host as ReactTestInstance | null; at; at = at.parent) {
    const key = (at as unknown as { _currentFiber(): { key: string | null } })._currentFiber().key
    const id = key?.match(/\$([\w=]+)-\d+$/)?.[1]
    if (id) return id.replace('=2', ':')
  }
  return undefined
}
const partWord = (tree: Tree, part: Part) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && String(node.props.accessibilityLabel).startsWith(copy().habits.sentence.change.split('{')[0]!) && partOf(node) === part)
const openPart = (tree: Tree) => { const word = tree.hosts().find((node) => (node.props.accessibilityState as { expanded?: boolean } | undefined)?.expanded === true && typeof node.props.onPress === 'function'); return word ? partOf(word) : undefined }
const asks = (tree: Tree, part: Part, question: string) => heading(tree) === question || openPart(tree) === part
async function tapPart(tree: Tree, part: Part) {
  const target = partWord(tree, part)
  if (!target) throw new Error(`no word for ${part}; heading "${heading(tree)}"; found: ${presses(tree)}`)
  await act(async () => { press(target); await Promise.resolve(); await Promise.resolve() })
}
const progress = (tree: Tree) => tree.hosts().find((node) => /^(Passo|Step) \d (de|of) \d$/.test(node.props.accessibilityLabel ?? ''))?.props.accessibilityLabel
const summaryRow = (tree: Tree, label: string) => tree.hosts().find((node) => (node.props.accessibilityLabel ?? '').startsWith(`${label}, `))
const selectedWhenOptions = (tree: Tree) => Object.values(flowCopy().when).filter((label) => typeof label === 'string' && control(tree, label)?.props.accessibilityState?.checked === true)
const proposedMarks = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityLabel === copy().habits.detail.proposed).length
const hasText = (tree: Tree, text: string) => tree.hosts().some((node) => node.props.children === text)
function textIn(node: unknown): string {
  const hosts = (node as { findAll: (predicate: (child: { type: unknown }) => boolean) => { props: { children?: unknown } }[] }).findAll((child) => child.type === 'Text')
  return hosts.map((host) => host.props.children).filter((value): value is string => typeof value === 'string').join('')
}
const dateFieldValue = (tree: Tree) => (tree.hosts().find((node) => node.props.testID === 'date-picker')?.props as { value?: string } | undefined)?.value
const presses = (tree: Tree) => tree.hosts().filter((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel).map((node) => node.props.accessibilityLabel).join(' | ')
const showing = (tree: Tree, question: string) => heading(tree) === question || tree.hosts().some((node) => node.props.accessibilityLabel === question && !String(node.props.accessibilityLabel).startsWith('Change'))
const answersOf = (tree: Tree) => tree.hosts().filter((node) => ['radio', 'checkbox'].includes(String(node.props.accessibilityRole)) && typeof node.props.onPress === 'function')
const MORE_NAMES = { description: () => copy().habits.form.description, checklist: () => copy().habits.form.checklist, subHabits: () => copy().habits.detail.inside, avoid: () => copy().habits.form.avoidGroup, tags: () => copy().habits.form.tags, goals: () => copy().habits.form.goals, endDate: () => copy().habits.form.ending, parent: () => flowCopy().optional.parentRow } as const
const moreRow = (id: keyof typeof MORE_NAMES) => new RegExp(`^${MORE_NAMES[id]().replace(/[?+.]/g, '\\$&')}(,|$)`)
async function remind(tree: Tree) {
  await tap(tree, copy().habits.sentence.atTime)
  await primary(tree)
}
const openReminder = async (tree: Tree) => { await tap(tree, flowCopy().more); await tap(tree, flowCopy().summary.reminder) }
const STORED = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' } as const
async function tap(tree: Tree, name: string | RegExp) {
  const target = control(tree, name)
  if (!target) throw new Error(`no control named ${String(name)}; heading "${heading(tree)}"; found: ${presses(tree)}`)
  await act(async () => { press(target); await Promise.resolve(); await Promise.resolve() })
}
async function type(tree: Tree, label: string, text: string) {
  const input = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === label)
  if (!input) throw new Error(`no field named ${label}`)
  await act(async () => { (input.props as unknown as { onChangeText: (value: string) => void }).onChangeText(text); await Promise.resolve() })
}
async function submitField(tree: Tree, label: string) {
  const input = tree.hosts().find((node) => (node.props as { onSubmitEditing?: unknown }).onSubmitEditing && node.props.accessibilityLabel === label)
  if (!input) throw new Error(`no field named ${label}`)
  await act(async () => { (input.props as unknown as { onSubmitEditing: () => void }).onSubmitEditing(); await Promise.resolve() })
}
async function primary(tree: Tree) {
  const action = tree.hosts().find((node) => node.props.testID === 'button-primary-sm' && typeof node.props.onPress === 'function')
  if (!action) throw new Error('no primary action')
  await act(async () => { press(action); await Promise.resolve(); await Promise.resolve() })
}
async function phrase(tree: Tree, text: string) {
  await type(tree, flowCopy().what.label, text)
  await primary(tree)
}

const UNREAD_PHRASE = { read: false, emoji: null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }
const DAILY_AT_SEVEN = { read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] }
function deferredRead() {
  let arrive!: (response: typeof DAILY_AT_SEVEN | null) => void
  state.read.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve }))
  return { arrive: (response: typeof DAILY_AT_SEVEN | null) => arrive(response) }
}
function stubApi() {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (path === API.habits.readPhrase) return Response.json((await state.read(body)) ?? UNREAD_PHRASE)
    if (path !== API.habits.interpretDate) throw new Error(`Unexpected request: ${path}`)
    try { return Response.json(await state.interpret(body)) }
    catch (error) {
      if (error instanceof Error && 'errorCode' in error && typeof error.errorCode === 'string') {
        return Response.json({ error: error.message, errorCode: error.errorCode }, { status: 429 })
      }
      throw error
    }
  })
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  state.read.mockReset().mockResolvedValue(null)
  state.interpret.mockReset().mockResolvedValue({ date: null, referenceDate: '2026-11-13' })
  state.online = true
  state.pro = true
  state.messagesUsed = 0
  state.timeZone = 'UTC'
  state.profileLoaded = true
  state.goalToggle.mockReset()
  state.upgrade.mockReset()
  state.templates = [{ id: 'template-1', name: 'Manhã', items: ['Separar roupa'] }]
  submit.mockReset()
  close.mockReset()
  stubApi()
  vi.useFakeTimers({ now: new Date('2026-11-13T12:00:00Z'), toFake: ['Date'] })
})
afterEach(() => { queryClient.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); state.reducedMotion = false })

describe.each([
  ['pt-BR', false], ['en', false], ['pt-BR', true], ['en', true],
] as const)('the guided create flow on Android in %s, reduced motion %s', (locale, reducedMotion) => {
  beforeEach(async () => { await i18n.changeLanguage(locale); state.reducedMotion = reducedMotion })

  it('asks the question in the words of the person and names the progress', () => {
    const tree = renderNavigation(<Harness />)
    expect(heading(tree)).toBe(whatTitle())
    expect(progress(tree)).toMatch(/ 1 (de|of) \d$/)
    tree.unmount()
  })

  it('scenario 1: answers a task with a date, a time and a reminder and creates once', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    await tap(tree, flowCopy().when.tomorrow)
    await tap(tree, '08:00')
    await remind(tree)
    expect(atSummary(tree)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true })
    await primary(tree)
    expect(submit).toHaveBeenCalledWith({ stepCount: 5, usedAiRead: false })
    tree.unmount()
  })

  it('scenario 2: keeps an undated task in General and asks no time', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'tidy the garage' : 'arrumar a garagem')
    await tap(tree, flowCopy().when.noDate)
    expect(helpers().isGeneral).toBe(true)
    expect(atSummary(tree)).toBe(true)
    tree.unmount()
  })

  it('scenario 3: reaches the reminder and then the summary from one phrase that holds the repeat and the time', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    expect(progress(tree)).toMatch(/ 4 (de|of) 5$/)
    await remind(tree)
    expect(atSummary(tree)).toBe(true)
    expect(state.read).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('scenario 4: sets a count habit in the repeat step and corrects it with the stepper', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'gym 3 times a week' : 'academia 3 vezes por semana')
    await tap(tree, flowCopy().time.none)
    await tapPart(tree, 'when')
    expect(asks(tree, 'when', flowCopy().repeat.question)).toBe(true)
    const before = helpers().form.getValues('frequencyQuantity') ?? 0
    await tap(tree, copy().habits.form.moreOften)
    expect(helpers().form.getValues('frequencyQuantity')).toBe(before + 1)
    tree.unmount()
  })

  it('scenario 4b: opens a daily habit on its days, picks a day and repeats it every two weeks', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={STORED} />)
    await tapPart(tree, 'when')
    expect(hasText(tree, copy().habits.form.habitStartDate)).toBe(true)
    await tap(tree, i18n.language === 'en' ? 'Sunday' : 'Domingo')
    expect(helpers().form.getValues('days')).toHaveLength(6)
    await tap(tree, copy().habits.form.repeatMore)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, isFlexible: false, intervalWeeks: 2 })
    tree.unmount()
  })

  it('scenario 4c: counts days between repeats, then goes back to the days', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={{ ...STORED, days: ['Monday'], intervalWeeks: 2 }} />)
    await tapPart(tree, 'when')
    await tap(tree, copy().habits.form.every)
    await tap(tree, copy().habits.form.moreOften)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 2, isFlexible: false, days: [], intervalWeeks: 1 })
    await tap(tree, flowCopy().repeat.everyN)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, isFlexible: false })
    await tap(tree, flowCopy().repeat.timesIn)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 3, isFlexible: true })
    tree.unmount()
  })

  it('scenario 4d: keeps the month of a count habit when the person raises the count', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={{ ...STORED, isFlexible: true, frequencyUnit: 'Month', frequencyQuantity: 3 }} />)
    await tapPart(tree, 'when')
    await tap(tree, copy().habits.form.moreOften)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Month', frequencyQuantity: 4, isFlexible: true })
    tree.unmount()
  })

  it('scenario 4e: types the count of a repeat', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={{ ...STORED, frequencyQuantity: 2 }} />)
    await tapPart(tree, 'when')
    await type(tree, copy().habits.form.frequency, '90')
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 90, isFlexible: false })
    await type(tree, copy().habits.form.frequency, '')
    expect(helpers().form.getValues('frequencyQuantity')).toBe(90)
    tree.unmount()
  })

  it('scenario 4e2: shows the count that is saved after the kind of repeat changes', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={{ ...STORED, isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3 }} />)
    await tapPart(tree, 'when')
    await type(tree, copy().onboarding.flow.guided.quantity.question, '5')
    await tap(tree, copy().habits.form.every)
    expect(helpers().form.getValues()).toMatchObject({ frequencyQuantity: 1, isFlexible: false })
    expect(tree.hosts().map((node) => node.props as { onChangeText?: unknown; value?: string }).find((props) => props.onChangeText)?.value).toBe('1')
    tree.unmount()
  })

  it('scenario 4f: Orbit fills the repeat, over the days the person chose before, and the line states the cost', async () => {
    const suggest = vi.fn(() => {
      for (const [field, value] of [['frequencyUnit', 'Week'], ['frequencyQuantity', 3], ['isFlexible', true]] as const) helpers().form.setValue(field, value)
      return { setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 }
    })
    const tree = renderNavigation(<Harness mode="edit" initial={{ ...STORED, days: ['Monday'] }} onSuggestSetup={suggest} />)
    await tapPart(tree, 'when')
    expect(hasText(tree, 'habits.form.askAstraCost')).toBe(true)
    await tap(tree, copy().habits.form.askAstra)
    expect(suggest).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(hasText(tree, copy().onboarding.flow.guided.quantity.question) || control(tree, copy().habits.form.moreOften) !== undefined).toBe(true))
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 3, isFlexible: true })
    tree.unmount()
  })

  it('scenario 4g: offers no suggestion of the repeat with no message left', async () => {
    state.messagesUsed = 5
    const tree = renderNavigation(<Harness mode="edit" initial={STORED} onSuggestSetup={vi.fn()} />)
    await tapPart(tree, 'when')
    expect(control(tree, copy().habits.form.askAstra)).toBeUndefined()
    expect(hasText(tree, 'habits.form.localReadLimit')).toBe(true)
    tree.unmount()
  })

  it('asks for the habit before it suggests an emoji', async () => {
    const tree = renderNavigation(<Harness />)
    await tap(tree, copy().habits.form.emojiSuggest)
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().what.hint))).toBe(true)
    expect(state.read).not.toHaveBeenCalled()
    tree.unmount()
  })

  it.each(['failed', 'empty'] as const)('tells the person when Orbit gives no emoji, %s', async (why) => {
    if (why === 'failed') state.read.mockRejectedValue(new Error('The server is not available.'))
    const tree = renderNavigation(<Harness />)
    await type(tree, flowCopy().what.label, 'gym')
    await tap(tree, copy().habits.form.emojiSuggest)
    await vi.waitFor(() => expect(hasText(tree, why === 'failed' ? copy().habits.form.aiSuggestError : copy().habits.form.aiSuggestEmpty)).toBe(true))
    tree.unmount()
  })

  it('scenario 6: keeps unreadable words open, refuses a past day and reads a day in words', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().when.unresolved))).toBe(true)
    await type(tree, flowCopy().when.freeLabel, '2026-11-01')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().when.past))).toBe(true)
    await type(tree, flowCopy().when.freeLabel, locale === 'en' ? 'the 20th' : 'dia 20')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(helpers().form.getValues('dueDate')).toBe('2026-11-20')
    tree.unmount()
  })

  it('scenario 6c: asks Orbit for a day the device cannot read and answers the question with it', async () => {
    state.interpret.mockResolvedValue({ date: '2026-11-25', referenceDate: '2026-11-13' })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(state.interpret).toHaveBeenCalledExactlyOnceWith({ phrase: 'quando der vontade', language: locale })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '2026-11-25' })
    expect(heading(tree)).not.toBe(flowCopy().when.question)
    tree.unmount()
  })

  it.each(['an option', 'the calendar'])('scenario 6b: drops the unreadable words and their line once the person answers with %s', async (control) => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(tree, flowCopy().when.freeLabel)
    if (control === 'an option') await tap(tree, flowCopy().when.tomorrow)
    else {
      await tap(tree, copy().nav.calendar)
      const picker = tree.hosts().find((node) => node.props.testID === 'date-picker')!
      await act(async () => { (picker.props as unknown as { onChangeText: (value: string) => void }).onChangeText('2026-11-20'); await Promise.resolve() })
      expect(helpers().form.getValues('dueDate')).toBe('2026-11-20')
    }
    await tap(tree, flowCopy().back)
    expect((tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === flowCopy().when.freeLabel)?.props as { value?: string }).value).toBe('')
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().when.unresolved))).toBe(false)
    tree.unmount()
  })

  it('scenario 6d: keeps the question open with the unresolved line when Orbit finds no day, and asks nothing while it cannot read', async () => {
    const unresolved = (tree: Tree) => tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().when.unresolved))
    for (const cannotRead of [() => { state.online = false }, () => { state.messagesUsed = 5 }]) {
      state.interpret.mockClear()
      state.online = true
      state.messagesUsed = 0
      cannotRead()
      const tree = renderNavigation(<Harness />)
      await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
      await type(tree, flowCopy().when.freeLabel, 'quando der vontade')
      await submitField(tree, flowCopy().when.freeLabel)
      expect(state.interpret).not.toHaveBeenCalled()
      expect(unresolved(tree)).toBe(true)
      tree.unmount()
    }
    state.online = true
    state.messagesUsed = 0
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(state.interpret).toHaveBeenCalledOnce()
    expect(unresolved(tree)).toBe(true)
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    tree.unmount()
  })

  it('scenario 6e: states the budget line when the daily budget of Orbit is spent', async () => {
    state.interpret.mockRejectedValue(Object.assign(new Error('budget'), { errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }))
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(tree, flowCopy().when.freeLabel)
    const budget = (i18n.language === 'en' ? en : ptBR).habits.form.dateBudgetReached
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(budget))).toBe(true)
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    tree.unmount()
  })

  it('scenario 6b: shows the next weekday under the typed words as the person types, before Continue, and changes the form only on Continue', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, locale === 'en' ? 'friday' : 'sexta')
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(locale === 'en' ? 'Friday, November 20' : 'sexta-feira, 20 de novembro'))).toBe(true)
    expect(dateFieldValue(tree)).toBeUndefined()
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '' })
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    await type(tree, flowCopy().when.freeLabel, locale === 'en' ? 'every friday' : 'toda sexta')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(helpers().form.getValues('itemType')).toBe('habit')
    tree.unmount()
  })

  it('scenario 7: skips the date question under a General parent and shows the lock', async () => {
    const tree = renderNavigation(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(tree, locale === 'en' ? 'pack the bag' : 'arrumar a mala')
    expect(atSummary(tree)).toBe(true)
    const whenWord = partWord(tree, 'when')
    expect(whenWord?.props).toMatchObject({ disabled: true, accessibilityLabel: `${copy().habits.sentence.change.replace('{text}', copy().habits.sentence.noDate)}, ${copy().common.locked}`, accessibilityState: { expanded: false, disabled: true } })
    tree.unmount()
  })

  it.each([['t', 'task'], ['Beber dois litros de água antes do almoço', 'habit']] as const)('renders the summary %s as one sentence with a word for each answer, a way to more options and no mono values', (title, itemType) => {
    const task = itemType === 'task'
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title, itemType, frequencyUnit: task ? null : 'Day', frequencyQuantity: task ? null : 1, dueDate: '2026-11-14', dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true }} />)
    expect(atSummary(tree)).toBe(true)
    expect(tree.hosts().some((node) => node.props.testID === 'question-row')).toBe(false)
    const words = (['what', 'when', 'time', 'duration', 'remind'] as const).map((part) => partWord(tree, part)?.props.accessibilityLabel)
    expect(words.every((label) => typeof label === 'string' && label.length > 0)).toBe(true)
    expect(words[0]).toBe(copy().habits.sentence.change.replace('{text}', title.charAt(0).toLocaleLowerCase(i18n.language) + title.slice(1)))
    expect(String(words[2])).toContain('08:00')
    expect(partWord(tree, 'type')).toBeUndefined()
    expect(control(tree, flowCopy().more)).toBeDefined()
    const fonts = tree.hosts().filter((node) => node.type === 'Text').map((node) => String((StyleSheet.flatten(node.props.style) as { fontFamily?: string } | undefined)?.fontFamily ?? ''))
    expect(fonts.filter((font) => /mono/i.test(font))).toEqual([])
    tree.unmount()
  })

  describe('the press on the summary', () => {
    type Words = ReturnType<typeof flowCopy>
    const dated = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true }
    const renderSummary = () => renderNavigation(<Harness mode="edit" subHabits={false} initial={dated} />)

    it.each([
      ['when', 'when', (m: Words) => m.repeat.question, (m: Words) => m.continue],
      ['time', 'time', (m: Words) => m.time.question, (m: Words) => m.time.none],
      ['duration', 'duration', (m: Words) => m.duration.question, (m: Words) => m.duration.none],
      ['reminder', 'remind', (m: Words) => m.reminderKind.question, (m: Words) => m.reminder.no],
    ] as const)('opens the step of the %s word and returns to the summary after the answer', async (_name, part, question, answer) => {
      const tree = renderSummary()
      await tapPart(tree, part)
      expect(asks(tree, part, question(flowCopy()))).toBe(true)
      if (part === 'when') await primary(tree)
      else await tap(tree, answer(flowCopy()))
      if (part === 'duration') await primary(tree)
      expect(atSummary(tree)).toBe(true)
      tree.unmount()
    })

    it('opens the type step from the more options, and returns to them after the answer', async () => {
      const tree = renderSummary()
      await tap(tree, flowCopy().more)
      await tap(tree, flowCopy().summary.type)
      expect(showing(tree, flowCopy().type.question) || openPart(tree) === 'type' || tree.hosts().some((node) => node.props.accessibilityRole === 'radiogroup')).toBe(true)
      await tap(tree, new RegExp(`^${copy().habits.form.typeTask}`))
      expect(helpers().form.getValues('itemType')).toBe('task')
      expect(atSummary(tree) || showing(tree, flowCopy().more)).toBe(true)
      tree.unmount()
    })

    it('opens the what step from the title and the more options from the link', async () => {
      const tree = renderSummary()
      await tapPart(tree, 'what')
      expect(asks(tree, 'what', whatTitle())).toBe(true)
      await tap(tree, flowCopy().back)
      expect(atSummary(tree)).toBe(true)
      await tap(tree, flowCopy().more)
      expect(showing(tree, flowCopy().more)).toBe(true)
      tree.unmount()
    })

    it('opens no step from the locked When chip', () => {
      const tree = renderNavigation(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task', title: 'Arrumar a mala' }} mode="edit" subHabits={false} />)
      const locked = partWord(tree, 'when')
      expect(locked?.props).toMatchObject({ disabled: true })
      expect(String(locked?.props.accessibilityLabel).endsWith(copy().common.locked)).toBe(true)
      press(locked!)
      expect(atSummary(tree)).toBe(true)
      tree.unmount()
    })
  })

  it('scenario 2: offers no time and no length on the summary after the answer no date', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'tidy the garage' : 'arrumar a garagem')
    await tap(tree, flowCopy().when.noDate)
    expect(atSummary(tree)).toBe(true)
    expect(summaryRow(tree, flowCopy().summary.time)).toBeUndefined()
    expect(summaryRow(tree, flowCopy().summary.duration)).toBeUndefined()
    tree.unmount()
  })

  it('scenario 7: offers no time on the summary under a General parent', async () => {
    const tree = renderNavigation(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(tree, locale === 'en' ? 'pack the bag' : 'arrumar a mala')
    expect(atSummary(tree)).toBe(true)
    expect(summaryRow(tree, flowCopy().summary.time)).toBeUndefined()
    tree.unmount()
  })

  it('scenario 11: closes from step 1 and keeps the back slot empty there', async () => {
    const tree = renderNavigation(<Harness />)
    expect(control(tree, flowCopy().back)).toBeUndefined()
    await tap(tree, flowCopy().close)
    expect(close).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('scenario 12: resets the answers that an edited phrase covers and keeps the others', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    await tap(tree, flowCopy().when.today)
    await tap(tree, flowCopy().back)
    await tap(tree, flowCopy().back)
    await phrase(tree, locale === 'en' ? 'call John at 9' : 'ligar para o João às 9')
    expect(helpers().form.getValues('dueTime')).toBe('09:00')
    expect(heading(tree)).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    tree.unmount()
  })

  it('scenario 13: keeps the summary with the server message and opens the step of a field error', async () => {
    const tree = renderNavigation(<Harness saveError="Servidor indisponível" />)
    await phrase(tree, locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    await tap(tree, flowCopy().reminder.no)
    expect(hasText(tree, 'Servidor indisponível')).toBe(true)
    await act(async () => { helpers().reportBackendErrors({ status: 400, data: { errors: { Title: ['Too long'] } } }); await Promise.resolve() })
    expect(heading(tree)).toBe(whatTitle())
    tree.unmount()
  })

  it('scenario 14: asks the remaining questions with no error after a miss and a failed call, and reads one phrase once', async () => {
    state.read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    await tap(tree, flowCopy().back)
    await primary(tree)
    expect(state.read).toHaveBeenCalledTimes(1)
    await tap(tree, flowCopy().back)
    await phrase(tree, locale === 'en' ? 'water the big plants' : 'regar as plantas grandes')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    expect(state.read).toHaveBeenCalledTimes(2)
    tree.unmount()
  })

  it('sets accessibility focus once on each step change, a return to the first step included', async () => {
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
    const tree = renderNavigation(<Harness />)
    expect(focus).not.toHaveBeenCalled()
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    await __nextTask()
    expect(focus).toHaveBeenCalledTimes(1)
    await tap(tree, flowCopy().back)
    expect(heading(tree)).toBe(whatTitle())
    await __nextTask()
    expect(focus).toHaveBeenCalledTimes(2)
    tree.unmount()
    focus.mockRestore()
  })

  it('scenario 14: opens the When at once while the free read runs, and the late read marks its proposal with no change of step', async () => {
    const read = deferredRead()
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(state.read).toHaveBeenCalledTimes(1)
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    const everyDay = control(tree, flowCopy().when.everyDay)
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00' })
    expect(control(tree, flowCopy().when.everyDay)).toBe(everyDay)
    expect(everyDay?.props.accessibilityState).toMatchObject({ checked: true })
    tree.unmount()
  })

  it('scenario 14: keeps a time that the person started to set when a late read proposes another time', async () => {
    const read = deferredRead()
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    await tap(tree, flowCopy().when.everyDay)
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    const ruler = tree.hosts().find((node) => node.props.accessibilityLabel === copy().habits.sentence.hourLabel)!
    await act(async () => { (ruler.props as unknown as { onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => void }).onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }); await Promise.resolve() })
    const chosen = helpers().form.getValues('dueTime')
    expect(chosen).toBeTruthy()
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues('dueTime')).toBe(chosen)
    expect(chosen).not.toBe('07:00')
    tree.unmount()
  })

  it('scenario 14: drops a read that arrives after the person changed the phrase', async () => {
    const read = deferredRead()
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    await tap(tree, flowCopy().back)
    await type(tree, flowCopy().what.label, locale === 'en' ? 'call John' : 'ligar para o João')
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toBe(whatTitle())
    expect(helpers().form.getValues('itemType')).not.toBe('habit')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
    expect(helpers().form.getValues('dueTime') ?? '').toBe('')
    tree.unmount()
  })

  it('scenario 14: keeps the open step when a read arrives after a server error opened another step', async () => {
    const read = deferredRead()
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    await act(async () => { helpers().reportBackendErrors({ status: 400, data: { errors: { Description: ['Too long'] } } }); await Promise.resolve() })
    const leftTo = heading(tree)
    expect(leftTo).not.toBe(flowCopy().what.question)
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toBe(leftTo)
    tree.unmount()
  })

  it('scenario 14: asks the When and the time with the free read proposed on each, keeps both with one press, and keeps a deliberate task on a later read', async () => {
    state.read.mockResolvedValue({ read: true, emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    expect(control(tree, flowCopy().when.everyDay)?.props.accessibilityState).toMatchObject({ checked: true })
    await primary(tree)
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues('dueTime')).toBe('07:00')
    expect((tree.hosts().find((node) => node.props.accessibilityLabel === copy().habits.sentence.hourLabel)?.props as { accessibilityValue?: unknown } | undefined)?.accessibilityValue).toMatchObject({ text: '07:00' })
    await primary(tree)
    expect(heading(tree)).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    await tap(tree, flowCopy().reminder.no)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00', emoji: '🪴' })
    await tap(tree, flowCopy().more)
    await tap(tree, flowCopy().summary.type)
    await tap(tree, new RegExp(`^${copy().habits.form.typeTask}`))
    await tapPart(tree, 'what')
    await primary(tree)
    expect(helpers().form.getValues('itemType')).toBe('task')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
    tree.unmount()
  })

  it('scenario 14: opens the When with a guessed month repeat in the free path, and keeps it with one press', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    expect(selectedWhenOptions(tree)).toEqual([])
    const free = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === flowCopy().when.freeLabel)
    expect((free?.props as { value?: string } | undefined)?.value).toContain(locale === 'en' ? 'every month' : 'todo mês')
    expect(proposedMarks(tree)).toBeGreaterThan(0)
    await primary(tree)
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Month' })
    tree.unmount()
  })

  it('keeps the words field and the time field mounted and focused with all typed letters when changing a proposal', async () => {
    const typeFocused = async (word: string) => {
      let current = ''
      for (const letter of word) {
        const tag = __getFocusedNativeTag()
        const host = tag === null ? undefined : __getNativeHost(tag)
        const onChangeText = host?.props.onChangeText as ((value: string) => void) | undefined
        if (!onChangeText) break
        current += letter
        await act(async () => { onChangeText(current); await Promise.resolve() })
      }
    }
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:30', subHabits: [], checklistItems: [] })
    __setTouchMode(false)
    const tree = renderNavigation(<Harness />)
    try {
      await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
      const outlines = () => tree.hosts().filter((node) => node.props.testID === 'proposed-field-outline').length
      const findInput = (label: string) => tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === label)!
      const free = findInput(flowCopy().when.freeLabel)
      const whenWrapper = tree.hosts().find((node) => node.props.testID === 'proposed-field')!
      expect(outlines()).toBe(1)
      const freeTag = (free.props as { __nativeTag?: number }).__nativeTag!
      void act(() => { __focusHost(freeTag); (free.props as { onFocus?: () => void }).onFocus?.() })
      await typeFocused('sexta')
      const freeAfter = findInput(flowCopy().when.freeLabel)
      expect([freeAfter === free, __getFocusedNativeTag() === freeTag, (freeAfter.props as { value?: string }).value, whenWrapper.props.testID, outlines()]).toEqual([true, true, 'sexta', undefined, 0])

      await tap(tree, flowCopy().when.everyDay)
      expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
      expect(helpers().form.getValues('dueTime')).toBe('07:30')
    } finally {
      tree.unmount()
      __setTouchMode(true)
    }
  })

  it.each(['today', 'tomorrow', 'everyDay', 'noDate'] as const)('marks the pressed answer "%s", and no other, when the person goes back to the When', async (choice) => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    await tap(tree, flowCopy().when[choice])
    await tap(tree, flowCopy().back)
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    const marked = answersOf(tree).filter((node) => node.props.accessibilityState?.checked === true)
    expect(marked).toEqual([control(tree, flowCopy().when[choice])])
    tree.unmount()
  })

  it('marks the stored answer when the person opens the When of an edit', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={{ title: 'Correr', itemType: 'task', isGeneral: true }} />)
    await tapPart(tree, 'when')
    expect(selectedWhenOptions(tree)).toEqual([flowCopy().when.noDate])
    tree.unmount()
  })

  it('holds each weekday that the person chooses on the repeat step, and then asks the time', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    await tap(tree, copy().onboarding.flow.guided.mode.fixed)
    await tap(tree, flowCopy().repeat.everyN)
    await tap(tree, copy().dates.daysLong.monday)
    await tap(tree, copy().dates.daysLong.wednesday)
    expect(control(tree, flowCopy().repeat.everyN)?.props.accessibilityState?.checked).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isFlexible: false, frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday', 'Wednesday'] })
    await primary(tree)
    expect(helpers().form.getValues('dueDate')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    tree.unmount()
  })

  it('counts the days of "every N days" with the stepper and keeps that mode', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    await tap(tree, copy().onboarding.flow.guided.mode.fixed)
    await tap(tree, copy().habits.form.every)
    await tap(tree, copy().habits.form.moreOften)
    expect(control(tree, copy().habits.form.every)?.props.accessibilityState?.checked).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isFlexible: false, frequencyUnit: 'Day', frequencyQuantity: 2 })
    await primary(tree)
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    tree.unmount()
  })

  it('leaves the repeat step after a count in a week, and comes back to it with one press', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    await tap(tree, copy().onboarding.flow.guided.mode.fixed)
    await tap(tree, flowCopy().repeat.timesIn)
    await primary(tree)
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3 })
    await tap(tree, flowCopy().back)
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    tree.unmount()
  })

  it('opens the weekdays of a stored habit on the days it holds', async () => {
    const tree = renderNavigation(<Harness mode="edit" initial={{ ...STORED, days: ['Monday', 'Wednesday'] }} />)
    await tapPart(tree, 'when')
    expect(control(tree, flowCopy().repeat.everyN)?.props.accessibilityState?.checked).toBe(true)
    await tap(tree, copy().dates.daysLong.friday)
    expect(helpers().form.getValues('days')).toEqual(['Monday', 'Wednesday', 'Friday'])
    await primary(tree)
    expect(atSummary(tree)).toBe(true)
    tree.unmount()
  })

  it('scenario 14: asks the When with nothing selected when the free read gives nothing', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    expect(selectedWhenOptions(tree)).toEqual([])
    expect(proposedMarks(tree)).toBe(0)
    const free = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === flowCopy().when.freeLabel)
    expect((free?.props as { value?: string } | undefined)?.value).toBe('')
    tree.unmount()
  })

  it('scenario 14: keeps a past route date on the When with an empty answer and opens the time step', async () => {
    const tree = renderNavigation(<Harness initial={{ dueDate: '2020-01-01' }} />)
    await phrase(tree, locale === 'en' ? 'call mom' : 'ligar para a mãe')
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    const ghost = tree.hosts().find((node) => node.props.testID === 'button-primary-sm' && textIn(node) === flowCopy().continue)!
    await act(async () => { press(ghost); await Promise.resolve(); await Promise.resolve() })
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ dueDate: '2020-01-01' })
    tree.unmount()
  })

  it('scenario 14: proposes today, not every day, on the When of a task that held the daily repeat the free read proposed', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(control(tree, flowCopy().when.everyDay)?.props.accessibilityState).toMatchObject({ checked: true })
    await act(async () => { helpers().form.setValue('itemType', 'task'); helpers().form.setValue('dueDate', '2026-11-13'); await Promise.resolve() })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', frequencyUnit: 'Day', dueDate: '2026-11-13' })
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    expect(control(tree, flowCopy().when.today)?.props.accessibilityState).toMatchObject({ checked: true })
    expect(control(tree, flowCopy().when.everyDay)?.props.accessibilityState).toMatchObject({ checked: false })
    tree.unmount()
  })

  it('scenario 14: keeps the time and the reminder when the type step on the summary changes a habit to a task', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    await tap(tree, flowCopy().when.everyDay)
    await tap(tree, '08:00')
    await remind(tree)
    expect(atSummary(tree)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', dueTime: '08:00', reminderEnabled: true })
    await tap(tree, flowCopy().more)
    await tap(tree, flowCopy().summary.type)
    await tap(tree, new RegExp(`^${copy().habits.form.typeTask}`))
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueTime: '08:00', reminderEnabled: true })
    tree.unmount()
  })

  it('scenario 15: reads on the device offline, names the state and calls no reader', async () => {
    state.online = false
    const tree = renderNavigation(<Harness />)
    expect(hasText(tree, flowCopy().orbit.offline)).toBe(true)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(state.read).not.toHaveBeenCalled()
    expect(asks(tree, 'when', flowCopy().when.question)).toBe(true)
    tree.unmount()
  })

  it('scenario 16: creates at the message limit with no upsell', async () => {
    state.messagesUsed = 5
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    await tap(tree, flowCopy().when.noDate)
    expect(tree.hosts().some((node) => typeof node.props.children === 'string' && /upgrade|Pro\b|limite|limit/i.test(node.props.children))).toBe(false)
    await primary(tree)
    expect(submit).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('scenario 19: advances one step on a double press of an option', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    const today = control(tree, flowCopy().when.today)!
    await act(async () => { today.props.onPress?.(); today.props.onPress?.(); await Promise.resolve() })
    expect(asks(tree, 'time', flowCopy().time.question)).toBe(true)
    tree.unmount()
  })

  it('marks the words the device read in the shared phrase field and names them in the Orbit line', async () => {
    const tree = renderNavigation(<Harness />)
    await type(tree, flowCopy().what.label, i18n.language === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    const parts = i18n.language === 'en' ? 'every day at 08:00' : 'todo dia às 08:00'
    const understood = (i18n.language === 'en' ? en : ptBR).habits.form.understood
    const marksList = tree.hosts().find((node) => node.type === 'View' && node.props.accessibilityRole === 'list' && node.findAll((child) => child.type === 'Text' && child.props.accessibilityLabel === understood).length === 1)
    expect((marksList?.props as { accessible?: boolean } | undefined)?.accessible).not.toBe(true)
    expect(marksList?.findAll((child) => child.type === 'Text').map((child) => child.props.children)).toEqual(
      i18n.language === 'en' ? [understood, 'every day', 'at 8'] : [understood, 'todo dia', 'às 8'],
    )
    expect(tree.hosts().some((node) => node.props.children === flowCopy().what.lineUnderstood.replace('{parts}', parts))).toBe(true)
    expect((tree.hosts().find((node) => node.props.accessibilityLabel === flowCopy().what.label && 'maxLength' in node.props)?.props as { maxLength?: number } | undefined)?.maxLength).toBe(200)
    tree.unmount()
  })

  it('continues on Enter, so the title holds no line break', async () => {
    const tree = renderNavigation(<Harness />)
    await type(tree, flowCopy().what.label, i18n.language === 'en' ? 'buy milk' : 'comprar leite')
    const field = tree.hosts().find((node) => node.props.accessibilityLabel === flowCopy().what.label && 'maxLength' in node.props)
    expect((field?.props as { submitBehavior?: string } | undefined)?.submitBehavior).toBe('submit')
    await submitField(tree, flowCopy().what.label)
    expect(heading(tree)).not.toBe(whatTitle())
    tree.unmount()
  })

  it('shows the hint on an empty submit and stays on step 1', async () => {
    const tree = renderNavigation(<Harness />)
    await primary(tree)
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().what.hint))).toBe(true)
    expect(heading(tree)).toBe(whatTitle())
    tree.unmount()
  })
})

describe.each(['pt-BR', 'en'] as const)('the detail questions on Android in %s', (locale) => {
  beforeEach(async () => { await i18n.changeLanguage(locale) })

  async function toSummary() {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'run every day at 7' : 'correr todo dia às 7')
    await tap(tree, flowCopy().reminder.no)
    return tree
  }
  const storedWithoutReminder = () => renderNavigation(<Harness mode="edit" subHabits={false} initial={STORED} />)
  async function openOptional(tree: Tree, id: keyof typeof MORE_NAMES) {
    await tap(tree, flowCopy().more)
    await tap(tree, moreRow(id))
    if (id !== 'subHabits' && id !== 'parent') expect(showing(tree, flowCopy().optional[id])).toBe(true)
  }

  it('scenario 17: lists every optional question', async () => {
    const tree = await toSummary()
    await tap(tree, flowCopy().more)
    for (const id of ['description', 'checklist', 'subHabits', 'avoid', 'tags', 'goals', 'endDate'] as const) {
      expect(control(tree, moreRow(id))).toBeDefined()
    }
    tree.unmount()
  })

  it('scenario 17: writes the description, loads a template through the checklist step, hosts the sub-items and mounts the tag and goal steps', async () => {
    const tree = await toSummary()
    await openOptional(tree, 'description')
    await type(tree, flowCopy().optional.description, 'Antes do café')
    await primary(tree)
    expect(helpers().form.getValues('description')).toBe('Antes do café')
    await tap(tree, moreRow('checklist'))
    await tap(tree, flowCopy().checklist.useTemplate)
    expect(showing(tree, flowCopy().templates.question)).toBe(true)
    await tap(tree, /^Manhã/)
    expect(helpers().form.getValues('checklistItems')).toEqual([{ text: 'Separar roupa', isChecked: false }])
    expect(showing(tree, flowCopy().optional.checklist)).toBe(true)
    await primary(tree)
    await tap(tree, moreRow('subHabits'))
    expect(hasText(tree, 'sub-habit-editor')).toBe(true)
    await primary(tree)
    await tap(tree, moreRow('tags'))
    expect(showing(tree, flowCopy().optional.tags)).toBe(true)
    await tap(tree, 'Saúde')
    expect(answersOf(tree).some((node) => node.props.accessibilityLabel === 'Saúde' && node.props.accessibilityState?.checked === true)).toBe(true)
    await primary(tree)
    await tap(tree, moreRow('goals'))
    expect(showing(tree, flowCopy().optional.goals)).toBe(true)
    await tap(tree, 'Correr 5 km, 40%')
    expect(state.goalToggle).toHaveBeenCalledWith('goal-1')
    tree.unmount()
  })

  it.each([true, false])('scenario 17: asks for the slip alert after a habit to avoid, with Pro %s', async (pro) => {
    state.pro = pro
    const tree = await toSummary()
    await openOptional(tree, 'avoid')
    await tap(tree, flowCopy().optional.yes)
    expect(helpers().form.getValues('isBadHabit')).toBe(true)
    expect(showing(tree, flowCopy().optional.slipAlert)).toBe(true)
    await tap(tree, new RegExp(`^${flowCopy().optional.yes}`))
    if (pro) {
      expect(helpers().form.getValues('slipAlertEnabled')).toBe(true)
      expect(showing(tree, flowCopy().more)).toBe(true)
    } else {
      expect(helpers().form.getValues('slipAlertEnabled')).toBeFalsy()
      expect(showing(tree, flowCopy().optional.slipAlert)).toBe(true)
    }
    tree.unmount()
  })

  it('scenario 17: chooses an end date from the words and never removes it', async () => {
    const tree = await toSummary()
    await openOptional(tree, 'endDate')
    await act(async () => { helpers().form.setValue('endDate', '2026-12-31', { shouldDirty: true }); await Promise.resolve() })
    expect(control(tree, copy().habits.sentence.chooseDay)?.props.accessibilityState?.checked).toBe(true)
    await tap(tree, copy().habits.sentence.never)
    expect(helpers().form.getValues('endDate')).toBe('')
    expect(showing(tree, flowCopy().more)).toBe(true)
    tree.unmount()
  })

  it('scenario 17: shows the parent question in edit only', async () => {
    const tree = renderNavigation(<Harness mode="edit" parentField={<Text>parent-picker</Text>} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(tree, flowCopy().more)
    await tap(tree, moreRow('parent'))
    expect(hasText(tree, 'parent-picker')).toBe(true)
    tree.unmount()
  })

  const optionalRowName = (tree: Tree, id: 'tags' | 'goals' | 'subHabits' | 'parent') => control(tree, moreRow(id))?.props.accessibilityLabel

  it('scenario 17: answers the tag, goal and sub-item rows with the names the person chose, never a count', async () => {
    const tree = renderNavigation(<Harness goalIds={['goal-1']} subHabitTitles={['Alongar', '  ', 'Beber água']} />)
    await phrase(tree, locale === 'en' ? 'run every day at 7' : 'correr todo dia às 7')
    await tap(tree, flowCopy().reminder.no)
    await openOptional(tree, 'tags')
    await tap(tree, 'Saúde')
    await primary(tree)
    expect(optionalRowName(tree, 'tags')).toBe(`${MORE_NAMES.tags()}, Saúde`)
    expect(optionalRowName(tree, 'goals')).toBe(`${MORE_NAMES.goals()}, Correr 5 km`)
    expect(optionalRowName(tree, 'subHabits')).toBe(`${MORE_NAMES.subHabits()}, ${locale === 'en' ? 'Alongar and Beber água' : 'Alongar e Beber água'}`)
    tree.unmount()
  })

  it('scenario 17: leaves the tag, goal and sub-item rows with no answer when the person chose none', async () => {
    const tree = await toSummary()
    await tap(tree, flowCopy().more)
    for (const id of ['tags', 'goals', 'subHabits'] as const) expect(optionalRowName(tree, id)).toBe(MORE_NAMES[id]())
    tree.unmount()
  })

  it('scenario 17: names a linked goal the goal list does not hold from the links of the habit, and counts a goal with no name yet', async () => {
    const first = renderNavigation(<Harness mode="edit" goalIds={['goal-77', 'goal-1']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(first, flowCopy().more)
    expect(optionalRowName(first, 'goals')).toBe(`${MORE_NAMES.goals()}, ${locale === 'en' ? 'Ler 12 livros and Correr 5 km' : 'Ler 12 livros e Correr 5 km'}`)
    first.unmount()
    const second = renderNavigation(<Harness mode="edit" goalIds={['goal-77', 'goal-99']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(second, flowCopy().more)
    expect(optionalRowName(second, 'goals')).toBe(`${MORE_NAMES.goals()}, 2`)
    second.unmount()
  })

  it('scenario 17: answers the parent row with the parent the edit holds', async () => {
    const tree = renderNavigation(<Harness mode="edit" parentField={<Text>parent-picker</Text>} parentValue="Rotina da manhã" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(tree, flowCopy().more)
    expect(optionalRowName(tree, 'parent')).toBe(`${MORE_NAMES.parent()}, Rotina da manhã`)
    tree.unmount()
  })

  it.each([412, 1440])('gives the template question one write action that is as wide as its words at %i', async (width) => {
    __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    const writeActions = () => tree.hosts().filter((node) => typeof node.props.onPress === 'function' && textIn(node) === flowCopy().templates.write)
    await tap(tree, flowCopy().when.noDate)
    await openOptional(tree, 'checklist')
    state.templates = []
    await tap(tree, flowCopy().checklist.useTemplate)
    expect(writeActions()).toHaveLength(1)
    const { alignSelf, width: ownWidth } = StyleSheet.flatten(writeActions()[0]!.props.style) as { alignSelf?: string; width?: number | string }
    expect([alignSelf, ownWidth]).not.toContain('stretch')
    expect(ownWidth).not.toBe('100%')
    tree.unmount()
    __setWindowDimensions({ width: 412, height: 900, scale: 1, fontScale: 1 })
  })

  const hostsWithRole = (tree: Tree, role: string) => tree.hosts().filter((node) => node.props.accessibilityRole === role)

  it('scenario 18: asks the reminder kind with one quick option for each kind and no switch, radio or second heading', async () => {
    const tree = storedWithoutReminder()
    await openReminder(tree)
    await tap(tree, copy().habits.sentence.otherReminders)
    expect(showing(tree, flowCopy().reminderKind.question)).toBe(true)
    expect(answersOf(tree).map((option) => option.props.accessibilityLabel)).toEqual([flowCopy().reminderKind.scheduled, flowCopy().reminderKind.repeat, flowCopy().reminder.no])
    expect(answersOf(tree).map((option) => option.props.accessibilityState?.checked)).toEqual([false, false, true])
    expect(hostsWithRole(tree, 'switch')).toHaveLength(0)
    expect(hostsWithRole(tree, 'header').length).toBeLessThanOrEqual(1)
    await tap(tree, flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
    tree.unmount()
  })

  it('scenario 18: turns the reminder off from the reminder kinds in one press and returns to the summary', async () => {
    const tree = storedWithoutReminder()
    await openReminder(tree)
    await tap(tree, copy().habits.sentence.otherReminders)
    await tap(tree, flowCopy().reminderKind.scheduled)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    await tap(tree, flowCopy().reminder.no)
    expect(helpers().form.getValues('reminderEnabled')).toBe(false)
    expect(heading(tree)).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    await tap(tree, flowCopy().reminder.no)
    expect(atSummary(tree)).toBe(true)
    tree.unmount()
  })

  it('scenario 18: offers an undated item the repeat only', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    await openReminder(tree)
    expect(answersOf(tree).map((option) => option.props.accessibilityLabel)).toEqual([flowCopy().reminderKind.repeat, flowCopy().reminder.no])
    await tap(tree, flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues()).toMatchObject({ reminderEnabled: true, repeatReminder: { intervalMinutes: 30 } })
    expect(state.reminderTimes).toEqual([])
    tree.unmount()
  })

  const formCopy = () => copy().habits.form
  const removeActions = (tree: Tree) => tree.hosts().filter((node) => typeof node.props.onPress === 'function' && [formCopy().removeReminder, formCopy().removeScheduledReminder].includes(node.props.accessibilityLabel ?? ''))
  async function toReminderKinds() {
    const tree = storedWithoutReminder()
    await openReminder(tree)
    await tap(tree, copy().habits.sentence.otherReminders)
    await tap(tree, flowCopy().reminderKind.scheduled)
    return tree
  }
  async function tapText(tree: Tree, text: string) {
    const target = tree.hosts().find((node) => typeof node.props.onPress === 'function' && textIn(node) === text)
    if (!target) throw new Error(`no control with the text ${text}`)
    await act(async () => { press(target); await Promise.resolve() })
  }
  async function setTime(tree: Tree, label: string, value: string) {
    await type(tree, label, value)
    const input = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === label)
    await act(async () => { (input?.props as unknown as { onBlur?: () => void }).onBlur?.(); await Promise.resolve() })
  }

  it('scenario 18: turns the reminder on with the default times and shows the permission notice', async () => {
    const tree = await toReminderKinds()
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(answersOf(tree).find((option) => option.props.accessibilityLabel === flowCopy().reminderKind.scheduled)?.props.accessibilityState?.checked).toBe(true)
    expect(state.reminderTimes).toEqual([0, 15])
    expect(removeActions(tree)).toHaveLength(2)
    expect(tree.hosts().some((node) => node.props.accessibilityLabel === formCopy().reminderPermissionNeeded)).toBe(true)
    tree.unmount()
  })

  it('scenario 18: adds an offset preset, then a custom offset before the time', async () => {
    const tree = await toReminderKinds()
    await tapText(tree, formCopy().reminderAdd)
    await tapText(tree, formCopy().reminder30min)
    expect(state.reminderTimes).toEqual([30, 15, 0])
    await tapText(tree, formCopy().reminderAdd)
    await tapText(tree, formCopy().reminderCustom)
    await type(tree, formCopy().reminderCustomLabel, '45')
    await tap(tree, copy().common.add)
    expect(state.reminderTimes).toEqual([45, 30, 15, 0])
    expect(removeActions(tree)).toHaveLength(4)
    tree.unmount()
  })

  it('scenario 18: adds a clock reminder for the day before', async () => {
    const tree = await toReminderKinds()
    await tap(tree, formCopy().scheduledReminderDayBefore)
    await setTime(tree, formCopy().scheduledReminderTime, '21:00')
    expect(helpers().form.getValues('scheduledReminders')).toEqual([{ when: 'day_before', time: '21:00' }])
    expect(removeActions(tree)).toHaveLength(3)
    tree.unmount()
  })

  it('scenario 18: repeats every 30 minutes inside the active hours and drops the fixed times', async () => {
    const tree = await toReminderKinds()
    await tap(tree, flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
    expect(state.reminderTimes).toEqual([])
    await tap(tree, formCopy().repeatAllDay)
    await setTime(tree, formCopy().repeatActiveStart, '09:00')
    await setTime(tree, formCopy().repeatActiveEnd, '18:00')
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30, activeStart: '09:00', activeEnd: '18:00' })
    await primary(tree)
    expect(atSummary(tree)).toBe(true)
    tree.unmount()
  })


  it('opens the end time question from the length value and refuses an end before the start', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ ...STORED, dueEndTime: '08:00' }} />)
    await tapPart(tree, 'duration')
    expect(asks(tree, 'duration', flowCopy().duration.question)).toBe(true)
    await act(async () => { helpers().form.setValue('dueEndTime', '06:00', { shouldDirty: true }); await Promise.resolve() })
    await primary(tree)
    expect(asks(tree, 'duration', flowCopy().duration.question)).toBe(true)
    await tap(tree, flowCopy().duration.none)
    expect(helpers().form.getValues('dueEndTime')).toBe('')
    tree.unmount()
  })
})

describe.each(['pt-BR', 'en'] as const)('the monthly repeat and the conversation draft on Android in %s', (locale) => {
  beforeEach(async () => { await i18n.changeLanguage(locale) })

  it('scenario 5: picks days 1 and 15 of the month and notes the short months for day 31', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Pagar contas', itemType: 'habit', frequencyUnit: 'Month', frequencyQuantity: 1, isFlexible: false, dueDate: '2026-11-13', monthDays: [] }} />)
    await tapPart(tree, 'when')
    expect(asks(tree, 'when', flowCopy().repeat.question)).toBe(true)
    await tap(tree, '1')
    await tap(tree, '15')
    expect(helpers().form.getValues('monthDays')).toEqual(expect.arrayContaining([1, 15]))
    await tap(tree, '31')
    expect(hasText(tree, copy().habits.form.monthDaysShortMonth)).toBe(true)
    tree.unmount()
  })

  it('scenario 10: opens a conversation draft on the summary with the notice as the hint of the question', () => {
    const tree = renderNavigation(<GuidedFromConversation />)
    expect(atSummary(tree)).toBe(true)
    expect(hasText(tree, (i18n.language === 'en' ? en : ptBR).habits.form.fromConversation)).toBe(true)
    tree.unmount()
  })
})

function GuidedFromConversation() {
  const formHelpers = useHabitForm({ initialData: { title: 'Ler 10 páginas', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' } })
  const tags = useTagSelection()
  return <QueryClientProvider client={queryClient}><GuidedHabitFlow mode="edit" formHelpers={formHelpers} lockedGeneral={null} fromConversation pending={false} saveError={null} createLabel="Salvar" onSubmit={submit} onClose={close}
    fields={{ tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [], onReminderTimesChange: vi.fn(), onUpgrade: vi.fn() }} /></QueryClientProvider>
}

const savedValues = () => helpers().form.getValues() as Parameters<typeof buildCreateHabitRequest>[0]

describe('the request body of the guided flow on Android', () => {
  beforeEach(async () => { await i18n.changeLanguage('pt-BR') })

  it('creates with the body the current form sends for a task tomorrow at 8:00 with a reminder', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, 'ligar para o João')
    await tap(tree, ptBR.habits.flow.when.tomorrow)
    await tap(tree, '08:00')
    await remind(tree)
    const body = buildCreateHabitRequest(savedValues(), state.reminderTimes, [], [], [])
    const currentForm = { ...buildEmptyHabitFormValues(''), title: 'ligar para o João', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true }
    expect(body).toEqual(buildCreateHabitRequest(currentForm, [0], [], [], []))
    expect(body).toMatchInlineSnapshot(`
      {
        "dueDate": "2026-11-14",
        "dueTime": "08:00",
        "isBadHabit": false,
        "relativeReminders": [
          {
            "minutesBefore": 0,
          },
        ],
        "reminderEnabled": true,
        "reminderTimes": [],
        "title": "ligar para o João",
      }
    `)
    tree.unmount()
  })

  it('edits with the body the current form sends when only the time changes', async () => {
    const stored = { title: 'Correr', itemType: 'habit' as const, frequencyUnit: 'Day' as const, frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={stored} />)
    await tapPart(tree, 'time')
    await tap(tree, '20:00')
    const body = buildUpdateHabitRequest(savedValues(), false, '', state.reminderTimes, [])
    const currentForm = { ...buildEmptyHabitFormValues(''), ...stored, dueTime: '20:00' }
    expect(body).toEqual(buildUpdateHabitRequest(currentForm, false, '', [0, 15], []))
    expect(body).toMatchInlineSnapshot(`
      {
        "checklistItems": [],
        "description": "",
        "dueEndTime": undefined,
        "dueTime": "20:00",
        "emoji": null,
        "frequencyQuantity": 1,
        "frequencyUnit": "Day",
        "goalIds": [],
        "intervalWeeks": 1,
        "isBadHabit": false,
        "isFlexible": false,
        "isGeneral": false,
        "relativeReminders": [],
        "reminderEnabled": false,
        "reminderTimes": [],
        "slipAlertEnabled": false,
        "startDate": "2026-11-13",
        "title": "Correr",
      }
    `)
    tree.unmount()
  })
})

describe('the guided edit flow on Android', () => {
  beforeEach(async () => { await i18n.changeLanguage('pt-BR') })

  it('scenario 8 and 9: opens a stored item on the summary clean, and changes the time only', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }} />)
    expect(atSummary(tree)).toBe(true)
    expect(helpers().form.formState.isDirty).toBe(false)
    await tapPart(tree, 'time')
    await tap(tree, '20:00')
    expect(atSummary(tree)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ title: 'Correr', frequencyUnit: 'Day', dueDate: '2026-11-13', dueTime: '20:00' })
    expect(state.read).not.toHaveBeenCalled()
    tree.unmount()
  })

  it.each([
    ['habit', { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }],
    ['task', { title: 'Pagar', itemType: 'task', dueDate: '2026-11-13' }],
    ['General habit', { title: 'Alongar', itemType: 'habit', isGeneral: true }],
  ] as const)('asks no reader and proposes no repeat when the person changes the words of a stored %s', async (_kind, initial) => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={initial} />)
    const { itemType, frequencyUnit, dueDate, dueTime, isGeneral } = helpers().form.getValues()
    const stored = { itemType, frequencyUnit, dueDate, dueTime, isGeneral }
    await tapPart(tree, 'what')
    await type(tree, flowCopy().what.label, 'Correr todos os dias às 8h')
    await primary(tree)
    expect(state.read).not.toHaveBeenCalled()
    expect(proposedMarks(tree)).toBe(0)
    expect(helpers().form.getValues('title')).toBe('Correr todos os dias às 8h')
    expect(helpers().form.getValues()).toMatchObject(stored)
    tree.unmount()
  })

  it('scenario 8: opens a stored undated habit and never converts it', () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isGeneral: true })
    expect(helpers().form.formState.isDirty).toBe(false)
    tree.unmount()
  })
  it('scenario 8: offers no time on the summary of a stored undated habit', () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    expect(partWord(tree, 'when')?.props.accessibilityLabel).toBe(ptBR.habits.sentence.change.replace('{text}', ptBR.habits.sentence.noDate))
    expect(partWord(tree, 'time')).toBeUndefined()
    tree.unmount()
  })
})

describe('the guided When question on Android before the account time zone is known', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); state.profileLoaded = false })

  const busy = (tree: Tree, name: string) => { const state = control(tree, name)?.props.accessibilityState; return state && { busy: state.disabled === true } }

  it('holds the day cards and the typed words, then gives the account day', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, 'call the bank')
    for (const name of [flowCopy().when.today, flowCopy().when.tomorrow, flowCopy().when.everyDay]) expect(busy(tree, name)).toMatchObject({ busy: true })
    expect(busy(tree, flowCopy().when.noDate)).toMatchObject({ busy: false })
    await type(tree, flowCopy().when.freeLabel, 'tomorrow')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(hasText(tree, flowCopy().when.unresolved)).toBe(false)
    expect(state.interpret).not.toHaveBeenCalled()
    expect(helpers().form.getValues('dueDate')).toBe('')
    state.profileLoaded = true
    state.timeZone = 'Pacific/Kiritimati'
    tree.update(<Harness />)
    expect(busy(tree, flowCopy().when.today)).toMatchObject({ busy: false })
    await submitField(tree, flowCopy().when.freeLabel)
    expect(helpers().form.getValues('dueDate')).toBe('2026-11-15')
    tree.unmount()
  })
})

describe('the answers of the habit flow keep what the person chose', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); state.reducedMotion = false })
  const REPEAT_REMINDER = { intervalMinutes: 30, activeStart: '09:00', activeEnd: '18:00' }

  it('takes any minute in the time step', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await tapPart(tree, 'time')
    await tap(tree, flowCopy().time.freeLabel)
    await type(tree, flowCopy().time.freeLabel, '07:20')
    expect(helpers().form.getValues('dueTime')).toBe('07:20')
    await primary(tree)
    expect(helpers().form.getValues('dueTime')).toBe('07:20')
    tree.unmount()
  })

  it('keeps "No set time" when the person comes back to the step and continues', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, 'call John')
    await tap(tree, flowCopy().when.tomorrow)
    await tap(tree, flowCopy().time.none)
    expect(atSummary(tree)).toBe(true)
    await tap(tree, flowCopy().back)
    await primary(tree)
    expect(helpers().form.getValues('dueTime')).toBe('')
    tree.unmount()
  })

  it('replaces a repeat reminder with the quick reminder that the person presses', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await openReminder(tree)
    await act(async () => { await Promise.resolve(); helpers().form.setValue('reminderEnabled', true); helpers().form.setValue('repeatReminder', REPEAT_REMINDER) })
    await tap(tree, copy().habits.sentence.atTime)
    expect(helpers().form.getValues('repeatReminder') ?? null).toBeNull()
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    tree.unmount()
  })

  it('keeps the clock reminder on when the last quick reminder goes away', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await openReminder(tree)
    await act(async () => { await Promise.resolve(); helpers().form.setValue('reminderEnabled', true); helpers().form.setValue('scheduledReminders', [{ when: 'same_day', time: '09:00' }]) })
    await tap(tree, copy().habits.sentence.atTime)
    await tap(tree, /^15\b/)
    expect(state.reminderTimes).toEqual([])
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    tree.unmount()
  })

  it('offers no length that passes midnight', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ ...STORED, dueTime: '23:30', dueEndTime: '23:45' }} />)
    await tapPart(tree, 'duration')
    expect(answersOf(tree).find((node) => node.props.accessibilityLabel === '1 h')?.props.accessibilityState?.disabled).toBe(true)
    expect(answersOf(tree).find((node) => node.props.accessibilityLabel === '15 min')?.props.accessibilityState?.disabled).toBe(false)
    tree.unmount()
  })

  it('counts "In 1 month" from the start of a habit that starts later', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ ...STORED, dueDate: '2027-01-13' }} />)
    await tap(tree, flowCopy().more)
    await tap(tree, moreRow('endDate'))
    await tap(tree, copy().habits.sentence.inOneMonth)
    expect(helpers().form.getValues('endDate')).toBe('2027-02-13')
    tree.unmount()
  })

  it('sends a free account that wants the slip alert through the upgrade way of the editor', async () => {
    state.pro = false
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await tap(tree, flowCopy().more)
    await tap(tree, moreRow('avoid'))
    await tap(tree, flowCopy().optional.yes)
    await tap(tree, new RegExp(`^${flowCopy().optional.yes}`))
    expect(state.upgrade).toHaveBeenCalledOnce()
    tree.unmount()
  })

  it('asks before a typed checklist item goes away with Back', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await tap(tree, flowCopy().more)
    await tap(tree, moreRow('checklist'))
    const field = copy().habits.form.checklistPlaceholder
    const input = tree.hosts().find((node) => (node.props as { placeholder?: string }).placeholder === field && typeof (node.props as { onChangeText?: unknown }).onChangeText === 'function')!
    await act(async () => { (input.props as unknown as { onChangeText: (value: string) => void }).onChangeText('Water'); await Promise.resolve() })
    await tap(tree, flowCopy().back)
    expect(control(tree, copy().common.keepEditing)).toBeDefined()
    expect(showing(tree, flowCopy().optional.checklist)).toBe(true)
    tree.unmount()
  })

  it('says that a day is needed when the person continues with none', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, 'call John')
    await tap(tree, copy().onboarding.flow.guided.mode.fixed)
    expect(asks(tree, 'when', flowCopy().repeat.question)).toBe(true)
    await primary(tree)
    expect(hasText(tree, flowCopy().repeat.needsDay)).toBe(true)
    await tap(tree, 'Monday')
    await primary(tree)
    expect(helpers().form.getValues('days')).toEqual(['Monday'])
    expect(hasText(tree, flowCopy().repeat.needsDay)).toBe(false)
    tree.unmount()
  })
})
