import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { advance, control, heading, labelOf, partWord, primary, settle, tap, tapPart, text } from '@/__tests__/support/habit-flow-dom'

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined), set: vi.fn() }),
}))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/', useSearchParams: () => new URLSearchParams(), useParams: () => ({}),
  useRouter: () => router,
}))

const requests: { method: string; path: string; body?: unknown }[] = []
const behaviour = { saveStatus: 200, detail: 'ok' as 'ok' | 'pending' | 'fail', read: Promise.resolve(), detailOverrides: {} as Record<string, unknown>, savedOverrides: {} as Record<string, unknown>, pro: true }
const STORED = createMockHabit({ id: 'habit-1', title: 'Run', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00', scheduledDates: ['2026-11-13'] })
const onOpenChange = vi.fn()
const onSaved = vi.fn()
const flow = en.habits.flow
const change = en.habits.sentence.change
let queryClient: QueryClient

function detailResponse(): Promise<Response> | Response {
  if (behaviour.detail === 'pending') return new Promise<Response>(() => {})
  if (behaviour.detail === 'fail') return Response.json({ error: 'The server is not available.' }, { status: 500 })
  return Response.json({ ...makeHabitDetail(), ...STORED, children: [], linkedGoals: [], tags: [], slipAlertEnabled: false, ...behaviour.detailOverrides, ...behaviour.savedOverrides })
}

beforeEach(() => {
  requests.length = 0
  behaviour.saveStatus = 200
  behaviour.detail = 'ok'
  behaviour.read = Promise.resolve()
  behaviour.detailOverrides = {}
  behaviour.savedOverrides = {}
  behaviour.pro = true
  Object.values(router).forEach((spy) => spy.mockReset())
  onOpenChange.mockReset()
  onSaved.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve()
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const method = init?.method ?? 'GET'
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ method, path, body })
    if (method === 'PUT' && path === API.habits.update(STORED.id)) return behaviour.saveStatus === 200 ? Response.json({ id: STORED.id }) : Response.json({ error: 'The server is not available.' }, { status: behaviour.saveStatus })
    if (method === 'GET' && path === API.habits.get(STORED.id)) { await behaviour.read; return detailResponse() }
    if (path === API.habits.detail(STORED.id)) return Response.json({ ...makeHabitDetail(), id: STORED.id, title: STORED.title })
    const page = { items: [], totalCount: 0, totalPages: 1, page: 1, pageSize: 200 }
    if (path === API.habits.list || path === API.goals.list) return Response.json(page)
    if (path === API.tags.list || path === API.checklistTemplates.list) return Response.json([])
    if (path === API.profile.get) return Response.json({ name: 'Test', timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: behaviour.pro, language: 'en' })
    return Response.json({})
  })
})
afterEach(async () => {
  await queryClient.cancelQueries()
  queryClient.clear()
  vi.unstubAllGlobals()
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  window.dispatchEvent(new Event('online'))
})

const modal = (props: Partial<React.ComponentProps<typeof EditHabitModal>> = {}, locale: 'en' | 'pt-BR' = 'en') => (
  <QueryClientProvider client={queryClient}>
    <NextIntlClientProvider locale={locale} messages={(locale === 'en' ? en : ptBR) as never} timeZone="UTC">
      <EditHabitModal open habit={STORED} onOpenChange={onOpenChange} onSaved={onSaved} {...props} />
    </NextIntlClientProvider>
  </QueryClientProvider>
)
async function open(props: Partial<React.ComponentProps<typeof EditHabitModal>> = {}) {
  const view = render(modal(props))
  await settle()
  await waitFor(() => { expect(queryClient.isFetching({ queryKey: profileKeys.all })).toBe(0) })
  return view
}
const saves = () => requests.filter((request) => request.method === 'PUT' && request.path === API.habits.update(STORED.id))
const word = (value: string) => control(change.replace('{text}', value))
const alerts = () => screen.queryAllByRole('alert').map((node) => text(node))
const toNight = async () => {
  await tap(change.replace('{text}', '07:00'))
  await tap('20:00')
}

