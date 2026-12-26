import { useEffect, useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { NextIntlClientProvider } from 'next-intl'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { ONBOARDING_STARTERS, plainTitle, buildCreateHabitRequest, buildEmptyHabitFormValues, buildUpdateHabitRequest } from '@orbit/shared/utils'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'

const state = vi.hoisted(() => ({
  locale: 'pt-BR' as 'en' | 'pt-BR', read: vi.fn(), interpret: vi.fn(), helpers: null as unknown, online: true, pro: true, reducedMotion: false,
  goalToggle: vi.fn(), messagesUsed: 0, upgrade: vi.fn(), timeZone: 'UTC' as string | undefined, reminderTimes: [] as number[],
  templates: [{ id: 'template-1', name: 'Manhã', items: ['Separar roupa'] }],
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined), set: vi.fn() }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: state.timeZone === undefined ? undefined : { timeZone: state.timeZone, uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: state.messagesUsed, aiMessagesLimit: 5 } }),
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

const submit = vi.fn()
const close = vi.fn()
const helpers = () => state.helpers as ReturnType<typeof useHabitForm>
let queryClient: QueryClient

interface HarnessProps {
  mode?: 'create' | 'edit'; saveError?: string | null; lockedGeneral?: boolean | null; initial?: Record<string, unknown>; parentField?: ReactNode; subHabits?: boolean
  goalIds?: string[]; subHabitTitles?: string[]; parentValue?: string; linkedGoals?: { id: string; title: string }[]; onSuggestSetup?: GuidedHabitFields['onSuggestSetup']
}

function HarnessBody({ mode = 'create', saveError = null, lockedGeneral = null, initial = {}, parentField, subHabits = true, goalIds = [], subHabitTitles, parentValue, linkedGoals, onSuggestSetup }: Readonly<HarnessProps>) {
  const formHelpers = useHabitForm({ initialData: { dueDate: '', ...initial } })
  const tags = useTagSelection()
  const [reminderTimes, setReminderTimes] = useState([0, 15])
  const [pendingChecklistItem, setPendingChecklistItem] = useState('')
  useEffect(() => { state.helpers = formHelpers; state.reminderTimes = reminderTimes })
  const fields: GuidedHabitFields = {
    tags, selectedGoalIds: goalIds, atGoalLimit: false, onToggleGoal: state.goalToggle, reminderTimes, onReminderTimesChange: setReminderTimes, onUpgrade: state.upgrade, pendingChecklistItem, onPendingChecklistItemChange: setPendingChecklistItem,
    parentField, children: subHabits ? () => <p>sub-habit-editor</p> : undefined, subHabitTitles, parentValue, linkedGoals, onSuggestSetup,
  }
  return (
    <GuidedHabitFlow mode={mode} formHelpers={formHelpers} fields={fields} lockedGeneral={lockedGeneral} fromConversation={false} pending={false}
        saveError={saveError} createLabel="Criar tarefa" onSubmit={submit} onClose={close} />
  )
}

const Providers = ({ children }: Readonly<{ children: ReactNode }>) => (
  <QueryClientProvider client={queryClient}><NextIntlClientProvider locale={state.locale} messages={(state.locale === 'en' ? en : ptBR) as never} timeZone="UTC">{children}</NextIntlClientProvider></QueryClientProvider>
)
const Harness = (props: Readonly<HarnessProps>) => <Providers><HarnessBody {...props} /></Providers>


