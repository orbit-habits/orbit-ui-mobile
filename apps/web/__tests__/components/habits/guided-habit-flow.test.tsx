import { useEffect, useState, type ReactNode } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { GuidedHabitFlow, type GuidedHabitFields } from '@/components/habits/guided/guided-habit-flow'
import { SummaryCard } from '@/components/ui/summary-card'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { HABIT_REMINDER_PRESETS, buildCreateHabitRequest, buildEmptyHabitFormValues, buildUpdateHabitRequest } from '@orbit/shared/utils'

const state = vi.hoisted(() => ({
  locale: 'pt-BR' as 'en' | 'pt-BR', read: vi.fn(), interpret: vi.fn(), helpers: null as unknown, online: true, pro: true, reducedMotion: false,
  goalToggle: vi.fn(), messagesUsed: 0, timeZone: 'UTC' as string | undefined, reminderTimes: [] as number[],
}))

function lookup(messages: Record<string, unknown>, key: string): string {
  const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages)
  return typeof value === 'string' ? value : key
}

vi.mock('next-intl', () => ({
  useLocale: () => state.locale,
  useTranslations: () => (key: string, values?: Record<string, string | number>) =>
    lookup(state.locale === 'en' ? en : ptBR, key).replaceAll(/\{(\w+)\}/g, (_match, name: string) => `${values?.[name] ?? ''}`),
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
  useChecklistTemplates: () => ({ data: [{ id: 'template-1', name: 'Manhã', items: ['Separar roupa'] }], isLoading: false, isError: false, refetch: vi.fn() }),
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
const helpers = () => state.helpers as ReturnType<typeof useHabitForm>
let queryClient: QueryClient

interface HarnessProps {
  mode?: 'create' | 'edit'; saveError?: string | null; lockedGeneral?: boolean | null; initial?: Record<string, unknown>; parentField?: ReactNode; subHabits?: boolean
  goalIds?: string[]; subHabitTitles?: string[]; parentValue?: string; linkedGoals?: { id: string; title: string }[]
}

function Harness({ mode = 'create', saveError = null, lockedGeneral = null, initial = {}, parentField, subHabits = true, goalIds = [], subHabitTitles, parentValue, linkedGoals }: Readonly<HarnessProps>) {
  const formHelpers = useHabitForm({ initialData: { dueDate: '', ...initial } })
  const tags = useTagSelection()
  const [reminderTimes, setReminderTimes] = useState([0, 15])
  useEffect(() => { state.helpers = formHelpers; state.reminderTimes = reminderTimes })
  const fields: GuidedHabitFields = {
    tags, selectedGoalIds: goalIds, atGoalLimit: false, onToggleGoal: state.goalToggle, reminderTimes, onReminderTimesChange: setReminderTimes,
    parentField, children: subHabits ? () => <p>sub-habit-editor</p> : undefined, subHabitTitles, parentValue, linkedGoals,
  }
  return (
    <QueryClientProvider client={queryClient}>
      <GuidedHabitFlow mode={mode} formHelpers={formHelpers} fields={fields} lockedGeneral={lockedGeneral} fromConversation={false} pending={false}
        saveError={saveError} createLabel="Criar tarefa" onSubmit={submit} onClose={close} />
    </QueryClientProvider>
  )
}

const messages = () => (state.locale === 'en' ? en : ptBR).habits.flow
const proposedLabel = () => (state.locale === 'en' ? en : ptBR).habits.detail.proposed
const progress = () => screen.getByRole('list', { name: /^(Passo|Step) \d/ }).getAttribute('aria-label')
const heading = () => screen.getByRole('heading', { level: 1 })
const summaryRow = (label: string) => screen.queryByRole('button', { name: new RegExp(`^${label}`) })
async function type(label: string, text: string) {
  await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value: text } }) })
}
async function press(name: string | RegExp) {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })) })
}
async function phrase(text: string) {
  await type(messages().what.label, text)
  await press(messages().continue)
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
  submit.mockReset()
  close.mockReset()
  vi.useFakeTimers({ now: new Date('2026-11-13T12:00:00Z'), toFake: ['Date'] })
  stubApi()
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: state.reducedMotion && query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
})
afterEach(() => { queryClient.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe.each([
  ['pt-BR', false], ['en', false], ['pt-BR', true], ['en', true],
] as const)('the guided create flow in %s, reduced motion %s', (locale, reducedMotion) => {
  beforeEach(() => { state.locale = locale; state.reducedMotion = reducedMotion })

  it('asks the question in the words of the person and names the progress', () => {
    render(<Harness />)
    expect(heading()).toHaveTextContent(messages().what.question)
    expect(progress()).toMatch(/^(Passo|Step) 1 (de|of) \d$/)
  })

  it('scenario 1: answers a task with a date, a time and a reminder and creates once', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call John' : 'ligar para o João')
    expect(heading()).toHaveTextContent(messages().when.question)
    await press(messages().when.tomorrow)
    await press('08:00')
    await press(messages().reminder.yes)
    expect(heading()).toHaveTextContent(messages().confirm.question)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true })
    await press('Criar tarefa')
    expect(submit).toHaveBeenCalledWith({ stepCount: 5, usedAiRead: false })
  })

  it('scenario 2: keeps an undated task in General when the answer is no date', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'tidy the garage' : 'arrumar a garagem')
    await press(messages().when.noDate)
    expect(helpers().isGeneral).toBe(true)
    expect(helpers().form.getValues('dueDate')).toBe('')
    expect(heading()).toHaveTextContent(messages().confirm.question)
  })

  it('scenario 3: reaches the reminder and then the summary from one phrase that holds the repeat and the time', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    expect(heading().textContent).toContain(messages().reminder.question.split('{')[0]!.trim())
    expect(progress()).toMatch(/^(Passo|Step) 2 (de|of) 3$/)
    await press(messages().reminder.yes)
    expect(heading()).toHaveTextContent(messages().confirm.question)
    expect(state.read).not.toHaveBeenCalled()
  })

  it('scenario 4: sets a count habit in the repeat step and corrects it with the stepper', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'gym 3 times a week' : 'academia 3 vezes por semana')
    await press(messages().time.none)
    await press(new RegExp(`^${messages().summary.when}`))
    expect(heading()).toHaveTextContent(messages().repeat.question)
    expect(screen.getByRole('button', { name: messages().repeat.timesIn })).toHaveAttribute('aria-pressed', 'true')
    const before = helpers().form.getValues('frequencyQuantity') ?? 0
    await press(locale === 'en' ? en.habits.form.moreOften : ptBR.habits.form.moreOften)
    expect(helpers().form.getValues('frequencyQuantity')).toBe(before + 1)
  })

  it('scenario 6: reads a day in the words of the person, keeps unreadable words open and refuses a past day', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(messages().when.freeLabel, 'quando der vontade')
    await press(messages().continue)
    expect(screen.getByText(messages().when.unresolved)).toBeInTheDocument()
    await type(messages().when.freeLabel, '2026-11-01')
    await press(messages().continue)
    expect(screen.getByText(messages().when.past)).toBeInTheDocument()
    expect(heading()).toHaveTextContent(messages().when.question)
    await type(messages().when.freeLabel, locale === 'en' ? 'the 20th' : 'dia 20')
    await press(messages().continue)
    expect(helpers().form.getValues('dueDate')).toBe('2026-11-20')
  })

  it.each(['an option', 'the calendar'])('scenario 6b: drops the unreadable words and their line once the person answers with %s', async (control) => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(messages().when.freeLabel, 'quando der vontade')
    await press(messages().continue)
    if (control === 'an option') await press(messages().when.tomorrow)
    else {
      await press(new RegExp(`^${messages().when.calendar},`))
      await act(async () => { fireEvent.click(document.querySelector('button[data-day="2026-11-20"]')!) })
      expect(helpers().form.getValues('dueDate')).toBe('2026-11-20')
    }
    await press(messages().back)
    expect(screen.getByLabelText(messages().when.freeLabel)).toHaveValue('')
    expect(screen.queryByText(messages().when.unresolved)).not.toBeInTheDocument()
  })

  it('scenario 6c: asks Orbit for a day the device cannot read and answers the question with it', async () => {
    state.interpret.mockResolvedValue({ date: '2026-11-25', referenceDate: '2026-11-13' })
    render(<Harness />)
    await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(messages().when.freeLabel, 'quando der vontade')
    await press(messages().continue)
    expect(state.interpret).toHaveBeenCalledExactlyOnceWith({ phrase: 'quando der vontade', language: locale })
    expect(screen.queryByText(messages().when.unresolved)).not.toBeInTheDocument()
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '2026-11-25' })
    expect(heading()).not.toHaveTextContent(messages().when.question)
  })

  it('scenario 6d: keeps the question open with the unresolved line when Orbit finds no day, and says nothing of Orbit while it cannot read', async () => {
    for (const cannotRead of [() => { state.online = false }, () => { state.messagesUsed = 5 }]) {
      state.interpret.mockClear()
      state.online = true
      state.messagesUsed = 0
      cannotRead()
      const { unmount } = render(<Harness />)
      await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
      await type(messages().when.freeLabel, 'quando der vontade')
      await press(messages().continue)
      expect(state.interpret).not.toHaveBeenCalled()
      expect(screen.getByText(messages().when.unresolved)).toBeInTheDocument()
      unmount()
    }
    state.online = true
    state.messagesUsed = 0
    render(<Harness />)
    await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(messages().when.freeLabel, 'quando der vontade')
    await press(messages().continue)
    expect(state.interpret).toHaveBeenCalledOnce()
    expect(screen.getByText(messages().when.unresolved)).toBeInTheDocument()
    expect(heading()).toHaveTextContent(messages().when.question)
  })

  it('scenario 6e: states the budget line when the daily budget of Orbit is spent', async () => {
    state.interpret.mockRejectedValue(Object.assign(new Error('budget'), { errorCode: 'AI_DAILY_BUDGET_EXCEEDED' }))
    render(<Harness />)
    await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(messages().when.freeLabel, 'quando der vontade')
    await press(messages().continue)
    expect(screen.getByText((state.locale === 'en' ? en : ptBR).habits.form.dateBudgetReached)).toBeInTheDocument()
    expect(heading()).toHaveTextContent(messages().when.question)
  })

  it('scenario 6b: shows the next weekday in the date field as the person types, before Continue, and changes the form only on Continue', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call the bank' : 'ligar para o banco')
    await type(messages().when.freeLabel, locale === 'en' ? 'friday' : 'sexta')
    expect(screen.getByRole('button', { name: new RegExp(`^${messages().when.calendar}, .*${locale === 'en' ? '11/20/2026' : '20/11/2026'}$`) })).toBeInTheDocument()
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueDate: '' })
    expect(heading()).toHaveTextContent(messages().when.question)
    await type(messages().when.freeLabel, locale === 'en' ? 'every friday' : 'toda sexta')
    expect(screen.getByText(locale === 'en' ? 'every friday' : 'toda sexta')).toBeInTheDocument()
    await press(messages().continue)
    expect(helpers().form.getValues('itemType')).toBe('habit')
  })

  it('scenario 7: skips the date question under a General parent and shows the lock on the summary', async () => {
    render(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(locale === 'en' ? 'pack the bag' : 'arrumar a mala')
    expect(heading()).toHaveTextContent(messages().confirm.question)
    const whenChip = screen.getByRole('button', { name: `${messages().summary.when}, ${messages().summary.noDate}, ${locale === 'en' ? en.common.locked : ptBR.common.locked}` })
    expect(whenChip).toHaveClass('chip')
    expect(whenChip).toBeDisabled()
  })

  it.each([['t', 'task'], ['Beber dois litros de água antes do almoço', 'habit']] as const)('renders the summary %s as one card with a full-width title, icon chips, short labels and no mono values', (title, itemType) => {
    const copy = locale === 'en' ? en : ptBR
    const words = locale === 'en' ? { name: 'Name', type: 'Type', when: 'When', time: 'Time', length: 'Length', reminder: 'Reminder', more: 'More options', date: '11/14/2026' } : { name: 'Nome', type: 'Tipo', when: 'Quando', time: 'Hora', length: 'Duração', reminder: 'Lembrete', more: 'Mais opções', date: '14/11/2026' }
    const task = itemType === 'task'
    render(<Harness mode="edit" subHabits={false} initial={{ title, itemType, frequencyUnit: task ? null : 'Day', frequencyQuantity: task ? null : 1, dueDate: '2026-11-14', dueTime: '08:00', reminderEnabled: true }} />)
    const summary = screen.getByRole('group', { name: messages().confirm.question })
    expect([summary.querySelector('[data-summary-card]') !== null, summary.querySelector('[data-question-row], [data-slot^="list-row-"]')]).toEqual([true, null])
    expect(screen.queryByText(/^(O que você quer fazer|What you want to do|Nome|Name|Tipo|Type)$/)).toBeNull()
    const titleButton = screen.getByRole('button', { name: `${words.name}, ${title}` })
    expect(titleButton).toHaveTextContent(title)
    expect(titleButton.className).toMatch(/^(?!.*\btruncate\b).*\bw-full\b/)
    const expectedChips = [
      [words.type, task ? copy.habits.form.typeTask : copy.habits.form.typeHabit],
      [words.when, task ? words.date : copy.result.cadence.day],
      [words.time, '08:00'],
      [words.length, messages().summary.noDuration],
      [words.reminder, messages().summary.withReminder],
    ] as const
    for (const [label, value] of expectedChips) {
      const chip = screen.getByRole('button', { name: `${label}, ${value}` })
      expect(chip).toHaveClass('chip')
      expect(chip.querySelector('svg[width="16"][aria-hidden="true"]')).not.toBeNull()
    }
    expect(screen.getByRole('button', { name: words.more })).toBeInTheDocument()
    expect(summary.querySelector('.t-meta, .t-num, .t-eyebrow, .font-mono')).toBeNull()
    for (const node of summary.querySelectorAll<HTMLElement>('*')) expect(node.style.fontFamily).not.toMatch(/mono/i)
  })

  describe('the press on the summary', () => {
    const copy = () => (locale === 'en' ? en : ptBR)
    const dated = { title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true }
    const renderSummary = () => render(<Harness mode="edit" subHabits={false} initial={dated} />)

    it.each([
      ['type', (m: ReturnType<typeof messages>) => m.type.question, (m: ReturnType<typeof messages>) => m.type.question],
      ['when', (m: ReturnType<typeof messages>) => m.repeat.question, (m: ReturnType<typeof messages>) => m.continue],
      ['time', (m: ReturnType<typeof messages>) => m.time.question, (m: ReturnType<typeof messages>) => m.time.none],
      ['duration', (m: ReturnType<typeof messages>) => m.duration.question, (m: ReturnType<typeof messages>) => m.duration.none],
      ['reminder', (m: ReturnType<typeof messages>) => m.reminderKind.question, (m: ReturnType<typeof messages>) => m.reminder.no],
    ] as const)('opens the step of the %s chip and returns to the summary after the answer', async (chip, question, answer) => {
      renderSummary()
      await press(new RegExp(`^${messages().summary[chip]}, `))
      expect(heading()).toHaveTextContent(question(messages()))
      if (chip === 'type') await act(async () => { fireEvent.click(screen.getByRole('radio', { name: new RegExp(copy().habits.form.typeTask) })) })
      else await press(answer(messages()))
      expect(heading()).toHaveTextContent(messages().confirm.question)
    })

    it('opens the what step from the title and the more step from the link row', async () => {
      renderSummary()
      await press(`${messages().summary.title}, Correr`)
      expect(heading()).toHaveTextContent(messages().what.question)
      await press(messages().back)
      expect(heading()).toHaveTextContent(messages().confirm.question)
      await press(messages().more)
      expect(heading()).toHaveTextContent(messages().more)
    })

    it('draws a proposed chip in the proposed frame, presses it and leaves the other chips plain', async () => {
      const open = vi.fn()
      const chip = (key: string, proposed: boolean) => ({ key, label: key, value: 'v', proposed, onPress: () => open(key) })
      render(<SummaryCard lead={null} title="Correr" titleLabel="Name" onTitlePress={vi.fn()} chips={[chip('when', true), chip('time', true), chip('reminder', false)]} proposedLabel={proposedLabel()} lockedLabel="Locked" />)
      const groups = screen.getAllByRole('group', { name: proposedLabel() })
      expect(groups.map((group) => within(group).getByRole('button').getAttribute('aria-label'))).toEqual(['when, v', 'time, v'])
      for (const group of groups) expect(group).toHaveStyle({ borderRadius: '999px' })
      expect(screen.getByRole('button', { name: 'reminder, v' }).closest('[data-proposed]')).toBeNull()
      await press('time, v')
      expect(open).toHaveBeenCalledWith('time')
    })

    it('opens no step from the locked When chip', async () => {
      render(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task', title: 'Arrumar a mala' }} mode="edit" subHabits={false} />)
      const locked = screen.getByRole('button', { name: new RegExp(`^${messages().summary.when}, .*${copy().common.locked}$`) })
      expect(locked).toBeDisabled()
      await act(async () => { fireEvent.click(locked) })
      expect(heading()).toHaveTextContent(messages().confirm.question)
    })
  })

  it('scenario 8: opens a stored undated habit with its values and never converts it', () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    expect(screen.getByRole('button', { name: new RegExp(`^${messages().summary.type}`) })).toHaveTextContent(locale === 'en' ? en.habits.form.typeHabit : ptBR.habits.form.typeHabit)
    expect(screen.getByRole('button', { name: new RegExp(`^${messages().summary.when}`) })).toHaveTextContent(messages().summary.noDate)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', isGeneral: true })
    expect(helpers().form.formState.isDirty).toBe(false)
  })

  it('scenario 2: offers no time and no length on the summary after the answer no date', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'tidy the garage' : 'arrumar a garagem')
    await press(messages().when.noDate)
    expect(heading()).toHaveTextContent(messages().confirm.question)
    expect(summaryRow(messages().summary.time)).toBeNull()
    expect(summaryRow(messages().summary.duration)).toBeNull()
  })

  it('scenario 7: offers no time on the summary under a General parent', async () => {
    render(<Harness lockedGeneral initial={{ isGeneral: true, itemType: 'task' }} />)
    await phrase(locale === 'en' ? 'pack the bag' : 'arrumar a mala')
    expect(heading()).toHaveTextContent(messages().confirm.question)
    expect(summaryRow(messages().summary.time)).toBeNull()
  })

  it('scenario 8: offers no time on the summary of a stored undated habit', () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    expect(summaryRow(messages().summary.when)).toHaveTextContent(messages().summary.noDate)
    expect(summaryRow(messages().summary.time)).toBeNull()
  })

  it('scenario 11: closes from step 1 and keeps the back slot empty there', async () => {
    render(<Harness />)
    expect(screen.queryByRole('button', { name: messages().back })).not.toBeInTheDocument()
    await press(messages().close)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('scenario 12: resets the answers that an edited phrase covers and keeps the others', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call John' : 'ligar para o João')
    await press(messages().when.today)
    await press(messages().back)
    await press(messages().back)
    await type(messages().what.label, locale === 'en' ? 'call John at 9' : 'ligar para o João às 9')
    await press(messages().continue)
    expect(helpers().form.getValues('dueTime')).toBe('09:00')
    expect(heading().textContent).toContain(messages().reminder.question.split('{')[0]!.trim())
  })

  it('scenario 13: keeps the summary with the server message after a failed save', async () => {
    render(<Harness saveError="Servidor indisponível" />)
    await phrase(locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    await press(messages().reminder.no)
    expect(screen.getByRole('alert')).toHaveTextContent('Servidor indisponível')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('scenario 13: opens and focuses the step that owns a server field error', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    await press(messages().reminder.no)
    await act(async () => { helpers().reportBackendErrors({ status: 400, data: { errors: { Title: ['Too long'] } } }) })
    expect(heading()).toHaveTextContent(messages().what.question)
  })

  it('scenario 14: asks the remaining questions with no error after a miss and a failed call, and reads one phrase once', async () => {
    state.read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('offline'))
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await press(messages().back)
    await press(messages().continue)
    expect(state.read).toHaveBeenCalledTimes(1)
    await press(messages().back)
    await phrase(locale === 'en' ? 'water the big plants' : 'regar as plantas grandes')
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(state.read).toHaveBeenCalledTimes(2)
  })

  it('scenario 14: opens the When at once while the free read runs, and the late read marks its proposal with no change of step', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(state.read).toHaveBeenCalledTimes(1)
    expect(heading()).toHaveTextContent(messages().when.question)
    const everyDay = screen.getByRole('button', { name: messages().when.everyDay })
    const next = screen.getByRole('button', { name: messages().continue })
    everyDay.focus()
    expect(document.querySelector('[data-question-flow]')).toHaveAttribute('data-orbit-state', 'pensando')
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00' })
    expect(everyDay).toHaveAttribute('aria-pressed', 'true')
    expect(everyDay).toHaveFocus()
    expect(screen.getByRole('button', { name: messages().continue })).toBe(next)
  })

  it('scenario 14: keeps a time that the person started to type when a late read proposes another time', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    await press(messages().when.everyDay)
    expect(heading()).toHaveTextContent(messages().time.question)
    await type(messages().time.freeLabel, '09')
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(heading()).toHaveTextContent(messages().time.question)
    expect(screen.getByLabelText(messages().time.freeLabel)).toHaveValue('09:')
    expect(helpers().form.getValues('dueTime') ?? '').not.toBe('07:00')
  })

  it('scenario 14: drops a read that arrives after the person changed the phrase', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    await press(messages().back)
    await type(messages().what.label, locale === 'en' ? 'call John' : 'ligar para o João')
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(heading()).toHaveTextContent(messages().what.question)
    expect(helpers().form.getValues('itemType')).not.toBe('habit')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
    expect(helpers().form.getValues('dueTime') ?? '').toBe('')
  })

  it('scenario 14: keeps the open step when a read arrives after a server error opened another step', async () => {
    const read = deferredRead()
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    await act(async () => { helpers().reportBackendErrors({ status: 400, data: { errors: { Description: ['Too long'] } } }) })
    const leftTo = heading().textContent
    expect(leftTo).not.toBe(messages().what.question)
    await act(async () => { read.arrive(DAILY_AT_SEVEN) })
    expect(heading().textContent).toBe(leftTo)
  })

  it('scenario 14: asks the When and the time with the free read proposed on each, keeps both with one press, and keeps a deliberate task on a later read', async () => {
    state.read.mockResolvedValue({ read: true, emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(screen.getByRole('button', { name: messages().when.everyDay })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('group', { name: proposedLabel() })).toContainElement(screen.getByRole('button', { name: messages().when.everyDay }))
    await press(messages().continue)
    expect(heading()).toHaveTextContent(messages().time.question)
    expect(helpers().form.getValues('dueTime')).toBe('07:00')
    expect(screen.getByRole('group', { name: proposedLabel() })).toBeInTheDocument()
    await press(messages().continue)
    expect(heading().textContent).toContain(messages().reminder.question.split('{')[0]!.trim())
    await press(messages().reminder.no)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', frequencyUnit: 'Day', dueTime: '07:00' })
    await press(new RegExp(`^${messages().summary.type}`))
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: new RegExp(locale === 'en' ? en.habits.form.typeTask : ptBR.habits.form.typeTask) })) })
    await press(new RegExp(`^${messages().summary.title}`))
    await press(messages().continue)
    expect(helpers().form.getValues('itemType')).toBe('task')
    expect(helpers().form.getValues('frequencyUnit') ?? null).toBeNull()
  })

  it('scenario 14: proposes today, not every day, on the When of a task that held the daily repeat the free read proposed', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(screen.getByRole('button', { name: messages().when.everyDay })).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { helpers().form.setValue('itemType', 'task'); helpers().form.setValue('dueDate', '2026-11-13') })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', frequencyUnit: 'Day', dueDate: '2026-11-13' })
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(screen.getByRole('button', { name: messages().when.today })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: messages().when.everyDay })).toHaveAttribute('aria-pressed', 'false')
  })

  it('scenario 14: keeps the time and the reminder when the type step on the summary changes a habit to a task', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call John' : 'ligar para o João')
    await press(messages().when.everyDay)
    await press('08:00')
    await press(messages().reminder.yes)
    expect(heading()).toHaveTextContent(messages().confirm.question)
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'habit', dueTime: '08:00', reminderEnabled: true })
    await press(new RegExp(`^${messages().summary.type}`))
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: new RegExp(locale === 'en' ? en.habits.form.typeTask : ptBR.habits.form.typeTask) })) })
    expect(helpers().form.getValues()).toMatchObject({ itemType: 'task', dueTime: '08:00', reminderEnabled: true })
  })

  it('scenario 14: opens the When with a guessed month repeat in the free path, and keeps it with one press', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0)
    const free = screen.getByLabelText(messages().when.freeLabel) as HTMLInputElement
    expect(free.value).toContain(locale === 'en' ? 'every month' : 'todo mês')
    expect(screen.getByRole('group', { name: proposedLabel() })).toContainElement(free)
    await press(messages().continue)
    expect(heading()).toHaveTextContent(messages().time.question)
    expect(helpers().form.getValues()).toMatchObject({ frequencyUnit: 'Month' })
  })

  it('keeps the words field and the time field mounted and focused with all typed letters when changing a proposal', async () => {
    state.read.mockResolvedValue({ read: true, emoji: null, frequencyUnit: 'Month', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:30', subHabits: [], checklistItems: [] })
    const user = userEvent.setup()
    render(<Harness />)
    await phrase(locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    const free = screen.getByLabelText(messages().when.freeLabel) as HTMLInputElement
    const whenWrapper = free.closest('fieldset')!
    expect(whenWrapper).toHaveAttribute('data-proposed')
    free.focus()
    free.setSelectionRange(0, free.value.length)
    await user.keyboard('sexta')
    expect([screen.getByLabelText(messages().when.freeLabel) === free, document.activeElement === free, free.value, free.closest('fieldset') === whenWrapper, whenWrapper.hasAttribute('data-proposed')]).toEqual([true, true, 'sexta', true, false])

    await press(messages().when.everyDay)
    expect(heading()).toHaveTextContent(messages().time.question)
    const timeField = screen.getByLabelText(messages().time.freeLabel) as HTMLInputElement
    const timeWrapper = timeField.closest('fieldset')!
    expect(timeWrapper).toHaveAttribute('data-proposed')
    timeField.focus()
    timeField.setSelectionRange(0, timeField.value.length)
    await user.keyboard('09')
    await act(async () => { helpers().form.setValue('dueTime', '08:00') })
    expect([screen.getByLabelText(messages().time.freeLabel) === timeField, document.activeElement === timeField, timeField.value, timeField.closest('fieldset') === timeWrapper, timeWrapper.hasAttribute('data-proposed')]).toEqual([true, true, '09:', true, false])
  })

  it('scenario 14: asks the When with nothing selected when the free read gives nothing', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'send money to the bank' : 'mandar dinheiro do nubank')
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0)
    expect(screen.queryByRole('group', { name: proposedLabel() })).toBeNull()
    expect((screen.getByLabelText(messages().when.freeLabel) as HTMLInputElement).value).toBe('')
  })

  it('scenario 14: keeps a past route date on the When with an empty answer and opens the time step', async () => {
    render(<Harness initial={{ dueDate: '2020-01-01' }} />)
    await phrase(locale === 'en' ? 'call mom' : 'ligar para a mãe')
    expect(heading()).toHaveTextContent(messages().when.question)
    await press(messages().continue)
    expect(heading()).toHaveTextContent(messages().time.question)
    expect(helpers().form.getValues()).toMatchObject({ dueDate: '2020-01-01' })
  })

  it('scenario 14: proposes the emoji of the free read and marks a used read', async () => {
    state.read.mockResolvedValue({ read: true, emoji: '🪴', frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(helpers().form.getValues('emoji')).toBe('🪴')
    await press(messages().when.noDate)
    await press('Criar tarefa')
    expect(submit).toHaveBeenCalledWith({ stepCount: 3, usedAiRead: true })
  })

  it('scenario 15: reads on the device offline, names the state, and calls no reader', async () => {
    state.online = false
    render(<Harness />)
    expect(screen.getByText(messages().orbit.offline)).toBeInTheDocument()
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    expect(state.read).not.toHaveBeenCalled()
    expect(heading()).toHaveTextContent(messages().when.question)
    expect(document.querySelector('[data-question-flow]')).toHaveAttribute('data-orbit-state', 'parado')
  })

  it('scenario 16: creates at the message limit with no upsell and no capacity notice', async () => {
    state.messagesUsed = 5
    render(<Harness />)
    await phrase(locale === 'en' ? 'water the plants' : 'regar as plantas')
    await press(messages().when.noDate)
    expect(document.body.textContent).not.toMatch(/Pro|upgrade|limite|limit/i)
    await press('Criar tarefa')
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('scenario 19: advances one step on a double press of an option and submits once per press', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call John' : 'ligar para o João')
    const today = screen.getByRole('button', { name: messages().when.today })
    await act(async () => { today.click(); today.click() })
    expect(heading()).toHaveTextContent(messages().time.question)
  })

  it('answers the phrase step with Enter, as the primary action does, and leaves Shift+Enter to the field', async () => {
    render(<Harness />)
    const field = () => screen.getByLabelText(messages().what.label)
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
    expect(screen.getByText(messages().what.hint)).toBeInTheDocument()
    await type(messages().what.label, locale === 'en' ? 'Read' : 'Ler')
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true }) })
    expect(heading()).toHaveTextContent(messages().what.question)
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }) })
    expect(heading()).not.toHaveTextContent(messages().what.question)
  })

  it('shows the hint and focuses the phrase field on an empty submit', async () => {
    render(<Harness />)
    await press(messages().continue)
    expect(screen.getByText(messages().what.hint)).toBeInTheDocument()
    expect(screen.getByLabelText(messages().what.label)).toHaveFocus()
    expect(heading()).toHaveTextContent(messages().what.question)
  })

  it('marks the words the device read in the shared phrase field and names them in the Orbit line', async () => {
    render(<Harness />)
    expect(screen.getByText(messages().what.lineEmpty)).toBeInTheDocument()
    await type(messages().what.label, locale === 'en' ? 'take my pills every day at 8' : 'tomar remédio todo dia às 8')
    const parts = locale === 'en' ? 'every day at 08:00' : 'todo dia às 08:00'
    expect(screen.getByText(messages().what.lineUnderstood.replace('{parts}', parts))).toBeInTheDocument()
    const marks = screen.getByRole('list', { name: (locale === 'en' ? en : ptBR).habits.form.understood })
    expect(within(marks).getAllByRole('listitem').length).toBeGreaterThan(0)
    expect(screen.getByLabelText(messages().what.label)).toHaveAttribute('maxlength', '200')
  })

  it('moves focus to the question after a step change and describes it with the Orbit line', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call John' : 'ligar para o João')
    expect(heading()).toHaveFocus()
    expect(heading()).toHaveAccessibleDescription(messages().when.line)
  })

  it('moves focus to the question again on a return to the first step', async () => {
    render(<Harness />)
    await phrase(locale === 'en' ? 'call John' : 'ligar para o João')
    await press(messages().back)
    expect(heading()).toHaveTextContent(messages().what.question)
    expect(heading()).toHaveFocus()
  })
})