describe('the edit flow as the full screen editor', () => {
  it('opens on the sentence of the stored habit, and closes at once when nothing changed', async () => {
    await open()
    expect(word('07:00')).toBeDefined()
    expect(heading()).toBe(flow.confirm.question)
    await tap(flow.back)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('asks before it drops a change, and keeps editing when the person says so', async () => {
    await open()
    await toNight()
    await tap(flow.back)
    expect(onOpenChange).not.toHaveBeenCalled()
    await tap(en.common.keepEditing)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(word('20:00')).toBeDefined()
    await tap(flow.back)
    await tap(en.common.discardChangesAction)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(saves()).toHaveLength(0)
  })

  it('saves the changed time in one request', async () => {
    await open()
    await toNight()
    await primary()
    expect(saves()).toHaveLength(1)
    expect(saves()[0]!.body).toMatchObject({ title: 'Run', dueTime: '20:00' })
  })

  it('opens the name question with the reason when the person saves with no name', async () => {
    await open()
    await tapPart('what')
    await act(async () => { fireEvent.change(screen.getByLabelText(flow.what.label), { target: { value: '' } }) })
    await tap(flow.back)
    await primary()
    await settle()
    expect(saves()).toHaveLength(0)
    expect(screen.getByLabelText(flow.what.label)).toBeInTheDocument()
    expect(alerts().length).toBeGreaterThan(0)
  })

  it('keeps the change and says why when the save fails, then saves again', async () => {
    behaviour.saveStatus = 500
    await open()
    await toNight()
    await primary()
    expect(saves()).toHaveLength(1)
    expect(alerts().length).toBeGreaterThan(0)
    expect(word('20:00')).toBeDefined()
    behaviour.saveStatus = 200
    await primary()
    expect(saves()).toHaveLength(2)
    expect(saves()[1]!.body).toEqual(saves()[0]!.body)
  })

  it('opens on the step that the row pressed names', async () => {
    await open({ startStep: 'time' })
    expect(screen.getByRole('slider', { name: en.habits.sentence.hourLabel })).toBeInTheDocument()
  })

  it('opens a draft of the conversation on the summary of the habit with its notice', async () => {
    await open({ initialSuggestion: habitSuggestionDraftFixture })
    for (let step = 0; step < 8 && heading() !== flow.confirm.question; step += 1) await advance()
    expect(heading()).toBe(flow.confirm.question)
    expect(screen.getByText(en.habits.form.fromConversation)).toBeInTheDocument()
  })

  it('states that it cannot save with no network, keeps the change and sends nothing', async () => {
    await open()
    await toNight()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    window.dispatchEvent(new Event('offline'))
    await primary()
    expect(saves()).toHaveLength(0)
    expect(onSaved).not.toHaveBeenCalled()
    expect(await screen.findByText(en.offline.edit.title)).toBeInTheDocument()
    expect(screen.getByText(en.offline.edit.reason)).toBeInTheDocument()
    expect(screen.queryByText(en.offline.create.title)).not.toBeInTheDocument()
    expect(word('20:00')).toBeDefined()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    act(() => { window.dispatchEvent(new Event('online')) })
  })

  it('puts the reason it cannot save before the options in a wide window, where the end of the panel can be out of view', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      await open()
      const reason = await screen.findByText(en.offline.edit.reason)
      const option = screen.getByRole('button', { name: new RegExp(`^${en.habits.form.tags}`) })
      expect(reason.compareDocumentPosition(option) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    } finally {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
      act(() => { window.dispatchEvent(new Event('online')) })
    }
  })
})

const ptWord = (value: string, locale: typeof en | typeof ptBR) => control(locale.habits.sentence.change.replace('{text}', value))

describe('the edit flow on a locked When word', () => {
  it('opens no step from the locked When word of an undated task', async () => {
    const general = createMockHabit({ id: STORED.id, title: 'Pack the bag', isGeneral: true, frequencyUnit: null, frequencyQuantity: null, dueDate: undefined, dueTime: null, scheduledDates: [] })
    behaviour.detailOverrides = { ...general }
    await open({ habit: general, lockedGeneral: true })
    const locked = partWord('when')!
    expect(locked).toHaveAttribute('aria-disabled', 'true')
    expect(labelOf(locked).endsWith(en.common.locked)).toBe(true)
    await act(async () => { fireEvent.click(locked) })
    expect(heading()).toBe(flow.confirm.question)
    expect(partWord('time')).toBeNull()
  })
})

describe('the stored reminder of the edit flow when the time is cleared', () => {
  it.each([
    ['a clock reminder', { scheduledReminders: [{ when: 'same_day' as const, time: '06:30' }], repeatReminder: null }],
    ['a repeat reminder', { scheduledReminders: [], repeatReminder: { intervalMinutes: 30, activeStart: '08:00', activeEnd: '20:00' } }],
  ])('keeps %s in the save and on the summary', async (_name, stored) => {
    const habit = createMockHabit({ ...STORED, reminderEnabled: true, reminderTimes: [], ...stored })
    behaviour.detailOverrides = { ...habit }
    await open({ habit })
    await tapPart('time')
    await tap(flow.time.none)
    await primary()
    const body = saves()[0]!.body as Record<string, unknown>
    expect(body).not.toHaveProperty('dueTime')
    expect(body).toMatchObject({ reminderEnabled: true })
    if (habit.repeatReminder) expect(body.repeatReminder).toEqual(habit.repeatReminder)
    else expect(body.scheduledReminders).toEqual(habit.scheduledReminders)
  })

  it('states no reminder on the summary and sends none when only offset reminders remain', async () => {
    const habit = createMockHabit({ ...STORED, reminderEnabled: true, reminderTimes: [15], scheduledReminders: [], repeatReminder: null })
    behaviour.detailOverrides = { ...habit }
    await open({ habit })
    await tapPart('time')
    await tap(flow.time.none)
    expect(partWord('remind')).toBeNull()
    await primary()
    expect(saves()[0]!.body).toMatchObject({ reminderEnabled: false, scheduledReminders: [], relativeReminders: [] })
  })
})

describe('the result dialog of the edit flow', () => {
  it('names the change, opens Today in one navigation and closes the edit once', async () => {
    await open()
    await toNight()
    behaviour.savedOverrides = { dueTime: '20:00' }
    await primary()
    const dialog = await screen.findByRole('dialog', { name: en.result.title })
    await waitFor(() => expect(dialog).toHaveAccessibleDescription(en.result.habit.updated))
    await tap(en.result.seeToday)
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'))
    expect(router.push).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onSaved).toHaveBeenCalled()
  })
})