const copy = () => (state.locale === 'en' ? en : ptBR)
const flowCopy = () => copy().habits.flow
const formCopy = () => copy().habits.form
const text = (node: Element) => node.textContent.replaceAll(/\s+/g, ' ').trim()
const labelOf = (node: Element) => {
  const named = node.getAttribute('aria-label')
  if (named !== null) return named
  const clone = node.cloneNode(true) as Element
  clone.querySelectorAll('small').forEach((part) => part.remove())
  return text(clone)
}
const matches = (label: string, name: string | RegExp) => (typeof name === 'string' ? label === name || label.startsWith(`${name}, `) : name.test(label))
const controls = () => [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"], [role="checkbox"]')]
const control = (name: string | RegExp) => controls().find((node) => matches(labelOf(node), name))
const heading = () => text(document.querySelector('h1') ?? document.body)
const whatTitle = () => plainTitle(copy().habits.sentence.title)
const atSummary = () => heading() === flowCopy().confirm.question
const progress = () => screen.getByRole('progressbar').getAttribute('aria-label')
type Part = 'what' | 'type' | 'when' | 'time' | 'duration' | 'remind' | 'slip'
const partWord = (part: Part) => document.querySelector<HTMLElement>(`[data-sentence-word][data-part="${part}"]`)
const openPart = () => document.querySelector('[data-sentence-word][aria-expanded="true"]')?.getAttribute('data-part') ?? undefined
const asks = (part: Part, question: string) => heading() === question || openPart() === part
const showing = (question: string) => heading() === question
const checked = (name: string | RegExp) => control(name)?.getAttribute('aria-checked') === 'true'
const answers = () => [...document.querySelectorAll<HTMLElement>('[data-scene="answer"]')]
const selectedWhenOptions = () => Object.values(flowCopy().when).filter((label) => typeof label === 'string' && checked(label))
const proposedGroup = () => screen.queryByRole('group', { name: copy().habits.detail.proposed })
const optionalRowName = (id: keyof typeof MORE_NAMES) => { const row = control(moreRow(id)); return row ? [labelOf(row), text(row.querySelector('small') ?? document.createElement('i'))].filter(Boolean).join(', ') : undefined }
const MORE_NAMES = { description: () => formCopy().description, checklist: () => formCopy().checklist, subHabits: () => copy().habits.detail.inside, avoid: () => formCopy().avoidGroup, tags: () => formCopy().tags, goals: () => formCopy().goals, endDate: () => formCopy().ending, parent: () => flowCopy().optional.parentRow } as const
const moreRow = (id: keyof typeof MORE_NAMES) => new RegExp(`^${MORE_NAMES[id]().replace(/[?+.]/g, '\\$&')}(,|$)`)
const STORED = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' } as const
const presses = () => controls().map((node) => labelOf(node)).join(' | ')

async function tap(name: string | RegExp) {
  const target = control(name)
  if (!target) throw new Error(`no control named ${String(name)}; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(target) })
}
async function tapPart(part: Part) {
  const target = partWord(part)
  if (!target) throw new Error(`no word for ${part}; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(target) })
}
async function type(label: string, value: string) {
  await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }) })
}
async function submitField(label: string) {
  await act(async () => { fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' }) })
}
async function primary() {
  const action = document.querySelector<HTMLElement>('[data-scene="ways"] button[data-variant="primary"]')
  if (!action) throw new Error(`no primary action; heading "${heading()}"; found: ${presses()}`)
  await act(async () => { fireEvent.click(action) })
}
async function phrase(value: string) {
  await type(flowCopy().what.label, value)
  await primary()
}
async function remind() {
  await tap(copy().habits.sentence.atTime)
  await primary()
}
async function openReminderDoor() {
  await tap(flowCopy().more)
  await tap(new RegExp(`^${flowCopy().summary.reminder}(,|$)`))
}
async function openOptional(id: keyof typeof MORE_NAMES) {
  await tap(flowCopy().more)
  await tap(moreRow(id))
  if (id !== 'subHabits' && id !== 'parent') expect(showing(flowCopy().optional[id])).toBe(true)
}
const fixedHour = async (steps: number) => {
  const ruler = screen.getByRole('slider', { name: copy().habits.sentence.hourLabel })
  for (let step = 0; step < steps; step += 1) await act(async () => { fireEvent.keyDown(ruler, { key: 'ArrowRight' }) })
  return ruler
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
  state.goalToggle.mockReset()
  state.upgrade.mockReset()
  state.templates = [{ id: 'template-1', name: 'Manhã', items: ['Separar roupa'] }]
  submit.mockReset()
  close.mockReset()
  vi.useFakeTimers({ now: new Date('2026-11-13T12:00:00Z'), toFake: ['Date'] })
  stubApi()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: state.reducedMotion && query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => { queryClient.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

const word = (en_: string, pt: string) => (state.locale === 'en' ? en_ : pt)

describe.each([
  ['pt-BR', false], ['en', false], ['pt-BR', true], ['en', true],
] as const)('the guided create flow in %s, reduced motion %s', (locale, reducedMotion) => {
  beforeEach(() => { state.locale = locale; state.reducedMotion = reducedMotion })

  it('asks the question in the words of the person and names the progress', () => {
    render(<Harness />)
    expect(heading()).toBe(whatTitle())
    expect(progress()).toMatch(/^(Passo|Step) 1 (de|of) \d$/)
  })

  it('scenario 1: answers a task with a date, a time and a reminder and creates once', async () => {
    render(<Harness />)
    await phrase(word('call John', 'ligar para o João'))
    await tap(flowCopy().when.tomorrow)
    await tap('08:00')
    await remind()
    expect(atSummary()).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true })
    await primary()
    expect(submit).toHaveBeenCalledWith({ stepCount: 5, usedAiRead: false })
  })

  it('scenario 2: keeps an undated task in General and asks no time', async () => {
    render(<Harness />)
    await phrase(word('tidy the garage', 'arrumar a garagem'))
    await tap(flowCopy().when.noDate)
    expect(helpers().isGeneral).toBe(true)
    expect(helpers().form.getValues('dueDate')).toBe('')
    expect(atSummary()).toBe(true)
  })

  it('scenario 3: reaches the reminder and then the summary from one phrase that holds the repeat and the time', async () => {
    render(<Harness />)
    await phrase(word('take my pills every day at 8', 'tomar remédio todo dia às 8'))
    expect(progress()).toMatch(/^(Passo|Step) 4 (de|of) 5$/)
    await remind()
    expect(atSummary()).toBe(true)
    expect(state.read).not.toHaveBeenCalled()
  })

  it('scenario 4: sets a count habit in the repeat step and corrects it with the stepper', async () => {
    render(<Harness />)
    await phrase(word('gym 3 times a week', 'academia 3 vezes por semana'))
    await tap(flowCopy().time.none)
    await tapPart('when')
    expect(asks('when', flowCopy().repeat.question)).toBe(true)
    const before = helpers().form.getValues('frequencyQuantity') ?? 0
    await tap(formCopy().moreOften)
    expect(helpers().form.getValues('frequencyQuantity')).toBe(before + 1)
  })

  it('scenario 4b: opens a daily habit on its days, picks a day and repeats it every two weeks', async () => {
    render(<Harness mode="edit" initial={STORED} />)
    await tapPart('when')
    expect(checked(flowCopy().repeat.everyN)).toBe(true)
    expect(screen.getByText(formCopy().habitStartDate)).toBeInTheDocument()
    await tap(state.locale === 'en' ? 'Sunday' : 'Domingo')
    expect(helpers().form.getValues('days')).toHaveLength(6)
    await tap(formCopy().repeatMore)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, isFlexible: false, intervalWeeks: 2 })
  })

  it('scenario 4c: counts days between repeats, then goes back to the days', async () => {
    render(<Harness mode="edit" initial={{ ...STORED, days: ['Monday'], intervalWeeks: 2 }} />)
    await tapPart('when')
    expect(checked(flowCopy().repeat.everyN)).toBe(true)
    await tap(formCopy().every)
    await tap(formCopy().moreOften)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 2, isFlexible: false, days: [], intervalWeeks: 1 })
    await tap(flowCopy().repeat.everyN)
    expect(checked(flowCopy().repeat.everyN)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 1, isFlexible: false })
    await tap(flowCopy().repeat.timesIn)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 3, isFlexible: true })
  })

  it('scenario 4d: keeps the month of a count habit when the person raises the count', async () => {
    render(<Harness mode="edit" initial={{ ...STORED, isFlexible: true, frequencyUnit: 'Month', frequencyQuantity: 3 }} />)
    await tapPart('when')
    await tap(formCopy().moreOften)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Month', frequencyQuantity: 4, isFlexible: true })
  })

  it('scenario 4e: types the count of a repeat', async () => {
    render(<Harness mode="edit" initial={{ ...STORED, frequencyQuantity: 2 }} />)
    await tapPart('when')
    await type(formCopy().frequency, '90')
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Day', frequencyQuantity: 90, isFlexible: false })
    await type(formCopy().frequency, '')
    expect(helpers().form.getValues('frequencyQuantity')).toBe(90)
  })

  it('scenario 4e2: shows the count that is saved after the kind of repeat changes', async () => {
    render(<Harness mode="edit" initial={{ ...STORED, isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3 }} />)
    await tapPart('when')
    await type(copy().onboarding.flow.guided.quantity.question, '5')
    await tap(formCopy().every)
    expect(helpers().form.getValues()).toMatchObject({ frequencyQuantity: 1, isFlexible: false })
    expect(screen.getByLabelText(formCopy().frequency)).toHaveValue('1')
  })

  it('scenario 4f: Orbit fills the repeat, over the days the person chose before, and the line states the cost', async () => {
    const suggest = vi.fn(async () => {
      expect(helpers().form.getValues('itemType')).toBe('habit')
      for (const [field, value] of [['frequencyUnit', 'Week'], ['frequencyQuantity', 3], ['isFlexible', true]] as const) helpers().form.setValue(field, value)
      return { setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 }
    })
    render(<Harness mode="edit" initial={{ ...STORED, days: ['Monday'] }} onSuggestSetup={suggest} />)
    await tapPart('when')
    expect(screen.getByText(state.locale === 'en' ? "Uses 1 of today's 5 messages." : 'Usa 1 das 5 mensagens de hoje.')).toBeInTheDocument()
    await tap(formCopy().askAstra)
    expect(suggest).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(checked(flowCopy().repeat.timesIn)).toBe(true))
  })

  it('scenario 4g: offers no suggestion of the repeat with no message left', async () => {
    state.messagesUsed = 5
    render(<Harness mode="edit" initial={STORED} onSuggestSetup={vi.fn()} />)
    await tapPart('when')
    expect(control(formCopy().askAstra)).toBeUndefined()
    expect(screen.getByText(state.locale === 'en' ? /Today's 5 AI messages are used/ : /As 5 mensagens de IA de hoje foram usadas/)).toBeInTheDocument()
  })

  it('asks for the habit before it suggests an emoji', async () => {
    render(<Harness />)
    await tap(formCopy().emojiSuggest)
    expect(screen.getByText(flowCopy().what.hint)).toBeInTheDocument()
    expect(state.read).not.toHaveBeenCalled()
  })

  it.each(['failed', 'empty'] as const)('tells the person when Orbit gives no emoji, %s', async (why) => {
    if (why === 'failed') state.read.mockRejectedValue(new Error('The server is not available.'))
    render(<Harness />)
    await type(flowCopy().what.label, word('gym', 'academia'))
    await tap(formCopy().emojiSuggest)
    expect(await screen.findByText(why === 'failed' ? formCopy().aiSuggestError : formCopy().aiSuggestEmpty)).toBeInTheDocument()
  })

  it('scenario 6: keeps unreadable words open, refuses a past day and reads a day in words', async () => {
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await type(flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(flowCopy().when.freeLabel)
    expect(screen.getByText(flowCopy().when.unresolved)).toBeInTheDocument()
    await type(flowCopy().when.freeLabel, '2026-11-01')
    await submitField(flowCopy().when.freeLabel)
    expect(screen.getByText(flowCopy().when.past)).toBeInTheDocument()
    expect(asks('when', flowCopy().when.question)).toBe(true)
    await type(flowCopy().when.freeLabel, word('the 20th', 'dia 20'))
    await submitField(flowCopy().when.freeLabel)
    expect(helpers().form.getValues('dueDate')).toBe('2026-11-20')
  })

  it('scenario 6c: asks Orbit for a day the device cannot read and answers the question with it', async () => {
    state.interpret.mockResolvedValue({ date: '2026-11-25', referenceDate: '2026-11-13' })
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await type(flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(flowCopy().when.freeLabel)
    expect(state.interpret).toHaveBeenCalledExactlyOnceWith({ phrase: 'quando der vontade', language: locale })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '2026-11-25' })
    expect(heading()).not.toBe(flowCopy().when.question)
  })

  it.each(['an option', 'the calendar'])('scenario 6b: drops the unreadable words and their line once the person answers with %s', async (answer) => {
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await type(flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(flowCopy().when.freeLabel)
    if (answer === 'an option') await tap(flowCopy().when.tomorrow)
    else {
      await tap(copy().nav.calendar)
      await tap(new RegExp(`^${flowCopy().when.calendar},`))
      await act(async () => { fireEvent.click(document.querySelector('button[data-day="2026-11-20"]')!) })
      expect(helpers().form.getValues('dueDate')).toBe('2026-11-20')
    }
    await tap(flowCopy().back)
    expect((screen.getByLabelText(flowCopy().when.freeLabel) as HTMLInputElement).value).toBe('')
    expect(screen.queryByText(flowCopy().when.unresolved)).not.toBeInTheDocument()
  })

  it('scenario 6d: keeps the question open with the unresolved line when Orbit finds no day, and asks nothing while it cannot read', async () => {
    for (const cannotRead of [() => { state.online = false }, () => { state.messagesUsed = 5 }]) {
      state.interpret.mockClear()
      state.online = true
      state.messagesUsed = 0
      cannotRead()
      const view = render(<Harness />)
      await phrase(word('call the bank', 'ligar para o banco'))
      await type(flowCopy().when.freeLabel, 'quando der vontade')
      await submitField(flowCopy().when.freeLabel)
      expect(state.interpret).not.toHaveBeenCalled()
      expect(screen.getByText(flowCopy().when.unresolved)).toBeInTheDocument()
      view.unmount()
    }
    state.online = true
    state.messagesUsed = 0
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await type(flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(flowCopy().when.freeLabel)
    expect(state.interpret).toHaveBeenCalledOnce()
    expect(screen.getByText(flowCopy().when.unresolved)).toBeInTheDocument()
    expect(asks('when', flowCopy().when.question)).toBe(true)
  })

  it('scenario 6e: states the budget line when the daily budget of Orbit is spent', async () => {
    state.interpret.mockRejectedValue(Object.assign(new Error('budget'), { errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }))
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await type(flowCopy().when.freeLabel, 'quando der vontade')
    await submitField(flowCopy().when.freeLabel)
    expect(screen.getByText(formCopy().dateBudgetReached)).toBeInTheDocument()
    expect(asks('when', flowCopy().when.question)).toBe(true)
  })

  it('scenario 6b: shows the next weekday under the typed words as the person types, before Continue, and changes the form only on Continue', async () => {
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await type(flowCopy().when.freeLabel, word('friday', 'sexta'))
    expect(screen.getByText(word('Friday, November 20', 'sexta-feira, 20 de novembro'))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: new RegExp(`^${flowCopy().when.calendar},`) })).toBeNull()
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '' })
    expect(asks('when', flowCopy().when.question)).toBe(true)
    await type(flowCopy().when.freeLabel, word('every friday', 'toda sexta'))
    await submitField(flowCopy().when.freeLabel)
    expect(helpers().form.getValues('itemType')).toBe('habit')
  })

  it('scenario 7: skips the date question under a General parent and shows the lock', async () => {
    render(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(word('pack the bag', 'arrumar a mala'))
    expect(atSummary()).toBe(true)
    const whenWord = partWord('when')!
    expect(whenWord).toHaveAttribute('aria-label', `${copy().habits.sentence.change.replace('{text}', copy().habits.sentence.noDate)}, ${copy().common.locked}`)
    expect(whenWord).toHaveAttribute('aria-disabled', 'true')
    expect(whenWord).toHaveAttribute('aria-expanded', 'false')
  })

  it.each([['t', 'task'], ['Beber dois litros de água antes do almoço', 'habit']] as const)('renders the summary %s as one sentence with a word for each answer, a way to more options and no mono values', (title, itemType) => {
    const task = itemType === 'task'
    render(<Harness mode="edit" subHabits={false} initial={{ title, itemType, frequencyUnit: task ? null : 'Day', frequencyQuantity: task ? null : 1, dueDate: '2026-11-14', dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true }} />)
    expect(atSummary()).toBe(true)
    const words = (['what', 'when', 'time', 'duration', 'remind'] as const).map((part) => partWord(part)?.getAttribute('aria-label'))
    expect(words.every((label) => typeof label === 'string' && label.length > 0)).toBe(true)
    expect(words[0]).toBe(copy().habits.sentence.change.replace('{text}', title.charAt(0).toLocaleLowerCase(locale) + title.slice(1)))
    expect(String(words[2])).toContain('08:00')
    expect(partWord('type')).toBeNull()
    expect(control(flowCopy().more)).toBeDefined()
    expect(document.body.innerHTML).not.toMatch(/font-mono|var\(--font-mono\)/)
  })

  describe('the press on the summary', () => {
    type Words = ReturnType<typeof flowCopy>
    const dated = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true }
    const renderSummary = () => render(<Harness mode="edit" subHabits={false} initial={dated} />)

    it.each([
      ['when', 'when', (m: Words) => m.repeat.question, (m: Words) => m.continue],
      ['time', 'time', (m: Words) => m.time.question, (m: Words) => m.time.none],
      ['duration', 'duration', (m: Words) => m.duration.question, (m: Words) => m.duration.none],
      ['reminder', 'remind', (m: Words) => m.reminderKind.question, (m: Words) => m.reminder.no],
    ] as const)('opens the step of the %s word and returns to the summary after the answer', async (_name, part, question, answer) => {
      renderSummary()
      await tapPart(part)
      expect(asks(part, question(flowCopy()))).toBe(true)
      if (part === 'when') await primary()
      else await tap(answer(flowCopy()))
      if (part === 'duration') await primary()
      expect(atSummary()).toBe(true)
    })

    it('opens the type step from the more options, and returns to them after the answer', async () => {
      renderSummary()
      await tap(flowCopy().more)
      await tap(flowCopy().summary.type)
      expect(showing(flowCopy().type.question)).toBe(true)
      await tap(new RegExp(`^${formCopy().typeTask}`))
      expect(helpers().form.getValues('itemType')).toBe('task')
      expect(atSummary() || showing(flowCopy().more)).toBe(true)
    })

    it('opens the what step from the title and the more options from the link', async () => {
      renderSummary()
      await tapPart('what')
      expect(asks('what', flowCopy().what.question)).toBe(true)
      await tap(flowCopy().back)
      expect(atSummary()).toBe(true)
      await tap(flowCopy().more)
      expect(showing(flowCopy().more)).toBe(true)
    })

    it('opens no step from the locked When word', async () => {
      render(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task', title: 'Arrumar a mala' }} mode="edit" subHabits={false} />)
      const locked = partWord('when')!
      expect(locked).toHaveAttribute('aria-disabled', 'true')
      expect(labelOf(locked).endsWith(copy().common.locked)).toBe(true)
      await act(async () => { fireEvent.click(locked) })
      expect(atSummary()).toBe(true)
    })
  })

  it('scenario 2: offers no time and no length on the summary after the answer no date', async () => {
    render(<Harness />)
    await phrase(word('tidy the garage', 'arrumar a garagem'))
    await tap(flowCopy().when.noDate)
    expect(atSummary()).toBe(true)
    expect(partWord('time')).toBeNull()
    expect(partWord('duration')).toBeNull()
  })

  it('scenario 7: offers no time on the summary under a General parent', async () => {
    render(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(word('pack the bag', 'arrumar a mala'))
    expect(atSummary()).toBe(true)
    expect(partWord('time')).toBeNull()
  })

  it('scenario 11: closes from step 1 and keeps the back slot empty there', async () => {
    render(<Harness />)
    expect(control(flowCopy().back)).toBeUndefined()
    await tap(flowCopy().close)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('scenario 12: resets the answers that an edited phrase covers and keeps the others', async () => {
    render(<Harness />)
    await phrase(word('call John', 'ligar para o João'))
    await tap(flowCopy().when.today)
    await tap(flowCopy().back)
    await tap(flowCopy().back)
    await phrase(word('call John at 9', 'ligar para o João às 9'))
    expect(helpers().form.getValues('dueTime')).toBe('09:00')
    expect(heading()).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
  })

  it('scenario 13: keeps the summary with the server message and opens the step of a field error', async () => {
    render(<Harness saveError="Servidor indisponível" />)
    await phrase(word('take my pills every day at 8', 'tomar remédio todo dia às 8'))
    await tap(flowCopy().reminder.no)
    expect(screen.getByText('Servidor indisponível')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await act(async () => { helpers().reportBackendErrors({ status: 400, data: { errors: { Title: ['Too long'] } } }) })
    expect(heading()).toBe(whatTitle())
  })

  it('scenario 14: asks the remaining questions with no error after a miss and a failed call, and reads one phrase once', async () => {
    state.read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await tap(flowCopy().back)
    await primary()
    expect(state.read).toHaveBeenCalledTimes(1)
    await tap(flowCopy().back)
    await phrase(word('water the big plants', 'regar as plantas grandes'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(state.read).toHaveBeenCalledTimes(2)
  })

  it('moves the focus to the question once on each step change, a return to the first step included', async () => {
    render(<Harness />)
    await phrase(word('call John', 'ligar para o João'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(document.activeElement).toBe(document.querySelector('h1'))
    await tap(flowCopy().back)
    expect(heading()).toBe(whatTitle())
    expect(document.activeElement).toBe(document.querySelector('h1'))
  })

  it('scenario 14: opens the When at once while the free read runs, and the late read marks its proposal with no change of step', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    expect(state.read).toHaveBeenCalledTimes(1)
    expect(asks('when', flowCopy().when.question)).toBe(true)
    const everyDay = control(flowCopy().when.everyDay)
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00' })
    expect(control(flowCopy().when.everyDay)).toBe(everyDay)
    expect(everyDay).toHaveAttribute('aria-checked', 'true')
  })

  it('scenario 14: keeps a time that the person started to set when a late read proposes another time', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    await tap(flowCopy().when.everyDay)
    expect(asks('time', flowCopy().time.question)).toBe(true)
    await fixedHour(1)
    const chosen = helpers().form.getValues('dueTime')
    expect(chosen).toBeTruthy()
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues('dueTime')).toBe(chosen)
    expect(chosen).not.toBe('07:00')
  })

  it('scenario 14: drops a read that arrives after the person changed the phrase', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    await tap(flowCopy().back)
    await type(flowCopy().what.label, word('call John', 'ligar para o João'))
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(heading()).toBe(whatTitle())
    expect(helpers().form.getValues('itemType')).not.toBe('habit')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
    expect(helpers().form.getValues('dueTime') ?? '').toBe('')
  })

  it('scenario 14: keeps the open step when a read arrives after a server error opened another step', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    await act(async () => { helpers().reportBackendErrors({ status: 400, data: { errors: { Description: ['Too long'] } } }) })
    const leftTo = heading()
    expect(leftTo).not.toBe(whatTitle())
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(heading()).toBe(leftTo)
  })

  it('scenario 14: asks the When and the time with the free read proposed on each, keeps both with one press, and keeps a deliberate task on a later read', async () => {
    state.read.mockResolvedValue({ read: true, emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(checked(flowCopy().when.everyDay)).toBe(true)
    await primary()
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues('dueTime')).toBe('07:00')
    expect(screen.getByRole('slider', { name: copy().habits.sentence.hourLabel })).toHaveAttribute('aria-valuetext', '07:00')
    await primary()
    expect(heading()).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    await tap(flowCopy().reminder.no)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00', emoji: '🪴' })
    await tap(flowCopy().more)
    await tap(flowCopy().summary.type)
    await tap(new RegExp(`^${formCopy().typeTask}`))
    await tapPart('what')
    await primary()
    expect(helpers().form.getValues('itemType')).toBe('task')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
  })

  it('scenario 14: opens the When with a guessed month repeat in the free path, and keeps it with one press', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(selectedWhenOptions()).toEqual([])
    const free = screen.getByLabelText(flowCopy().when.freeLabel) as HTMLInputElement
    expect(free.value).toContain(word('every month', 'todo mês'))
    expect(proposedGroup()).toContainElement(free)
    await primary()
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Month' })
  })

  it('keeps the words field mounted and focused with all typed letters when changing a proposal', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:30', subHabits: [], checklistItems: [] })
    const user = userEvent.setup()
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    const free = screen.getByLabelText(flowCopy().when.freeLabel) as HTMLInputElement
    const whenWrapper = free.closest('fieldset')!
    expect(whenWrapper).toHaveAttribute('data-proposed')
    free.focus()
    free.setSelectionRange(0, free.value.length)
    await user.keyboard('sexta')
    expect([screen.getByLabelText(flowCopy().when.freeLabel) === free, document.activeElement === free, free.value, free.closest('fieldset') === whenWrapper, whenWrapper.hasAttribute('data-proposed')]).toEqual([true, true, 'sexta', true, false])
    await tap(flowCopy().when.everyDay)
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues('dueTime')).toBe('07:30')
  })

  it.each(['today', 'tomorrow', 'everyDay', 'noDate'] as const)('marks the pressed answer "%s", and no other, when the person goes back to the When', async (choice) => {
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    await tap(flowCopy().when[choice])
    await tap(flowCopy().back)
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(answers().filter((node) => node.getAttribute('aria-checked') === 'true').map(labelOf)).toEqual([flowCopy().when[choice]])
  })

  it('marks the stored answer when the person opens the When of an edit', async () => {
    render(<Harness mode="edit" initial={{ title: 'Correr', itemType: 'task', isGeneral: true }} />)
    await tapPart('when')
    expect(selectedWhenOptions()).toEqual([flowCopy().when.noDate])
  })

  it('holds each weekday that the person chooses on the repeat step, and then asks the time', async () => {
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    await tap(copy().onboarding.flow.guided.mode.fixed)
    await tap(flowCopy().repeat.everyN)
    await tap(copy().dates.daysLong.monday)
    await tap(copy().dates.daysLong.wednesday)
    expect(checked(flowCopy().repeat.everyN)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isFlexible: false, frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday', 'Wednesday'] })
    await primary()
    expect(helpers().form.getValues('dueDate')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(asks('time', flowCopy().time.question)).toBe(true)
  })

  it('counts the days of "every N days" with the stepper and keeps that mode', async () => {
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    await tap(copy().onboarding.flow.guided.mode.fixed)
    await tap(formCopy().every)
    await tap(formCopy().moreOften)
    expect(checked(formCopy().every)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isFlexible: false, frequencyUnit: 'Day', frequencyQuantity: 2 })
    await primary()
    expect(asks('time', flowCopy().time.question)).toBe(true)
  })

  it('leaves the repeat step after a count in a week, and comes back to it with one press', async () => {
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    await tap(copy().onboarding.flow.guided.mode.fixed)
    await tap(flowCopy().repeat.timesIn)
    await primary()
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3 })
    await tap(flowCopy().back)
    expect(asks('when', flowCopy().when.question)).toBe(true)
  })

  it('opens the weekdays of a stored habit on the days it holds', async () => {
    render(<Harness mode="edit" initial={{ ...STORED, days: ['Monday', 'Wednesday'] }} />)
    await tapPart('when')
    expect(checked(flowCopy().repeat.everyN)).toBe(true)
    await tap(copy().dates.daysLong.friday)
    expect(helpers().form.getValues('days')).toEqual(['Monday', 'Wednesday', 'Friday'])
    await primary()
    expect(atSummary()).toBe(true)
  })

  it('scenario 14: asks the When with nothing selected when the free read gives nothing', async () => {
    render(<Harness />)
    await phrase(word('send money to the bank', 'mandar dinheiro do nubank'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(selectedWhenOptions()).toEqual([])
    expect(proposedGroup()).toBeNull()
    expect((screen.getByLabelText(flowCopy().when.freeLabel) as HTMLInputElement).value).toBe('')
  })

  it('scenario 14: keeps a past route date on the When with an empty answer and opens the time step', async () => {
    render(<Harness initial={{ dueDate: '2020-01-01' }} />)
    await phrase(word('call mom', 'ligar para a mãe'))
    expect(asks('when', flowCopy().when.question)).toBe(true)
    await tap(flowCopy().continue)
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ dueDate: '2020-01-01' })
  })

  it('scenario 14: proposes today, not every day, on the When of a task that held the daily repeat the free read proposed', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    expect(checked(flowCopy().when.everyDay)).toBe(true)
    await act(async () => { helpers().form.setValue('itemType', 'task'); helpers().form.setValue('dueDate', '2026-11-13') })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', frequencyUnit: 'Day', dueDate: '2026-11-13' })
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(checked(flowCopy().when.today)).toBe(true)
    expect(checked(flowCopy().when.everyDay)).toBe(false)
  })

  it('scenario 14: proposes the emoji of the free read and marks a used read', async () => {
    state.read.mockResolvedValue({ read: true, emoji: '🪴', frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    expect(helpers().form.getValues('emoji')).toBe('🪴')
    await tap(flowCopy().when.noDate)
    await primary()
    expect(submit).toHaveBeenCalledWith({ stepCount: 3, usedAiRead: true })
  })

  it('scenario 14: keeps the time and the reminder when the type step on the summary changes a habit to a task', async () => {
    render(<Harness />)
    await phrase(word('call John', 'ligar para o João'))
    await tap(flowCopy().when.everyDay)
    await tap('08:00')
    await remind()
    expect(atSummary()).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', dueTime: '08:00', reminderEnabled: true })
    await tap(flowCopy().more)
    await tap(flowCopy().summary.type)
    await tap(new RegExp(`^${formCopy().typeTask}`))
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueTime: '08:00', reminderEnabled: true })
  })

  it('scenario 15: reads on the device offline, names the state and calls no reader', async () => {
    state.online = false
    render(<Harness />)
    expect(screen.getByText(flowCopy().orbit.offline)).toBeInTheDocument()
    await phrase(word('water the plants', 'regar as plantas'))
    expect(state.read).not.toHaveBeenCalled()
    expect(asks('when', flowCopy().when.question)).toBe(true)
  })

  it('scenario 16: creates at the message limit with no upsell', async () => {
    state.messagesUsed = 5
    render(<Harness />)
    await phrase(word('water the plants', 'regar as plantas'))
    await tap(flowCopy().when.noDate)
    expect(document.body.textContent).not.toMatch(/Pro\b|upgrade|limite|limit/i)
    await primary()
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('scenario 19: advances one step on a double press of an option', async () => {
    render(<Harness />)
    await phrase(word('call John', 'ligar para o João'))
    const today = control(flowCopy().when.today)!
    await act(async () => { today.click(); today.click() })
    expect(asks('time', flowCopy().time.question)).toBe(true)
  })

  it('answers the phrase step with Enter, as the primary action does, and leaves Shift+Enter to the field', async () => {
    render(<Harness />)
    const field = () => screen.getByLabelText(flowCopy().what.label)
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
    expect(screen.getByText(flowCopy().what.hint)).toBeInTheDocument()
    await type(flowCopy().what.label, word('Read', 'Ler'))
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true }) })
    expect(heading()).toBe(whatTitle())
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
    expect(heading()).not.toBe(whatTitle())
  })

  it('shows the hint and focuses the phrase field on an empty submit', async () => {
    render(<Harness />)
    await primary()
    expect(screen.getByText(flowCopy().what.hint)).toBeInTheDocument()
    expect(screen.getByLabelText(flowCopy().what.label)).toHaveFocus()
    expect(heading()).toBe(whatTitle())
  })

  it('marks the words the device read in the shared phrase field and names them in the Orbit line', async () => {
    render(<Harness />)
    expect(screen.getByText(flowCopy().what.lineEmpty)).toBeInTheDocument()
    await type(flowCopy().what.label, word('take my pills every day at 8', 'tomar remédio todo dia às 8'))
    const parts = word('every day at 08:00', 'todo dia às 08:00')
    expect(screen.getByText(flowCopy().what.lineUnderstood.replace('{parts}', parts))).toBeInTheDocument()
    const marks = screen.getByRole('list', { name: formCopy().understood })
    expect(within(marks).getAllByRole('listitem').map((item) => item.textContent)).toEqual(word('every day|at 8', 'todo dia|às 8').split('|'))
    expect(screen.getByLabelText(flowCopy().what.label)).toHaveAttribute('maxlength', '200')
  })
})