describe.each(['pt-BR', 'en'] as const)('the detail questions in %s', (locale) => {
  beforeEach(() => { state.locale = locale; state.reducedMotion = false })

  async function toSummary() {
    render(<Harness />)
    await phrase(locale === 'en' ? 'run every day at 7' : 'correr todo dia às 7')
    await press(messages().reminder.no)
  }
  async function openOptional(question: string) {
    await press(messages().more)
    await press(new RegExp(question))
    expect(heading()).toHaveTextContent(question)
  }

  it('scenario 17: lists every optional question as a question with its answer', async () => {
    await toSummary()
    await press(messages().more)
    const list = screen.getByRole('list', { name: messages().more })
    for (const id of ['description', 'checklist', 'subHabits', 'avoid', 'tags', 'goals', 'endDate'] as const) {
      expect(within(list).getByRole('button', { name: new RegExp(messages().optional[id].replace('?', '\\?')) })).toBeInTheDocument()
    }
  })

  it('scenario 17: writes the description and returns to the list', async () => {
    await toSummary()
    await openOptional(messages().optional.description)
    await type(messages().optional.description, 'Antes do café')
    await press(messages().continue)
    expect(helpers().form.getValues('description')).toBe('Antes do café')
    expect(heading()).toHaveTextContent(messages().more)
  })

  it('scenario 17: loads a checklist template through the template question of the checklist step', async () => {
    await toSummary()
    await openOptional(messages().optional.checklist)
    await press(messages().checklist.useTemplate)
    expect(heading()).toHaveTextContent(messages().templates.question)
    await press(/^Manhã/)
    expect(helpers().form.getValues('checklistItems')).toEqual([{ text: 'Separar roupa', isChecked: false }])
    expect(heading()).toHaveTextContent(messages().optional.checklist)
  })

  it('scenario 17: hosts the sub-item editor, then mounts the tag step and the goal step', async () => {
    await toSummary()
    await openOptional(messages().optional.subHabits)
    expect(screen.getByText('sub-habit-editor')).toBeInTheDocument()
    await press(messages().continue)
    await press(new RegExp(messages().optional.tags.replace('?', '\\?')))
    expect(heading()).toHaveTextContent(messages().optional.tags)
    await press('Saúde')
    expect(screen.getByRole('button', { name: 'Saúde' })).toHaveAttribute('aria-pressed', 'true')
    await press(messages().continue)
    await press(new RegExp(messages().optional.goals.replace('?', '\\?')))
    expect(heading()).toHaveTextContent(messages().optional.goals)
    await press('Correr 5 km, 40%')
    expect(state.goalToggle).toHaveBeenCalledWith('goal-1')
  })

  it.each([true, false])('scenario 17: asks for the slip alert after a habit to avoid, with Pro %s', async (pro) => {
    state.pro = pro
    await toSummary()
    await openOptional(messages().optional.avoid)
    await press(messages().optional.yes)
    expect(helpers().form.getValues('isBadHabit')).toBe(true)
    expect(heading()).toHaveTextContent(messages().optional.slipAlert)
    if (pro) {
      await act(async () => { fireEvent.click(screen.getByRole('switch')) })
      expect(helpers().form.getValues('slipAlertEnabled')).toBe(true)
    } else {
      expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    }
    await press(messages().continue)
    expect(heading()).toHaveTextContent(messages().more)
  })

  it('scenario 17: adds and removes an end date', async () => {
    await toSummary()
    await openOptional(messages().optional.endDate)
    await act(async () => { helpers().form.setValue('endDate', '2026-12-31', { shouldDirty: true }) })
    expect(screen.getByRole('button', { name: messages().optional.removeEndDate }).closest('[data-end-date-row]')).toHaveClass('gap-3')
    await press(messages().optional.removeEndDate)
    expect(helpers().form.getValues('endDate')).toBe('')
    await press(messages().optional.none)
    expect(heading()).toHaveTextContent(messages().more)
  })

  it('scenario 17: shows the parent question in edit only', async () => {
    render(<Harness mode="edit" parentField={<p>parent-picker</p>} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await press(messages().more)
    await press(new RegExp(messages().optional.parent.replace('?', '\\?')))
    expect(screen.getByText('parent-picker')).toBeInTheDocument()
  })

  const optionalRow = (id: 'tags' | 'goals' | 'subHabits' | 'parent') =>
    within(screen.getByRole('list', { name: messages().more })).getByRole('button', { name: new RegExp(messages().optional[id].replace('?', '\\?')) })

  it('scenario 17: answers the tag, goal and sub-item rows with the names the person chose, never a count', async () => {
    render(<Harness goalIds={['goal-1']} subHabitTitles={['Alongar', '  ', 'Beber água']} />)
    await phrase(locale === 'en' ? 'run every day at 7' : 'correr todo dia às 7')
    await press(messages().reminder.no)
    await openOptional(messages().optional.tags)
    await press('Saúde')
    await press(messages().continue)
    expect(optionalRow('tags').querySelector('[data-question-value]')).toHaveTextContent(/^Saúde$/)
    expect(optionalRow('goals').querySelector('[data-question-value]')).toHaveTextContent(/^Correr 5 km$/)
    expect(optionalRow('subHabits').querySelector('[data-question-value]')).toHaveTextContent(locale === 'en' ? /^Alongar and Beber água$/ : /^Alongar e Beber água$/)
  })

  it('scenario 17: names a linked goal the goal list does not hold from the links of the habit, and counts a goal with no name yet', async () => {
    const view = render(<Harness mode="edit" goalIds={['goal-77', 'goal-1']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await press(messages().more)
    expect(optionalRow('goals').querySelector('[data-question-value]')).toHaveTextContent(locale === 'en' ? /^Ler 12 livros and Correr 5 km$/ : /^Ler 12 livros e Correr 5 km$/)
    view.unmount()
    render(<Harness mode="edit" goalIds={['goal-77', 'goal-99']} linkedGoals={[{ id: 'goal-77', title: 'Ler 12 livros' }]} subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await press(messages().more)
    expect(optionalRow('goals').querySelector('[data-question-value]')).toHaveTextContent(/^2$/)
  })

  it('scenario 17: leaves the tag, goal and sub-item rows with no answer when the person chose none', async () => {
    await toSummary()
    await press(messages().more)
    for (const id of ['tags', 'goals', 'subHabits'] as const) expect(optionalRow(id).querySelector('[data-question-value]')).toBeNull()
  })

  it('scenario 17: answers the parent row with the parent the edit holds', async () => {
    render(<Harness mode="edit" parentField={<p>parent-picker</p>} parentValue="Rotina da manhã" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await press(messages().more)
    expect(optionalRow('parent').querySelector('[data-question-value]')).toHaveTextContent(/^Rotina da manhã$/)
  })

  it('scenario 18: asks the reminder kind with one quick option for each kind and no switch, radio or second heading', async () => {
    await toSummary()
    await press(new RegExp(`^${messages().summary.reminder}`))
    expect(heading()).toHaveTextContent(messages().reminderKind.question)
    const options = within(screen.getByRole('group', { name: messages().reminderKind.question })).getAllByRole('button')
    expect(options.map((option) => option.textContent)).toEqual([messages().reminderKind.scheduled, messages().reminderKind.repeat, messages().reminder.no])
    expect(options.map((option) => option.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true'])
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    await press(messages().reminderKind.repeat)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
  })

  it('scenario 18: turns the reminder off from the reminder kinds in one press and returns to the summary', async () => {
    await toSummary()
    await press(new RegExp(`^${messages().summary.reminder}`))
    await press(messages().reminderKind.scheduled)
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    await press(messages().reminder.no)
    expect(helpers().form.getValues('reminderEnabled')).toBe(false)
    expect(heading()).toHaveTextContent(messages().confirm.question)
  })

  it('scenario 18: offers an undated item the repeat only', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Alongar', itemType: 'habit', isGeneral: true }} />)
    await press(new RegExp(`^${messages().summary.reminder}`))
    const options = within(screen.getByRole('group', { name: messages().reminderKind.question })).getAllByRole('button')
    expect(options.map((option) => option.textContent)).toEqual([messages().reminderKind.repeat, messages().reminder.no])
    await press(messages().reminderKind.repeat)
    expect(helpers().form.getValues()).toMatchObject({ reminderEnabled: true, repeatReminder: { intervalMinutes: 30 } })
    expect(state.reminderTimes).toEqual([])
  })

  const formCopy = () => (locale === 'en' ? en : ptBR).habits.form
  const reminderChips = () => document.querySelectorAll('[data-reminder-chip]')
  async function toReminderKinds() {
    await toSummary()
    await press(new RegExp(`^${messages().summary.reminder}`))
    await press(messages().reminderKind.scheduled)
  }
  async function setTime(label: string, value: string) {
    await act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }) })
  }

  it('scenario 18: turns the reminder on with the default times and shows the permission notice with its way to the settings', async () => {
    await toReminderKinds()
    expect(helpers().form.getValues('reminderEnabled')).toBe(true)
    expect(screen.getByRole('button', { name: messages().reminderKind.scheduled })).toHaveAttribute('aria-pressed', 'true')
    expect(state.reminderTimes).toEqual([0, 15])
    expect(reminderChips()).toHaveLength(2)
    const notice = screen.getByRole('link', { name: formCopy().reminderPermissionNeeded })
    expect(notice).toHaveAttribute('href', '/profile/notifications')
    expect(notice).toHaveAccessibleDescription(formCopy().reminderSettingsDescription)
  })

  it('scenario 18: adds an offset preset, then a custom offset before the time', async () => {
    await toReminderKinds()
    const preset = HABIT_REMINDER_PRESETS.find((item) => item.value === 30)!
    await press(formCopy().reminderAdd)
    await press(lookup(locale === 'en' ? en : ptBR, preset.key))
    expect(state.reminderTimes).toEqual([30, 15, 0])
    await press(formCopy().reminderAdd)
    await press(formCopy().reminderCustom)
    await act(async () => { fireEvent.change(screen.getByRole('spinbutton', { name: formCopy().reminderCustomLabel }), { target: { value: '45' } }) })
    await press((locale === 'en' ? en : ptBR).common.add)
    expect(state.reminderTimes).toEqual([45, 30, 15, 0])
    expect(reminderChips()).toHaveLength(4)
  })

  it('scenario 18: adds a clock reminder for the day before', async () => {
    await toReminderKinds()
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: formCopy().scheduledReminderDayBefore })) })
    await setTime(formCopy().scheduledReminderTime, '21:00')
    await act(async () => { fireEvent.blur(screen.getByLabelText(formCopy().scheduledReminderTime)) })
    expect(helpers().form.getValues('scheduledReminders')).toEqual([{ when: 'day_before', time: '21:00' }])
    expect(reminderChips()).toHaveLength(3)
  })

  it('scenario 18: repeats every 30 minutes inside the active hours and drops the fixed times', async () => {
    await toReminderKinds()
    await press(messages().reminderKind.repeat)
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30 })
    expect(state.reminderTimes).toEqual([])
    expect(screen.getByRole('switch', { name: formCopy().repeatAllDay })).toBeChecked()
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: formCopy().repeatAllDay })) })
    await setTime(formCopy().repeatActiveStart, '09:00')
    await setTime(formCopy().repeatActiveEnd, '18:00')
    expect(helpers().form.getValues('repeatReminder')).toMatchObject({ intervalMinutes: 30, activeStart: '09:00', activeEnd: '18:00' })
    await press(messages().continue)
    expect(heading()).toHaveTextContent(messages().confirm.question)
  })

  it('opens the end time question from the length value and refuses an end before the start', async () => {
    await toSummary()
    await press(new RegExp(`^${messages().summary.duration}`))
    expect(heading()).toHaveTextContent(messages().duration.question)
    await act(async () => { helpers().form.setValue('dueEndTime', '06:00', { shouldDirty: true }) })
    await press(messages().continue)
    expect(heading()).toHaveTextContent(messages().duration.question)
    await press(messages().duration.none)
    expect(helpers().form.getValues('dueEndTime')).toBe('')
    expect(heading()).toHaveTextContent(messages().confirm.question)
  })
})

