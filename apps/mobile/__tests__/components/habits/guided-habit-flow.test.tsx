import { useState, type ReactNode } from 'react'
import { AccessibilityInfo, StyleSheet, Text } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactTestInstance } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { SummaryCard } from '@/components/ui/summary-card'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { buildCreateHabitRequest, buildEmptyHabitFormValues, buildUpdateHabitRequest } from '@orbit/shared/utils'
import { i18n } from '@/lib/i18n'
import '@/stores/auth-store'
import { __focusHost, __getFocusedNativeTag, __getNativeHost, __setTouchMode, __setWindowDimensions } from '@/test-mocks/react-native'
import { __nextTask } from '@/__tests__/support/focus-event'
import { press, renderNavigation } from '../ui/navigation-render'

const state = vi.hoisted(() => ({
  helpers: null as ReturnType<typeof useHabitForm> | null, read: vi.fn(), interpret: vi.fn(), online: true, pro: true, goalToggle: vi.fn(), messagesUsed: 0, timeZone: 'UTC', profileLoaded: true, reducedMotion: false, reminderTimes: [] as number[],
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
vi.mock('@/components/habits/goal-linking-field', async () => {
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
  goalIds?: string[]; subHabitTitles?: string[]; parentValue?: string; linkedGoals?: { id: string; title: string }[]
}

function Harness({ mode = 'create', saveError = null, lockedGeneral = null, initial = {}, parentField, subHabits = true, goalIds = [], subHabitTitles, parentValue, linkedGoals }: Readonly<HarnessProps>) {
  const formHelpers = useHabitForm({ initialData: { dueDate: '', ...initial } })
  const tags = useTagSelection()
  const [reminderTimes, setReminderTimes] = useState([0, 15])
  state.helpers = formHelpers
  state.reminderTimes = reminderTimes
  const fields: GuidedHabitFields = {
    tags, selectedGoalIds: goalIds, atGoalLimit: false, onToggleGoal: state.goalToggle, reminderTimes, onReminderTimesChange: setReminderTimes, onUpgrade: vi.fn(),
    parentField, children: subHabits ? () => <Text>sub-habit-editor</Text> : undefined, subHabitTitles, parentValue, linkedGoals,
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
const matches = (label: string | undefined, name: string | RegExp) => (typeof name === 'string' ? label === name : name.test(label ?? ''))
const control = (tree: Tree, name: string | RegExp) => tree.hosts().find((node) => matches(node.props.accessibilityLabel, name) && typeof node.props.onPress === 'function')
const heading = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityRole === 'header').map((node) => (typeof node.props.children === 'string' ? node.props.children : ''))[0] ?? ''
const progress = (tree: Tree) => tree.hosts().find((node) => /^(Passo|Step) \d (de|of) \d$/.test(node.props.accessibilityLabel ?? ''))?.props.accessibilityLabel
const summaryRow = (tree: Tree, label: string) => tree.hosts().find((node) => (node.props.accessibilityLabel ?? '').startsWith(`${label}, `))
const selectedWhenOptions = (tree: Tree) => Object.values(flowCopy().when).filter((label) => typeof label === 'string' && control(tree, label)?.props.accessibilityState?.selected === true)
const proposedMarks = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityLabel === copy().habits.detail.proposed).length
const hasText = (tree: Tree, text: string) => tree.hosts().some((node) => node.props.children === text)
function textIn(node: unknown): string {
  const hosts = (node as { findAll: (predicate: (child: { type: unknown }) => boolean) => { props: { children?: unknown } }[] }).findAll((child) => child.type === 'Text')
  return hosts.map((host) => host.props.children).filter((value): value is string => typeof value === 'string').join('')
}
const dateFieldValue = (tree: Tree) => (tree.hosts().find((node) => node.props.testID === 'date-picker')?.props as { value?: string } | undefined)?.value
async function tap(tree: Tree, name: string | RegExp) {
  const target = control(tree, name)
  if (!target) throw new Error(`no control named ${String(name)}`)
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
    expect(heading(tree)).toBe(flowCopy().what.question)
    expect(progress(tree)).toMatch(/ 1 (de|of) \d$/)
    tree.unmount()
  })

  it('scenario 1: answers a task with a date, a time and a reminder and creates once', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    await tap(tree, flowCopy().when.tomorrow)
    await tap(tree, '08:00')
    await tap(tree, flowCopy().reminder.yes)
    expect(heading(tree)).toBe(flowCopy().confirm.question)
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
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    tree.unmount()
  })

  it('scenario 3: reaches the reminder and then the summary from one phrase that holds the repeat and the time', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    expect(progress(tree)).toMatch(/ 2 (de|of) 3$/)
    await tap(tree, flowCopy().reminder.yes)
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    expect(state.read).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('scenario 4: sets a count habit in the repeat step and corrects it with the stepper', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'gym 3 times a week' : 'academia 3 vezes por semana')
    await tap(tree, flowCopy().time.none)
    await tap(tree, new RegExp(`^${flowCopy().summary.when},`))
    expect(heading(tree)).toBe(flowCopy().repeat.question)
    const before = helpers().form.getValues('frequencyQuantity') ?? 0
    await tap(tree, copy().habits.form.moreOften)
    expect(helpers().form.getValues('frequencyQuantity')).toBe(before + 1)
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
    expect(heading(tree)).toBe(flowCopy().when.question)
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
    expect(heading(tree)).toBe(flowCopy().when.question)
    tree.unmount()
  })

  it('scenario 6b: shows the next weekday in the date field as the person types, before Continue, and changes the form only on Continue', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(tree, flowCopy().when.freeLabel, locale === 'en' ? 'friday' : 'sexta')
    expect(dateFieldValue(tree)).toBe('2026-11-20')
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '' })
    expect(heading(tree)).toBe(flowCopy().when.question)
    await type(tree, flowCopy().when.freeLabel, locale === 'en' ? 'every friday' : 'toda sexta')
    await submitField(tree, flowCopy().when.freeLabel)
    expect(helpers().form.getValues('itemType')).toBe('habit')
    tree.unmount()
  })

  it('scenario 7: skips the date question under a General parent and shows the lock', async () => {
    const tree = renderNavigation(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(tree, locale === 'en' ? 'pack the bag' : 'arrumar a mala')
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    const whenChip = tree.hosts().find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === `${flowCopy().summary.when}, ${flowCopy().summary.noDate}, ${copy().common.locked}`)
    expect(whenChip?.props).toMatchObject({ disabled: true, accessibilityState: { selected: false, disabled: true } })
    tree.unmount()
  })

  it.each([['t', 'task'], ['Beber dois litros de água antes do almoço', 'habit']] as const)('renders the summary %s as one card with a full-width title, icon chips, short labels and no mono values', (title, itemType) => {
    const words = locale === 'en' ? { name: 'Name', type: 'Type', when: 'When', time: 'Time', length: 'Length', reminder: 'Reminder', more: 'More options', date: '11/14/2026', daily: 'every day' } : { name: 'Nome', type: 'Tipo', when: 'Quando', time: 'Hora', length: 'Duração', reminder: 'Lembrete', more: 'Mais opções', date: '14/11/2026', daily: 'todo dia' }
    const task = itemType === 'task'
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title, itemType, frequencyUnit: task ? null : 'Day', frequencyQuantity: task ? null : 1, dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true }} />)
    expect(['summary-card', 'question-row'].map((id) => tree.hosts().some((node) => node.props.testID === id))).toEqual([true, false])
    expect(tree.hosts().some((node) => typeof node.props.children === 'string' && /^(O que você quer fazer|What you want to do|Nome|Name|Tipo|Type)$/.test(node.props.children))).toBe(false)
    const titleButton = control(tree, `${words.name}, ${title}`)
    expect(StyleSheet.flatten(titleButton?.props.style)).toMatchObject({ width: '100%' })
    const titleText = (titleButton as unknown as ReactTestInstance).findAll((child) => (child.type as unknown) === 'Text')[0]
    expect([titleText?.props.children, titleText?.props.numberOfLines]).toEqual([title, undefined])
    const expectedChips = [
      [words.type, task ? copy().habits.form.typeTask : copy().habits.form.typeHabit],
      [words.when, task ? words.date : words.daily],
      [words.time, '08:00'],
      [words.length, flowCopy().summary.noDuration],
      [words.reminder, flowCopy().summary.withReminder],
    ] as const
    for (const [label, value] of expectedChips) {
      const chip = control(tree, `${label}, ${value}`)
      expect(chip?.props.accessibilityRole).toBe('button')
      const icons = (chip as unknown as ReactTestInstance).findAll((child) => child.props.accessible === false && child.props.importantForAccessibility === 'no-hide-descendants' && !child.props.accessibilityElementsHidden && !child.props.testID)[0]?.findAll((icon) => icon.props.size === 16) ?? []
      expect(icons.length).toBeGreaterThan(0)
    }
    expect(control(tree, words.more)).toBeDefined()
    const fonts = tree.hosts().filter((node) => node.type === 'Text').map((node) => String((StyleSheet.flatten(node.props.style) as { fontFamily?: string } | undefined)?.fontFamily ?? ''))
    expect(fonts.filter((font) => /mono/i.test(font))).toEqual([])
    tree.unmount()
  })

  describe('the press on the summary', () => {
    type Words = ReturnType<typeof flowCopy>
    const dated = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true }
    const renderSummary = () => renderNavigation(<Harness mode="edit" subHabits={false} initial={dated} />)

    it.each([
      ['type', (m: Words) => m.type.question, (m: Words) => copy().habits.form.typeTask],
      ['when', (m: Words) => m.repeat.question, (m: Words) => m.continue],
      ['time', (m: Words) => m.time.question, (m: Words) => m.time.none],
      ['duration', (m: Words) => m.duration.question, (m: Words) => m.duration.none],
      ['reminder', (m: Words) => m.reminderKind.question, (m: Words) => m.reminder.no],
    ] as const)('opens the step of the %s chip and returns to the summary after the answer', async (chip, question, answer) => {
      const tree = renderSummary()
      await tap(tree, new RegExp(`^${flowCopy().summary[chip]}, `))
      expect(heading(tree)).toBe(question(flowCopy()))
      if (chip === 'when') await primary(tree)
      else await tap(tree, chip === 'type' ? new RegExp(`^${answer(flowCopy())}`) : answer(flowCopy()))
      expect(heading(tree)).toBe(flowCopy().confirm.question)
      tree.unmount()
    })

    it('opens the what step from the title and the more step from the link row', async () => {
      const tree = renderSummary()
      await tap(tree, `${flowCopy().summary.title}, Correr`)
      expect(heading(tree)).toBe(flowCopy().what.question)
      await tap(tree, flowCopy().back)
      expect(heading(tree)).toBe(flowCopy().confirm.question)
      await tap(tree, flowCopy().more)
      expect(heading(tree)).toBe(flowCopy().more)
      tree.unmount()
    })

    it('draws a proposed chip in the proposed frame, presses it and leaves the other chips plain', async () => {
      const open = vi.fn()
      const chip = (key: string, proposed: boolean) => ({ key, label: key, value: 'v', proposed, onPress: () => open(key) })
      const tree = renderNavigation(<SummaryCard lead={null} title="Correr" titleLabel="Name" onTitlePress={vi.fn()} chips={[chip('when', true), chip('time', true), chip('reminder', false)]} proposedLabel={copy().habits.detail.proposed} lockedLabel="Locked" />)
      const frames = tree.hosts().filter((node) => node.props.testID === 'proposed-chip')
      expect(frames.map((frame) => StyleSheet.flatten(frame.props.style))).toEqual([expect.objectContaining({ borderRadius: 999 }), expect.objectContaining({ borderRadius: 999 })])
      expect(frames.map((frame) => (frame as unknown as ReactTestInstance).findAll((node) => node.props.accessibilityRole === 'button')[0]?.props.accessibilityLabel)).toEqual(['when, v', 'time, v'])
      expect(proposedMarks(tree)).toBe(2)
      await tap(tree, 'time, v')
      expect(open).toHaveBeenCalledWith('time')
      tree.unmount()
    })

    it('opens no step from the locked When chip', () => {
      const tree = renderNavigation(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task', title: 'Arrumar a mala' }} mode="edit" subHabits={false} />)
      const locked = tree.hosts().find((node) => node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel ?? '').startsWith(`${flowCopy().summary.when}, `) && (node.props.accessibilityLabel ?? '').endsWith(copy().common.locked))
      expect(locked?.props).toMatchObject({ disabled: true })
      press(locked!)
      expect(heading(tree)).toBe(flowCopy().confirm.question)
      tree.unmount()
    })
  })

  it('scenario 2: offers no time and no length on the summary after the answer no date', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'tidy the garage' : 'arrumar a garagem')
    await tap(tree, flowCopy().when.noDate)
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    expect(summaryRow(tree, flowCopy().summary.time)).toBeUndefined()
    expect(summaryRow(tree, flowCopy().summary.duration)).toBeUndefined()
    tree.unmount()
  })

  it('scenario 7: offers no time on the summary under a General parent', async () => {
    const tree = renderNavigation(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(tree, locale === 'en' ? 'pack the bag' : 'arrumar a mala')
    expect(heading(tree)).toBe(flowCopy().confirm.question)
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
    expect(heading(tree)).toBe(flowCopy().what.question)
    tree.unmount()
  })

  it('scenario 14: asks the remaining questions with no error after a miss and a failed call, and reads one phrase once', async () => {
    state.read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(heading(tree)).toBe(flowCopy().when.question)
    await tap(tree, flowCopy().back)
    await primary(tree)
    expect(state.read).toHaveBeenCalledTimes(1)
    await tap(tree, flowCopy().back)
    await phrase(tree, locale === 'en' ? 'water the big plants' : 'regar as plantas grandes')
    expect(heading(tree)).toBe(flowCopy().when.question)
    expect(state.read).toHaveBeenCalledTimes(2)
    tree.unmount()
  })

  it('sets accessibility focus once on each step change, a return to the first step included', async () => {
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
    const tree = renderNavigation(<Harness />)
    expect(focus).not.toHaveBeenCalled()
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    expect(heading(tree)).toBe(flowCopy().when.question)
    await __nextTask()
    expect(focus).toHaveBeenCalledTimes(1)
    await tap(tree, flowCopy().back)
    expect(heading(tree)).toBe(flowCopy().what.question)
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
    expect(heading(tree)).toBe(flowCopy().when.question)
    const everyDay = control(tree, flowCopy().when.everyDay)
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toBe(flowCopy().when.question)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00' })
    expect(control(tree, flowCopy().when.everyDay)).toBe(everyDay)
    expect(everyDay?.props.accessibilityState).toMatchObject({ selected: true })
    tree.unmount()
  })

  it('scenario 14: keeps a time that the person started to type when a late read proposes another time', async () => {
    const read = deferredRead()
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    await tap(tree, flowCopy().when.everyDay)
    expect(heading(tree)).toBe(flowCopy().time.question)
    await type(tree, flowCopy().time.freeLabel, '09')
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toBe(flowCopy().time.question)
    const field = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === flowCopy().time.freeLabel)
    expect((field?.props as { value?: string } | undefined)?.value).toBe('09:')
    expect(helpers().form.getValues('dueTime') ?? '').not.toBe('07:00')
    tree.unmount()
  })

  it('scenario 14: drops a read that arrives after the person changed the phrase', async () => {
    const read = deferredRead()
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    await tap(tree, flowCopy().back)
    await type(tree, flowCopy().what.label, locale === 'en' ? 'call John' : 'ligar para o João')
    await act(async () => { read.arrive(DAILY_AT_SEVEN); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toBe(flowCopy().what.question)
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
    expect(heading(tree)).toBe(flowCopy().when.question)
    expect(control(tree, flowCopy().when.everyDay)?.props.accessibilityState).toMatchObject({ selected: true })
    expect(proposedMarks(tree)).toBeGreaterThan(0)
    await primary(tree)
    expect(heading(tree)).toBe(flowCopy().time.question)
    expect(helpers().form.getValues('dueTime')).toBe('07:00')
    expect(proposedMarks(tree)).toBeGreaterThan(0)
    await primary(tree)
    expect(heading(tree)).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    await tap(tree, flowCopy().reminder.no)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00', emoji: '🪴' })
    await tap(tree, new RegExp(`^${flowCopy().summary.type}`))
    await tap(tree, new RegExp(`^${copy().habits.form.typeTask}`))
    await tap(tree, new RegExp(`^${flowCopy().summary.title}`))
    await primary(tree)
    expect(helpers().form.getValues('itemType')).toBe('task')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
    tree.unmount()
  })

  it('scenario 14: opens the When with a guessed month repeat in the free path, and keeps it with one press', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    expect(heading(tree)).toBe(flowCopy().when.question)
    expect(selectedWhenOptions(tree)).toEqual([])
    const free = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === flowCopy().when.freeLabel)
    expect((free?.props as { value?: string } | undefined)?.value).toContain(locale === 'en' ? 'every month' : 'todo mês')
    expect(proposedMarks(tree)).toBeGreaterThan(0)
    await primary(tree)
    expect(heading(tree)).toBe(flowCopy().time.question)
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
      expect(heading(tree)).toBe(flowCopy().time.question)
      const timeField = findInput(flowCopy().time.freeLabel)
      const timeWrapper = tree.hosts().find((node) => node.props.testID === 'proposed-field')!
      expect(outlines()).toBe(1)
      const timeFieldTag = (timeField.props as { __nativeTag?: number }).__nativeTag!
      void act(() => { __focusHost(timeFieldTag); (timeField.props as { onFocus?: () => void }).onFocus?.() })
      await typeFocused('09')
      await act(async () => { helpers().form.setValue('dueTime', '08:00'); await Promise.resolve() })
      const timeAfter = findInput(flowCopy().time.freeLabel)
      expect([timeAfter === timeField, __getFocusedNativeTag() === timeFieldTag, (timeAfter.props as { value?: string }).value, timeWrapper.props.testID, outlines()]).toEqual([true, true, '09:', undefined, 0])
    } finally {
      tree.unmount()
      __setTouchMode(true)
    }
  })

  it('scenario 14: asks the When with nothing selected when the free read gives nothing', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    expect(heading(tree)).toBe(flowCopy().when.question)
    expect(selectedWhenOptions(tree)).toEqual([])
    expect(proposedMarks(tree)).toBe(0)
    const free = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && node.props.accessibilityLabel === flowCopy().when.freeLabel)
    expect((free?.props as { value?: string } | undefined)?.value).toBe('')
    tree.unmount()
  })

  it('scenario 14: keeps a past route date on the When with an empty answer and opens the time step', async () => {
    const tree = renderNavigation(<Harness initial={{ dueDate: '2020-01-01' }} />)
    await phrase(tree, locale === 'en' ? 'call mom' : 'ligar para a mãe')
    expect(heading(tree)).toBe(flowCopy().when.question)
    const ghost = tree.hosts().find((node) => node.props.testID === 'button-ghost-sm' && textIn(node) === flowCopy().continue)!
    await act(async () => { press(ghost); await Promise.resolve(); await Promise.resolve() })
    expect(heading(tree)).toBe(flowCopy().time.question)
    expect(helpers().form.getValues()).toMatchObject({ dueDate: '2020-01-01' })
    tree.unmount()
  })

  it('scenario 14: proposes today, not every day, on the When of a task that held the daily repeat the free read proposed', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(control(tree, flowCopy().when.everyDay)?.props.accessibilityState).toMatchObject({ selected: true })
    await act(async () => { helpers().form.setValue('itemType', 'task'); helpers().form.setValue('dueDate', '2026-11-13'); await Promise.resolve() })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', frequencyUnit: 'Day', dueDate: '2026-11-13' })
    expect(heading(tree)).toBe(flowCopy().when.question)
    expect(control(tree, flowCopy().when.today)?.props.accessibilityState).toMatchObject({ selected: true })
    expect(control(tree, flowCopy().when.everyDay)?.props.accessibilityState).toMatchObject({ selected: false })
    tree.unmount()
  })

  it('scenario 14: keeps the time and the reminder when the type step on the summary changes a habit to a task', async () => {
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    await tap(tree, flowCopy().when.everyDay)
    await tap(tree, '08:00')
    await tap(tree, flowCopy().reminder.yes)
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', dueTime: '08:00', reminderEnabled: true })
    await tap(tree, new RegExp(`^${flowCopy().summary.type}`))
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
    expect(heading(tree)).toBe(flowCopy().when.question)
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
    expect(heading(tree)).toBe(flowCopy().time.question)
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

  it('shows the hint on an empty submit and stays on step 1', async () => {
    const tree = renderNavigation(<Harness />)
    await primary(tree)
    expect(tree.hosts().some((node) => String((node.props as { accessibilityHint?: string }).accessibilityHint ?? '').includes(flowCopy().what.hint))).toBe(true)
    expect(heading(tree)).toBe(flowCopy().what.question)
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
  async function openOptional(tree: Tree, id: keyof ReturnType<typeof flowCopy>['optional']) {
    await tap(tree, flowCopy().more)
    await tap(tree, new RegExp(`^${flowCopy().optional[id].replace('?', '\\?')}`))
    expect(heading(tree)).toBe(flowCopy().optional[id])
  }

  it('scenario 17: lists every optional question', async () => {
    const tree = await toSummary()
    await tap(tree, flowCopy().more)
    for (const id of ['description', 'checklist', 'subHabits', 'avoid', 'tags', 'goals', 'endDate'] as const) {
      expect(control(tree, new RegExp(`^${flowCopy().optional[id].replace('?', '\\?')}`))).toBeDefined()
    }
    tree.unmount()
  })

  it('scenario 17: writes the description, loads a template through the checklist step, hosts the sub-items and mounts the tag and goal steps', async () => {
    const tree = await toSummary()
    await openOptional(tree, 'description')
    await type(tree, flowCopy().optional.description, 'Antes do café')
    await primary(tree)
    expect(helpers().form.getValues('description')).toBe('Antes do café')
    await tap(tree, new RegExp(`^${flowCopy().optional.checklist.replace('?', '\\?')}`))
    await tap(tree, flowCopy().checklist.useTemplate)
    expect(heading(tree)).toBe(flowCopy().templates.question)
    await tap(tree, /^Manhã/)
    expect(helpers().form.getValues('checklistItems')).toEqual([{ text: 'Separar roupa', isChecked: false }])
    expect(heading(tree)).toBe(flowCopy().optional.checklist)
    await primary(tree)
    await tap(tree, new RegExp(`^${flowCopy().optional.subHabits.replace('?', '\\?')}`))
    expect(hasText(tree, 'sub-habit-editor')).toBe(true)
    await primary(tree)
    await tap(tree, new RegExp(`^${flowCopy().optional.tags.replace('?', '\\?')}`))
    expect(heading(tree)).toBe(flowCopy().optional.tags)
    await tap(tree, 'Saúde')
    expect(tree.hosts().some((node) => node.props.testID === 'option-card' && node.props.accessibilityLabel === 'Saúde' && node.props.accessibilityState?.selected === true)).toBe(true)
    await primary(tree)
    await tap(tree, new RegExp(`^${flowCopy().optional.goals.replace('?', '\\?')}`))
    expect(heading(tree)).toBe(flowCopy().optional.goals)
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
    expect(heading(tree)).toBe(flowCopy().optional.slipAlert)
    await primary(tree)
    expect(heading(tree)).toBe(flowCopy().more)
    tree.unmount()
  })

  it('scenario 17: adds and removes an end date', async () => {
    const tree = await toSummary()
    await openOptional(tree, 'endDate')
    await act(async () => { helpers().form.setValue('endDate', '2026-12-31', { shouldDirty: true }); await Promise.resolve() })
    expect(StyleSheet.flatten(tree.hosts().find((node) => node.props.testID === 'end-date-row')!.props.style)).toMatchObject({ gap: 12 })
    await tap(tree, flowCopy().optional.removeEndDate)
    expect(helpers().form.getValues('endDate')).toBe('')
    await tap(tree, flowCopy().optional.none)
    expect(heading(tree)).toBe(flowCopy().more)
    tree.unmount()
  })

  it('scenario 17: shows the parent question in edit only', async () => {
    const tree = renderNavigation(<Harness mode="edit" parentField={<Text>parent-picker</Text>} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(tree, flowCopy().more)
    await tap(tree, new RegExp(`^${flowCopy().optional.parent.replace('?', '\\?')}`))
    expect(hasText(tree, 'parent-picker')).toBe(true)
    tree.unmount()
  })

  const optionalRowName = (tree: Tree, id: 'tags' | 'goals' | 'subHabits' | 'parent') =>
    control(tree, new RegExp(`^${flowCopy().optional[id].replace('?', '\\?')}`))?.props.accessibilityLabel

  it('scenario 17: answers the tag, goal and sub-item rows with the names the person chose, never a count', async () => {
    const tree = renderNavigation(<Harness goalIds={['goal-1']} subHabitTitles={['Alongar', '  ', 'Beber água']} />)
    await phrase(tree, locale === 'en' ? 'run every day at 7' : 'correr todo dia às 7')
    await tap(tree, flowCopy().reminder.no)
    await openOptional(tree, 'tags')
    await tap(tree, 'Saúde')
    await primary(tree)
    expect(optionalRowName(tree, 'tags')).toBe(`${flowCopy().optional.tags} Saúde`)
    expect(optionalRowName(tree, 'goals')).toBe(`${flowCopy().optional.goals} Correr 5 km`)
    expect(optionalRowName(tree, 'subHabits')).toBe(`${flowCopy().optional.subHabits} ${locale === 'en' ? 'Alongar and Beber água' : 'Alongar e Beber água'}`)
    tree.unmount()
  })

  it('scenario 17: leaves the tag, goal and sub-item rows with no answer when the person chose none', async () => {
    const tree = await toSummary()
    await tap(tree, flowCopy().more)
    for (const id of ['tags', 'goals', 'subHabits'] as const) expect(optionalRowName(tree, id)).toBe(flowCopy().optional[id])
    tree.unmount()
  })

  it('scenario 17: names a linked goal the goal list does not hold from the links of the habit, and counts a goal with no name yet', async () => {
    const first = renderNavigation(<Harness mode="edit" goalIds={['goal-77', 'goal-1']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(first, flowCopy().more)
    expect(optionalRowName(first, 'goals')).toBe(`${flowCopy().optional.goals} ${locale === 'en' ? 'Ler 12 livros and Correr 5 km' : 'Ler 12 livros e Correr 5 km'}`)
    first.unmount()
    const second = renderNavigation(<Harness mode="edit" goalIds={['goal-77', 'goal-99']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(second, flowCopy().more)
    expect(optionalRowName(second, 'goals')).toBe(`${flowCopy().optional.goals} 2`)
    second.unmount()
  })

  it('scenario 17: answers the parent row with the parent the edit holds', async () => {
    const tree = renderNavigation(<Harness mode="edit" parentField={<Text>parent-picker</Text>} parentValue="Rotina da manhã" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(tree, flowCopy().more)
    expect(optionalRowName(tree, 'parent')).toBe(`${flowCopy().optional.parent} Rotina da manhã`)
    tree.unmount()
  })

  it.each([{ width: 412, style: { alignSelf: 'stretch' } }, { width: 1440, style: { alignSelf: 'center', maxWidth: 360 } }])('keeps the write action of the template question in the action slot: at most 360 wide in the centre from 1024 ($width px)', async ({ width, style }) => {
    __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
    const tree = renderNavigation(<Harness />)
    await phrase(tree, locale === 'en' ? 'call John' : 'ligar para o João')
    const slot = () => tree.hosts().filter((node) => node.props.testID === 'primary-action-slot')
    const slotWords = () => slot().map((node) => textIn(node))
    await tap(tree, flowCopy().when.noDate)
    await openOptional(tree, 'checklist')
    state.templates = []
    await tap(tree, flowCopy().checklist.useTemplate)
    expect(slotWords()).toEqual([flowCopy().templates.write])
    expect(StyleSheet.flatten(slot()[0]!.props.style)).toEqual(style)
    tree.unmount()
    __setWindowDimensions({ width: 412, height: 900, scale: 1, fontScale: 1 })
  })

  const optionCards = (tree: Tree) => tree.hosts().filter((node) => node.props.testID === 'option-card')
  const hostsWithRole = (tree: Tree, role: string) => tree.hosts().filter((node) => node.props.accessibilityRole === role)

  it('scenario 18: asks the reminder kind with one quick option for each kind and no switch, radio or second heading', async () => {
    const tree = await toSummary()
    await tap(tree, new RegExp(`^${flowCopy().summary.reminder},`))
    expect(heading(tree)).toBe(flowCopy().reminderKind.question)
    expect(optionCards(tree).map((option) => option.props.accessibilityLabel)).toEqual([flowCopy().reminderKind.scheduled, flowCopy().reminderKind.repeat, flowCopy().reminder.no])
    expect(optionCards(tree).map((option) => option.props.accessibilityState?.selected)).toEqual([false, false, true])
    expect(hostsWithRole(tree, 'switch')).toHaveLength(0)
    expect(hostsWithRole(tree, 'radio')).toHaveLength(0)
    expect(hostsWithRole(tree, 'header')).toHaveLength(1)
    await tap(tree, flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
    expect(hostsWithRole(tree, 'radio')).toHaveLength(0)
    expect(hostsWithRole(tree, 'header')).toHaveLength(1)
    tree.unmount()
  })

  it('scenario 18: turns the reminder off from the reminder kinds in one press and returns to the summary', async () => {
    const tree = await toSummary()
    await tap(tree, new RegExp(`^${flowCopy().summary.reminder},`))
    await tap(tree, flowCopy().reminderKind.scheduled)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    await tap(tree, flowCopy().reminder.no)
    expect(helpers().form.getValues('reminderEnabled')).toBe(false)
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    tree.unmount()
  })

  it('scenario 18: offers an undated item the repeat only', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    await tap(tree, new RegExp(`^${flowCopy().summary.reminder},`))
    expect(optionCards(tree).map((option) => option.props.accessibilityLabel)).toEqual([flowCopy().reminderKind.repeat, flowCopy().reminder.no])
    await tap(tree, flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues()).toMatchObject({ reminderEnabled: true, repeatReminder: { intervalMinutes: 30 } })
    expect(state.reminderTimes).toEqual([])
    tree.unmount()
  })

  const formCopy = () => copy().habits.form
  const removeActions = (tree: Tree) => tree.hosts().filter((node) => typeof node.props.onPress === 'function' && [formCopy().removeReminder, formCopy().removeScheduledReminder].includes(node.props.accessibilityLabel ?? ''))
  async function toReminderKinds() {
    const tree = await toSummary()
    await tap(tree, new RegExp(`^${flowCopy().summary.reminder},`))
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
    expect(optionCards(tree).find((option) => option.props.accessibilityLabel === flowCopy().reminderKind.scheduled)?.props.accessibilityState?.selected).toBe(true)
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
    expect(heading(tree)).toBe(flowCopy().confirm.question)
    tree.unmount()
  })


  it('opens the end time question from the length value and refuses an end before the start', async () => {
    const tree = await toSummary()
    await tap(tree, new RegExp(`^${flowCopy().summary.duration},`))
    expect(heading(tree)).toBe(flowCopy().duration.question)
    await act(async () => { helpers().form.setValue('dueEndTime', '06:00', { shouldDirty: true }); await Promise.resolve() })
    await primary(tree)
    expect(heading(tree)).toBe(flowCopy().duration.question)
    await tap(tree, flowCopy().duration.none)
    expect(helpers().form.getValues('dueEndTime')).toBe('')
    tree.unmount()
  })
})

describe.each(['pt-BR', 'en'] as const)('the monthly repeat and the conversation draft on Android in %s', (locale) => {
  beforeEach(async () => { await i18n.changeLanguage(locale) })

  it('scenario 5: picks days 1 and 15 of the month and notes the short months for day 31', async () => {
    const tree = renderNavigation(<Harness mode="edit" subHabits={false} initial={{ title: 'Pagar contas', itemType: 'habit', frequencyUnit: 'Month', frequencyQuantity: 1, isFlexible: false, dueDate: '2026-11-13', monthDays: [] }} />)
    await tap(tree, new RegExp(`^${flowCopy().summary.when},`))
    expect(heading(tree)).toBe(flowCopy().repeat.question)
    await tap(tree, '1')
    await tap(tree, '15')
    expect(helpers().form.getValues('monthDays')).toEqual(expect.arrayContaining([1, 15]))
    await tap(tree, '31')
    expect(hasText(tree, copy().habits.form.monthDaysShortMonth)).toBe(true)
    tree.unmount()
  })

  it('scenario 10: opens a conversation draft on the summary with the notice as the hint of the question', () => {
    const tree = renderNavigation(<GuidedFromConversation />)
    const question = tree.hosts().find((node) => node.props.accessibilityRole === 'header')
    expect(question?.props.children).toBe(flowCopy().confirm.question)
    expect((question?.props as { accessibilityHint?: string } | undefined)?.accessibilityHint).toBe((i18n.language === 'en' ? en : ptBR).habits.form.fromConversation)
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
    await tap(tree, ptBR.habits.flow.reminder.yes)
    const body = buildCreateHabitRequest(savedValues(), state.reminderTimes, [], [], [])
    const currentForm = { ...buildEmptyHabitFormValues(''), title: 'ligar para o João', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true }
    expect(body).toEqual(buildCreateHabitRequest(currentForm, [0, 15], [], [], []))
    expect(body).toMatchInlineSnapshot(`
      {
        "dueDate": "2026-11-14",
        "dueTime": "08:00",
        "isBadHabit": false,
        "relativeReminders": [
          {
            "minutesBefore": 0,
          },
          {
            "minutesBefore": 15,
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
    await tap(tree, /^Hora,/)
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
    expect(heading(tree)).toBe(ptBR.habits.flow.confirm.question)
    expect(helpers().form.formState.isDirty).toBe(false)
    await tap(tree, /^Hora,/)
    await tap(tree, '20:00')
    expect(heading(tree)).toBe(ptBR.habits.flow.confirm.question)
    expect(helpers().form.getValues()).toMatchObject({ title: 'Correr', frequencyUnit: 'Day', dueDate: '2026-11-13', dueTime: '20:00' })
    expect(state.read).not.toHaveBeenCalled()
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
    expect(summaryRow(tree, ptBR.habits.flow.summary.when)?.props.accessibilityLabel).toBe(`${ptBR.habits.flow.summary.when}, ${ptBR.habits.flow.summary.noDate}`)
    expect(summaryRow(tree, ptBR.habits.flow.summary.time)).toBeUndefined()
    tree.unmount()
  })
})

describe('the guided When question on Android before the account time zone is known', () => {
  beforeEach(async () => { await i18n.changeLanguage('en'); state.profileLoaded = false })

  const busy = (tree: Tree, name: string) => tree.hosts().find((node) => node.props.accessibilityLabel === name && node.props.accessibilityState !== undefined)?.props.accessibilityState as { busy?: boolean } | undefined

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