describe.each(['pt-BR', 'en'] as const)('the detail questions in %s', (locale) => {
  beforeEach(() => { state.locale = locale; state.reducedMotion = false })

  async function toSummary() {
    render(<Harness />)
    await phrase(word('run every day at 7', 'correr todo dia às 7'))
    await tap(flowCopy().reminder.no)
  }
  const storedWithoutReminder = () => render(<Harness mode="edit" subHabits={false} initial={STORED} />)

  it('scenario 17: lists every optional question', async () => {
    await toSummary()
    await tap(flowCopy().more)
    for (const id of ['description', 'checklist', 'subHabits', 'avoid', 'tags', 'goals', 'endDate'] as const) expect(control(moreRow(id))).toBeDefined()
  })

  it('scenario 17: writes the description, loads a template through the checklist step, hosts the sub-items and mounts the tag and goal steps', async () => {
    await toSummary()
    await openOptional('description')
    await type(flowCopy().optional.description, 'Antes do café')
    await primary()
    expect(helpers().form.getValues('description')).toBe('Antes do café')
    await tap(moreRow('checklist'))
    await tap(flowCopy().checklist.useTemplate)
    expect(showing(flowCopy().templates.question)).toBe(true)
    await tap(/^Manhã/)
    expect(helpers().form.getValues('checklistItems')).toEqual([{ text: 'Separar roupa', isChecked: false }])
    expect(showing(flowCopy().optional.checklist)).toBe(true)
    await primary()
    await tap(moreRow('subHabits'))
    expect(screen.getByText('sub-habit-editor')).toBeInTheDocument()
    await primary()
    await tap(moreRow('tags'))
    expect(showing(flowCopy().optional.tags)).toBe(true)
    await tap('Saúde')
    expect(checked('Saúde')).toBe(true)
    await primary()
    await tap(moreRow('goals'))
    expect(showing(flowCopy().optional.goals)).toBe(true)
    await tap(/^Correr 5 km/)
    expect(state.goalToggle).toHaveBeenCalledWith('goal-1')
  })

  it.each([true, false])('scenario 17: asks for the slip alert after a habit to avoid, with Pro %s', async (pro) => {
    state.pro = pro
    await toSummary()
    await openOptional('avoid')
    await tap(flowCopy().optional.yes)
    expect(helpers().form.getValues('isBadHabit')).toBe(true)
    expect(showing(flowCopy().optional.slipAlert)).toBe(true)
    await tap(flowCopy().optional.yes)
    if (pro) {
      expect(helpers().form.getValues('slipAlertEnabled')).toBe(true)
      expect(showing(flowCopy().more)).toBe(true)
    } else {
      expect(helpers().form.getValues('slipAlertEnabled')).toBeFalsy()
      expect(showing(flowCopy().optional.slipAlert)).toBe(true)
    }
  })

  it('scenario 17: chooses an end date from the words and never removes it', async () => {
    await toSummary()
    await openOptional('endDate')
    await act(async () => { helpers().form.setValue('endDate', '2026-12-31', { shouldDirty: true }) })
    expect(checked(copy().habits.sentence.chooseDay)).toBe(true)
    await tap(copy().habits.sentence.never)
    expect(helpers().form.getValues('endDate')).toBe('')
    expect(showing(flowCopy().more)).toBe(true)
  })

  it('scenario 17: an arrow key moves between the answers of the avoid, slip alert and end date steps, and stays on the step', async () => {
    state.pro = true
    const arrowFrom = async (name: string) => { await act(async () => { fireEvent.keyDown(control(name)!, { key: 'ArrowDown' }) }) }
    await toSummary()
    await openOptional('avoid')
    await arrowFrom(flowCopy().optional.no)
    expect(helpers().form.getValues('isBadHabit')).toBe(true)
    expect(showing(flowCopy().optional.avoid)).toBe(true)
    await tap(flowCopy().optional.yes)
    await arrowFrom(flowCopy().optional.no)
    expect(helpers().form.getValues('slipAlertEnabled')).toBe(true)
    expect(showing(flowCopy().optional.slipAlert)).toBe(true)
    await tap(flowCopy().optional.yes)
    await tap(moreRow('endDate'))
    await arrowFrom(copy().habits.sentence.chooseDay)
    expect(showing(flowCopy().optional.endDate)).toBe(true)
  })

  const arrowTo = async (from: string, to: string) => {
    await act(async () => { control(from)!.focus(); fireEvent.keyDown(control(from)!, { key: 'ArrowDown' }) })
    expect(control(to)).toHaveFocus()
  }

  it('an arrow key moves between the examples and keeps the typed words', async () => {
    render(<Harness />)
    await type(flowCopy().what.label, 'Correr 5 km')
    const [first, second] = ONBOARDING_STARTERS.map((key) => copy().onboarding.flow.what.starterLabels[key])
    await arrowTo(first!, second!)
    expect(helpers().form.getValues('title')).toBe('Correr 5 km')
  })

  it('an arrow key moves between the days and the hours, and only a press answers', async () => {
    render(<Harness />)
    await phrase(word('call the bank', 'ligar para o banco'))
    await arrowTo(flowCopy().when.today, flowCopy().when.tomorrow)
    await arrowTo(flowCopy().when.tomorrow, flowCopy().when.everyDay)
    expect(asks('when', flowCopy().when.question)).toBe(true)
    expect(helpers().form.getValues('dueDate')).toBe('')
    await tap(flowCopy().when.tomorrow)
    expect(asks('time', flowCopy().time.question)).toBe(true)
    await arrowTo(flowCopy().time.none, flowCopy().time.freeLabel)
    expect(asks('time', flowCopy().time.question)).toBe(true)
    expect(helpers().form.getValues('dueTime')).toBe('')
  })

  it('an arrow key moves between the reminder kinds and keeps the reminder times', async () => {
    storedWithoutReminder()
    await openReminderDoor()
    await tap(copy().habits.sentence.otherReminders)
    await tap(flowCopy().reminderKind.scheduled)
    const times = state.reminderTimes
    await arrowTo(flowCopy().reminderKind.scheduled, flowCopy().reminderKind.repeat)
    await arrowTo(flowCopy().reminderKind.repeat, flowCopy().reminder.no)
    expect(showing(flowCopy().reminderKind.question)).toBe(true)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(helpers().form.getValues('repeatReminder') ?? null).toBeNull()
    expect(state.reminderTimes).toEqual(times)
  })

  it('scenario 17: shows the parent question in edit only', async () => {
    render(<Harness mode="edit" parentField={<p>parent-picker</p>} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(flowCopy().more)
    await tap(moreRow('parent'))
    expect(screen.getByText('parent-picker')).toBeInTheDocument()
  })

  it('scenario 17: answers the tag, goal and sub-item rows with the names the person chose, never a count', async () => {
    render(<Harness goalIds={['goal-1']} subHabitTitles={['Alongar', '  ', 'Beber água']} />)
    await phrase(word('run every day at 7', 'correr todo dia às 7'))
    await tap(flowCopy().reminder.no)
    await openOptional('tags')
    await tap('Saúde')
    await primary()
    expect(optionalRowName('tags')).toBe(`${MORE_NAMES.tags()}, Saúde`)
    expect(optionalRowName('goals')).toBe(`${MORE_NAMES.goals()}, Correr 5 km`)
    expect(optionalRowName('subHabits')).toBe(`${MORE_NAMES.subHabits()}, ${word('Alongar and Beber água', 'Alongar e Beber água')}`)
  })

  it('scenario 17: leaves the tag, goal and sub-item rows with no answer when the person chose none', async () => {
    await toSummary()
    await tap(flowCopy().more)
    for (const id of ['tags', 'goals', 'subHabits'] as const) expect(optionalRowName(id)).toBe(MORE_NAMES[id]())
  })

  it('scenario 17: names a linked goal the goal list does not hold from the links of the habit, and counts a goal with no name yet', async () => {
    const edit = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }
    const first = render(<Harness mode="edit" goalIds={['goal-77', 'goal-1']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={edit} />)
    await tap(flowCopy().more)
    expect(optionalRowName('goals')).toBe(`${MORE_NAMES.goals()}, ${word('Ler 12 livros and Correr 5 km', 'Ler 12 livros e Correr 5 km')}`)
    first.unmount()
    render(<Harness mode="edit" goalIds={['goal-77', 'goal-99']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={edit} />)
    await tap(flowCopy().more)
    expect(optionalRowName('goals')).toBe(`${MORE_NAMES.goals()}, 2`)
  })

  it('scenario 17: answers the parent row with the parent the edit holds', async () => {
    render(<Harness mode="edit" parentField={<p>parent-picker</p>} parentValue="Rotina da manhã" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await tap(flowCopy().more)
    expect(optionalRowName('parent')).toBe(`${MORE_NAMES.parent()}, Rotina da manhã`)
  })

  it('keeps the write action of the template question as the only action when no template is saved', async () => {
    render(<Harness />)
    await phrase(word('call John', 'ligar para o João'))
    await tap(flowCopy().when.noDate)
    await openOptional('checklist')
    state.templates = []
    await tap(flowCopy().checklist.useTemplate)
    expect(control(flowCopy().templates.write)).toBeDefined()
    expect(answers().filter((node) => node.getAttribute('role') === 'radio').map(labelOf)).toEqual([flowCopy().templates.write])
  })

  it('scenario 18: asks the reminder kind with one quick option for each kind and no switch or second heading', async () => {
    storedWithoutReminder()
    await openReminderDoor()
    await tap(copy().habits.sentence.otherReminders)
    expect(showing(flowCopy().reminderKind.question)).toBe(true)
    expect(answers().map((option) => labelOf(option))).toEqual([flowCopy().reminderKind.scheduled, flowCopy().reminderKind.repeat, flowCopy().reminder.no])
    expect(answers().map((option) => option.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
    expect(screen.queryAllByRole('switch')).toHaveLength(0)
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    await tap(flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
  })

  it('scenario 18: turns the reminder off from the reminder kinds in one press and returns to the more options, where it was opened', async () => {
    storedWithoutReminder()
    await openReminderDoor()
    await tap(copy().habits.sentence.otherReminders)
    await tap(flowCopy().reminderKind.scheduled)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    await tap(flowCopy().reminder.no)
    expect(helpers().form.getValues('reminderEnabled')).toBe(false)
    expect(heading()).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    await tap(flowCopy().reminder.no)
    expect(showing(flowCopy().more)).toBe(true)
  })

  it('scenario 18: offers an undated item the repeat only', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    await openReminderDoor()
    expect(answers().map((option) => labelOf(option))).toEqual([flowCopy().reminderKind.repeat, flowCopy().reminder.no])
    await tap(flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues()).toMatchObject({ reminderEnabled: true, repeatReminder: { intervalMinutes: 30 } })
    expect(state.reminderTimes).toEqual([])
  })

  const remindersOn = () => screen.getAllByRole('checkbox', { checked: true }).map((node) => labelOf(node))
  async function toReminderKinds() {
    storedWithoutReminder()
    await openReminderDoor()
    await tap(copy().habits.sentence.otherReminders)
    await tap(flowCopy().reminderKind.scheduled)
  }
  async function setTime(label: string, value: string) {
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } }) })
  }

  it('scenario 18: turns the reminder on with the default times and shows the permission notice', async () => {
    await toReminderKinds()
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(checked(flowCopy().reminderKind.scheduled)).toBe(true)
    expect(state.reminderTimes).toEqual([0, 15])
    expect(remindersOn()).toEqual([formCopy().reminderAtTime, formCopy().reminder15min])
    expect(screen.getByText(formCopy().reminderPermissionNeeded)).toBeInTheDocument()
  })

  it('scenario 18: adds an offset preset, then a custom offset before the time', async () => {
    await toReminderKinds()
    await tap(formCopy().reminder30min)
    expect(state.reminderTimes).toEqual([30, 15, 0])
    await tap(formCopy().reminderAddOffset)
    await type(formCopy().reminderCustomLabel, '45')
    await tap(copy().common.add)
    expect(state.reminderTimes).toEqual([45, 30, 15, 0])
    expect(remindersOn()).toEqual([formCopy().reminderAtTime, formCopy().reminder15min, formCopy().reminder30min, `45 ${formCopy().reminderMinutes}`])
  })

  it('scenario 18: adds a clock reminder for the day before', async () => {
    await toReminderKinds()
    await tap(formCopy().reminderAddClock)
    await tap(formCopy().scheduledReminderDayBefore)
    await tap(flowCopy().time.freeLabel)
    await setTime(formCopy().scheduledReminderTime, '21:10')
    await tap(copy().common.add)
    expect(helpers().form.getValues('scheduledReminders')).toEqual([{ when: 'day_before', time: '21:10' }])
    expect(remindersOn()).toEqual([formCopy().reminderAtTime, formCopy().reminder15min, formCopy().scheduledReminderDayBeforeAt.replace('{time}', '21:10')])
  })

  it('scenario 18: repeats every 30 minutes inside the active hours and drops the fixed times', async () => {
    await toReminderKinds()
    await tap(flowCopy().reminderKind.repeat)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
    expect(state.reminderTimes).toEqual([])
    await tap(formCopy().repeatAllDay)
    await setTime(formCopy().repeatActiveStart, '09:00')
    await setTime(formCopy().repeatActiveEnd, '18:00')
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30, activeStart: '09:00', activeEnd: '18:00' })
    await primary()
    expect(heading()).toContain(flowCopy().reminder.question.split('{')[0]!.trim())
    await primary()
    expect(showing(flowCopy().more)).toBe(true)
  })

  it('opens the end time question from the length value and refuses an end before the start', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ ...STORED, dueEndTime: '08:00' }} />)
    await tapPart('duration')
    expect(asks('duration', flowCopy().duration.question)).toBe(true)
    await act(async () => { helpers().form.setValue('dueEndTime', '06:00', { shouldDirty: true }) })
    await primary()
    expect(asks('duration', flowCopy().duration.question)).toBe(true)
    await tap(flowCopy().duration.none)
    expect(helpers().form.getValues('dueEndTime')).toBe('')
  })
})