describe.each(['pt-BR', 'en'] as const)('the monthly repeat and the conversation draft in %s', (locale) => {
  beforeEach(() => { state.locale = locale; state.reducedMotion = false })

  it('scenario 5: picks days 1 and 15 of the month and notes the short months for day 31', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Pagar contas', itemType: 'habit', frequencyUnit: 'Month', frequencyQuantity: 1, isFlexible: false, dueDate: '2026-11-13', monthDays: [] }} />)
    await press(new RegExp(`^${messages().summary.when}`))
    expect(heading()).toHaveTextContent(messages().repeat.question)
    const days = within(screen.getByRole('group', { name: (locale === 'en' ? en : ptBR).habits.form.monthDaysQuestion }))
    await act(async () => { fireEvent.click(days.getByRole('button', { name: '1' })) })
    await act(async () => { fireEvent.click(days.getByRole('button', { name: '15' })) })
    expect(helpers().form.getValues('monthDays')).toEqual(expect.arrayContaining([1, 15]))
    await act(async () => { fireEvent.click(days.getByRole('button', { name: '31' })) })
    expect(screen.getByText((locale === 'en' ? en : ptBR).habits.form.monthDaysShortMonth)).toBeInTheDocument()
  })

  it('scenario 10: opens a conversation draft on the summary with the notice', () => {
    render(<GuidedFromConversation />)
    expect(heading()).toHaveTextContent(messages().confirm.question)
    expect(heading()).toHaveAccessibleDescription((locale === 'en' ? en : ptBR).habits.form.fromConversation)
  })
})