describe('the stored details of the edit flow', () => {
  const save = () => screen.getByRole('button', { name: en.common.save })

  it('states a wait on the summary with no sentence to press, and sends nothing from the save', async () => {
    behaviour.detail = 'pending'
    await open()
    expect(heading()).toBe(flow.confirm.question)
    const loading = screen.getByRole('status', { name: en.common.loading })
    expect(loading).toHaveAttribute('aria-busy', 'true')
    expect(save()).toHaveAttribute('aria-busy', 'true')
    expect(document.querySelector('.animate-spin')).toBeNull()
    await act(async () => { save().click() })
    expect(saves()).toHaveLength(0)
  })

  it('states a failed detail read with a retry, keeps the save off, and reads again on the retry', async () => {
    behaviour.detail = 'fail'
    await open()
    await waitFor(() => expect(screen.queryAllByRole('alert').length).toBeGreaterThan(0))
    expect(save()).toBeDisabled()
    expect(saves()).toHaveLength(0)
    const reads = () => requests.filter((request) => request.method === 'GET' && request.path === API.habits.get(STORED.id)).length
    const before = reads()
    behaviour.detail = 'ok'
    await tap(en.common.retry)
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
    await waitFor(() => expect(screen.queryAllByRole('alert')).toHaveLength(0))
    expect(save()).toBeEnabled()
    expect(word('07:00')).toBeDefined()
  })

  it('never holds the fields of a habit created offline', async () => {
    const offline = createMockHabit({ ...STORED, id: 'offline-habit-1' })
    await open({ habit: offline })
    expect(screen.queryByRole('status', { name: en.common.loading })).not.toBeInTheDocument()
    expect(screen.queryAllByRole('alert')).toHaveLength(0)
    expect(save()).toBeEnabled()
  })

  it('shows the stored values and an enabled save once the details load', async () => {
    await open()
    expect(word('07:00')).toBeDefined()
    expect(save()).toBeEnabled()
    expect(screen.queryByRole('status', { name: en.common.loading })).not.toBeInTheDocument()
  })
})