describe.each(['pt-BR', 'en'] as const)('the monthly repeat and the conversation draft in %s', (locale) => {
  beforeEach(() => { state.locale = locale; state.reducedMotion = false })

  it('scenario 5: picks days 1 and 15 of the month and notes the short months for day 31', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Pagar contas', itemType: 'habit', frequencyUnit: 'Month', frequencyQuantity: 1, isFlexible: false, dueDate: '2026-11-13', monthDays: [] }} />)
    await tapPart('when')
    expect(asks('when', flowCopy().repeat.question)).toBe(true)
    await tap('1')
    await tap('15')
    expect(helpers().form.getValues('monthDays')).toEqual(expect.arrayContaining([1, 15]))
    await tap('31')
    expect(screen.getByText(formCopy().monthDaysShortMonth)).toBeInTheDocument()
  })

  it('scenario 10: opens a conversation draft on the summary with the notice under the sentence', () => {
    render(<GuidedFromConversation />)
    expect(atSummary()).toBe(true)
    expect(screen.getByText(formCopy().fromConversation)).toBeInTheDocument()
  })
})

function ConversationBody() {
  const formHelpers = useHabitForm({ initialData: { title: 'Ler 10 páginas', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' } })
  const tags = useTagSelection()
  return <GuidedHabitFlow mode="edit" formHelpers={formHelpers} lockedGeneral={null} fromConversation pending={false} saveError={null} createLabel="Salvar" onSubmit={submit} onClose={close}
      fields={{ tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [], onReminderTimesChange: vi.fn(), onUpgrade: vi.fn() }} />
}
const GuidedFromConversation = () => <Providers><ConversationBody /></Providers>

const savedValues = () => helpers().form.getValues() as Parameters<typeof buildCreateHabitRequest>[0]

describe('the request body of the guided flow', () => {
  beforeEach(() => { state.locale = 'pt-BR'; state.reducedMotion = false })

  it('creates with the body the current form sends for a task tomorrow at 8:00 with a reminder', async () => {
    render(<Harness />)
    await phrase('ligar para o João')
    await tap(ptBR.habits.flow.when.tomorrow)
    await tap('08:00')
    await remind()
    const body = buildCreateHabitRequest(savedValues(), state.reminderTimes, [], [], [])
    const currentForm = { ...buildEmptyHabitFormValues(''), title: 'ligar para o João', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true }
    expect(body).toEqual(buildCreateHabitRequest(currentForm, [0], [], [], []))
    expect(body).toMatchObject({ title: 'ligar para o João', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true, relativeReminders: [{ minutesBefore: 0 }] })
  })

  it('edits with the body the current form sends when only the time changes', async () => {
    const stored = { title: 'Correr', itemType: 'habit' as const, frequencyUnit: 'Day' as const, frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }
    render(<Harness mode="edit" subHabits={false} initial={stored} />)
    await tapPart('time')
    await tap('20:00')
    const body = buildUpdateHabitRequest(savedValues(), false, '', state.reminderTimes, [])
    const currentForm = { ...buildEmptyHabitFormValues(''), ...stored, dueTime: '20:00' }
    expect(body).toEqual(buildUpdateHabitRequest(currentForm, false, '', [0, 15], []))
    expect(body).toMatchObject({ title: 'Correr', dueTime: '20:00', frequencyUnit: 'Day', frequencyQuantity: 1, startDate: '2026-11-13', reminderEnabled: false })
  })
})

describe('the guided edit flow', () => {
  beforeEach(() => { state.locale = 'pt-BR'; state.reducedMotion = false })

  it('scenario 8 and 9: opens a stored item on the summary clean, and changes the time only', async () => {
    render(<Harness mode="edit" subHabits={false} initial={STORED} />)
    expect(atSummary()).toBe(true)
    expect(helpers().form.formState.isDirty).toBe(false)
    await tapPart('time')
    await tap('20:00')
    expect(atSummary()).toBe(true)
    expect(helpers().form.getValues()).toMatchObject({ title: 'Correr', frequencyUnit: 'Day', dueDate: '2026-11-13', dueTime: '20:00' })
    expect(state.read).not.toHaveBeenCalled()
  })

  it('scenario 8: opens a stored undated habit and never converts it', () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isGeneral: true })
    expect(helpers().form.formState.isDirty).toBe(false)
  })

  it('scenario 8: offers no time on the summary of a stored undated habit', () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    expect(partWord('when')).toHaveAttribute('aria-label', ptBR.habits.sentence.change.replace('{text}', ptBR.habits.sentence.noDate))
    expect(partWord('time')).toBeNull()
  })
})