function GuidedFromConversation() {
  const formHelpers = useHabitForm({ initialData: { title: 'Ler 10 páginas', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' } })
  const tags = useTagSelection()
  return <QueryClientProvider client={queryClient}><GuidedHabitFlow mode="edit" formHelpers={formHelpers} lockedGeneral={null} fromConversation pending={false} saveError={null} createLabel="Salvar" onSubmit={submit} onClose={close}
    fields={{ tags, selectedGoalIds: [], atGoalLimit: false, onToggleGoal: vi.fn(), reminderTimes: [], onReminderTimesChange: vi.fn() }} /></QueryClientProvider>
}

const savedValues = () => helpers().form.getValues() as Parameters<typeof buildCreateHabitRequest>[0]

describe('the request body of the guided flow', () => {
  beforeEach(() => { state.locale = 'pt-BR'; state.reducedMotion = false })

  it('creates with the body the current form sends for a task tomorrow at 8:00 with a reminder', async () => {
    render(<Harness />)
    await phrase('ligar para o João')
    await press(ptBR.habits.flow.when.tomorrow)
    await press('08:00')
    await press(ptBR.habits.flow.reminder.yes)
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
  })

  it('edits with the body the current form sends when only the time changes', async () => {
    const stored = { title: 'Correr', itemType: 'habit' as const, frequencyUnit: 'Day' as const, frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }
    render(<Harness mode="edit" subHabits={false} initial={stored} />)
    await press(/Hora/)
    await press('20:00')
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
  })
})

describe('the guided edit flow', () => {
  beforeEach(() => { state.locale = 'pt-BR'; state.reducedMotion = false })

  it('scenario 9 and 10: opens on the summary with the stored values and leaves an unchanged edit clean', () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }} />)
    expect(heading()).toHaveTextContent(ptBR.habits.flow.confirm.question)
    expect(screen.getByRole('button', { name: /Hora/ })).toHaveTextContent('07:00')
    expect(helpers().form.formState.isDirty).toBe(false)
    expect(state.read).not.toHaveBeenCalled()
  })

  it('scenario 9: changes the time only and returns to the summary', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00' }} />)
    await press(/Hora/)
    await press('20:00')
    expect(heading()).toHaveTextContent(ptBR.habits.flow.confirm.question)
    expect(heading()).toHaveFocus()
    expect(helpers().form.getValues()).toMatchObject({ title: 'Correr', frequencyUnit: 'Day', dueDate: '2026-11-13', dueTime: '20:00' })
  })

  it('renames in edit with no read of the new words', async () => {
    render(<Harness mode="edit" subHabits={false} initial={{ title: 'Correr', itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' }} />)
    await press(new RegExp(ptBR.habits.flow.summary.title))
    await type(ptBR.habits.flow.what.label, 'Correr às 9')
    await press(ptBR.habits.flow.continue)
    expect(helpers().form.getValues()).toMatchObject({ title: 'Correr às 9', dueTime: '' })
    expect(heading()).toHaveTextContent(ptBR.habits.flow.confirm.question)
    expect(state.read).not.toHaveBeenCalled()
  })
})

describe('the guided When question before the account time zone is known', () => {
  beforeEach(() => { state.locale = 'en'; state.reducedMotion = false; state.timeZone = undefined })

  const card = (name: string) => screen.getByRole('button', { name })

  it('holds the day cards and the typed words, then gives the account day', async () => {
    const view = render(<Harness />)
    await phrase('call the bank')
    for (const name of [messages().when.today, messages().when.tomorrow, messages().when.everyDay]) {
      expect(card(name)).toHaveAttribute('aria-busy', 'true')
      expect(card(name)).toBeDisabled()
    }
    expect(card(messages().when.noDate)).toBeEnabled()
    await type(messages().when.freeLabel, 'tomorrow')
    expect(card(messages().continue)).toHaveAttribute('aria-busy', 'true')
    await act(async () => { fireEvent.keyDown(screen.getByLabelText(messages().when.freeLabel), { key: 'Enter' }) })
    expect(screen.queryByText(messages().when.unresolved)).not.toBeInTheDocument()
    expect(state.interpret).not.toHaveBeenCalled()
    state.timeZone = 'Pacific/Kiritimati'
    view.rerender(<Harness />)
    expect(card(messages().when.tomorrow)).toBeEnabled()
    expect(screen.getByLabelText(messages().when.freeLabel)).toHaveValue('tomorrow')
    await press(messages().continue)
    expect(helpers().form.getValues('dueDate')).toBe('2026-11-15')
  })
})