describe('the dismissal of the edit flow', () => {
  const discardTitle = () => screen.queryByRole('dialog', { name: en.common.discardChangesTitle })
  const escape = async () => { await userEvent.keyboard('{Escape}') }
  const asked = () => screen.findByRole('dialog', { name: en.common.discardChangesTitle })
  const optional = async (name: string) => {
    await waitFor(() => expect(control(flow.more)).toBeDefined())
    await tap(flow.more)
    await tap(new RegExp(`^${name}(,|$)`))
  }
  const draft = async (value: string, commit: boolean) => {
    await optional(en.habits.form.checklist)
    const input = screen.getByPlaceholderText(en.habits.form.checklistPlaceholder)
    await act(async () => { fireEvent.change(input, { target: { value } }) })
    if (commit) await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
  }

  it.each(['Escape', 'Back'])('closes an unchanged editor through %s with no question', async (path) => {
    await open()
    if (path === 'Escape') await escape()
    else await tap(flow.back)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(discardTitle()).not.toBeInTheDocument()
  })

  it('asks before discarding a deliberate switch to No date', async () => {
    await open()
    await tap(flow.more)
    await tap(flow.summary.type)
    await tap(new RegExp(`^${en.habits.form.typeTask}`))
    await tapPart('when')
    await tap(flow.when.noDate)
    await tap(flow.close)
    expect(await asked()).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('asks before discarding an added checklist item, keeps it on Keep editing, and closes once on discard', async () => {
    await open()
    await draft('Shoes', true)
    expect(screen.getByDisplayValue('Shoes')).toBeInTheDocument()
    await escape()
    await userEvent.click(within(await asked()).getByRole('button', { name: en.common.keepEditing }))
    await waitFor(() => expect(discardTitle()).not.toBeInTheDocument())
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('Shoes')).toBeInTheDocument()
    await escape()
    await userEvent.click(within(await asked()).getByRole('button', { name: en.common.discardChangesAction }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(saves()).toHaveLength(0)
  })

  it('guards a checklist item that was typed and not added', async () => {
    await open()
    await draft('Shoes', false)
    await escape()
    expect(await asked()).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('keeps a tag name that is typed before the stored details arrive', async () => {
    let arrive = () => {}
    behaviour.read = new Promise<void>((resolve) => { arrive = resolve })
    await open({ startStep: 'optional:tags' })
    const field = screen.getByRole('textbox', { name: en.habits.form.newTag })
    await act(async () => { fireEvent.change(field, { target: { value: 'Health' } }) })
    arrive()
    await settle()
    expect(field).toHaveValue('Health')
    await escape()
    expect(await asked()).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('asks before the plans page takes the place of a changed habit', async () => {
    behaviour.pro = false
    await open()
    await toNight()
    await optional(en.habits.form.avoidGroup)
    await tap(flow.optional.yes)
    await tap(new RegExp(`^${flow.optional.yes}`))
    expect(await asked()).toBeInTheDocument()
    expect(router.push).not.toHaveBeenCalled()
    await userEvent.click(within(await asked()).getByRole('button', { name: en.common.discardChangesAction }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/upgrade'))
  })

  it('leaves with no question after the typed checklist item is cleared', async () => {
    await open()
    await draft('Shoes', false)
    await act(async () => { fireEvent.change(screen.getByPlaceholderText(en.habits.form.checklistPlaceholder), { target: { value: '' } }) })
    await escape()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(discardTitle()).not.toBeInTheDocument()
  })

  it('confirms the draft of a tag name, keeps it on Keep editing and closes the editor once on discard', async () => {
    await open()
    await optional(en.habits.form.tags)
    await tap(en.common.add)
    await userEvent.type(screen.getByPlaceholderText(en.habits.form.tagName), 'Health')
    await escape()
    await userEvent.click(within(await asked()).getByRole('button', { name: en.common.keepEditing }))
    await waitFor(() => expect(discardTitle()).not.toBeInTheDocument())
    expect(screen.getByDisplayValue('Health')).toBeInTheDocument()
    await escape()
    await userEvent.click(within(await asked()).getByRole('button', { name: en.common.discardChangesAction }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(saves()).toHaveLength(0)
  })
})