describe('the guided When question before the account time zone is known', () => {
  beforeEach(() => { state.locale = 'en'; state.reducedMotion = false; state.timeZone = undefined })

  const busy = (name: string) => control(name)?.hasAttribute('disabled') || control(name)?.getAttribute('aria-disabled') === 'true'

  it('holds the day cards and the typed words, then gives the account day', async () => {
    const view = render(<Harness />)
    await phrase('call the bank')
    for (const name of [flowCopy().when.today, flowCopy().when.tomorrow, flowCopy().when.everyDay]) expect(busy(name)).toBe(true)
    expect(busy(flowCopy().when.noDate)).toBe(false)
    await type(flowCopy().when.freeLabel, 'tomorrow')
    await submitField(flowCopy().when.freeLabel)
    expect(screen.queryByText(flowCopy().when.unresolved)).not.toBeInTheDocument()
    expect(state.interpret).not.toHaveBeenCalled()
    expect(helpers().form.getValues('dueDate')).toBe('')
    state.timeZone = 'Pacific/Kiritimati'
    view.rerender(<Harness />)
    expect(busy(flowCopy().when.today)).toBe(false)
    await submitField(flowCopy().when.freeLabel)
    expect(helpers().form.getValues('dueDate')).toBe('2026-11-15')
  })
})

describe('the answers of the habit flow keep what the person chose', () => {
  beforeEach(() => { state.locale = 'en'; state.reducedMotion = false })
  const REPEAT_REMINDER = { intervalMinutes: 30, activeStart: '09:00', activeEnd: '18:00' }

  it('takes any minute in the time step', async () => {
    render(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await tapPart('time')
    await tap(flowCopy().time.freeLabel)
    await type(flowCopy().time.freeLabel, '07:20')
    expect(helpers().form.getValues('dueTime')).toBe('07:20')
    await primary()
    expect(helpers().form.getValues('dueTime')).toBe('07:20')
  })

  it('keeps "No set time" when the person comes back to the step and continues', async () => {
    render(<Harness />)
    await phrase('call John')
    await tap(flowCopy().when.tomorrow)
    await tap(flowCopy().time.none)
    expect(atSummary()).toBe(true)
    await tap(flowCopy().back)
    await primary()
    expect(helpers().form.getValues('dueTime')).toBe('')
  })

  it('replaces a repeat reminder with the quick reminder that the person presses', async () => {
    render(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await openReminderDoor()
    await act(async () => { helpers().form.setValue('reminderEnabled', true); helpers().form.setValue('repeatReminder', REPEAT_REMINDER) })
    await tap(copy().habits.sentence.atTime)
    expect(helpers().form.getValues('repeatReminder') ?? null).toBeNull()
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
  })

  it('keeps the clock reminder on when the last quick reminder goes away', async () => {
    render(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await openReminderDoor()
    await act(async () => { helpers().form.setValue('reminderEnabled', true); helpers().form.setValue('scheduledReminders', [{ when: 'same_day', time: '09:00' }]) })
    await tap(copy().habits.sentence.atTime)
    await tap(/^15\b/)
    expect(state.reminderTimes).toEqual([])
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
  })

  it('offers no length that passes midnight', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ ...STORED, dueTime: '23:30', dueEndTime: '23:45' }} />)
    await tapPart('duration')
    expect(control('1 h')?.hasAttribute('disabled')).toBe(true)
    expect(control('15 min')?.hasAttribute('disabled')).toBe(false)
  })

  it('counts "In 1 month" from the start of a habit that starts later', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ ...STORED, dueDate: '2027-01-13' }} />)
    await tap(flowCopy().more)
    await tap(moreRow('endDate'))
    await tap(copy().habits.sentence.inOneMonth)
    expect(helpers().form.getValues('endDate')).toBe('2027-02-13')
  })

  it('sends a free account that wants the slip alert through the upgrade way of the editor', async () => {
    state.pro = false
    render(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await tap(flowCopy().more)
    await tap(moreRow('avoid'))
    await tap(flowCopy().optional.yes)
    await tap(new RegExp(`^${flowCopy().optional.yes}`))
    expect(state.upgrade).toHaveBeenCalledOnce()
  })

  it('asks before a typed checklist item goes away with Back', async () => {
    render(<Harness mode="edit" subHabits={false} initial={STORED} />)
    await tap(flowCopy().more)
    await tap(moreRow('checklist'))
    const field = copy().habits.form.checklistPlaceholder
    await act(async () => { fireEvent.change(screen.getByPlaceholderText(field), { target: { value: 'Water' } }) })
    await tap(flowCopy().back)
    expect(control(copy().common.keepEditing)).toBeDefined()
    expect(showing(flowCopy().optional.checklist)).toBe(true)
  })

  it('says that a day is needed when the person continues with none', async () => {
    render(<Harness />)
    await phrase('call John')
    await tap(copy().onboarding.flow.guided.mode.fixed)
    expect(asks('when', flowCopy().repeat.question)).toBe(true)
    await primary()
    expect(screen.queryByText(flowCopy().repeat.needsDay) !== null).toBe(true)
    await tap('Monday')
    await primary()
    expect(helpers().form.getValues('days')).toEqual(['Monday'])
    expect(screen.queryByText(flowCopy().repeat.needsDay) !== null).toBe(false)
  })
})
