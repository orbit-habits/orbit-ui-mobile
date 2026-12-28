import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { advance, checked, control, controls, heading, labelOf, partWord, presses, primary, settle, tap, tapPart, text, type } from '@/__tests__/support/habit-flow-dom'

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('user-1') } : undefined), set: vi.fn() }),
}))
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: () => '/habits/new', useSearchParams: () => new URLSearchParams(), useParams: () => ({}),
  useRouter: () => router,
}))

const requests: { method: string; path: string; body?: unknown }[] = []
const SAVED_ID = '3f0f8a52-6b0e-4f55-9a8e-1d6f3a9c2b11'
const UNREAD = { read: false, emoji: null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }
const behaviour = { createStatus: 200, createError: 'The server is not available.', reads: [] as object[], saved: null as object | null, clock24: true, createCode: undefined as string | undefined, hold: null as Promise<void> | null, holdRead: null as Promise<void> | null }
const onOpenChange = vi.fn()
const onCreated = vi.fn()
const flow = en.habits.flow
let queryClient: QueryClient

async function answerSaved() {
  if (behaviour.holdRead) await behaviour.holdRead
  return Response.json(behaviour.saved ?? {})
}

beforeEach(() => {
  requests.length = 0
  behaviour.createStatus = 200
  behaviour.reads = []
  behaviour.saved = null
  behaviour.clock24 = true
  behaviour.createCode = undefined
  behaviour.hold = null
  behaviour.holdRead = null
  Object.values(router).forEach((spy) => spy.mockReset())
  onOpenChange.mockReset()
  onCreated.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve()
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const method = init?.method ?? 'GET'
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ method, path, body })
    if (method === 'POST' && (path === API.habits.create || path.endsWith('/sub-habits'))) {
      if (behaviour.hold) await behaviour.hold
      return behaviour.createStatus === 200 ? Response.json({ id: SAVED_ID }) : Response.json({ error: behaviour.createError, errorCode: behaviour.createCode }, { status: behaviour.createStatus })
    }
    if (path === API.habits.readPhrase) return Response.json(behaviour.reads.shift() ?? UNREAD)
    if (method === 'GET' && path === API.habits.get(SAVED_ID)) return answerSaved()
    const page = { items: [], totalCount: 0, totalPages: 1, page: 1, pageSize: 200 }
    if (path === API.habits.list || path === API.goals.list) return Response.json(page)
    if (path === API.tags.list || path === API.checklistTemplates.list) return Response.json([])
    if (path === API.profile.get) return Response.json({ name: 'Test', timeZone: 'UTC', uses24HourClock: behaviour.clock24, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: true, language: 'en' })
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

const modal = (props: Partial<React.ComponentProps<typeof CreateHabitModal>> = {}, locale: 'en' | 'pt-BR' = 'en') => (
  <QueryClientProvider client={queryClient}>
    <NextIntlClientProvider locale={locale} messages={(locale === 'en' ? en : ptBR) as never} timeZone="UTC">
      <CreateHabitModal open presentation="screen" onOpenChange={onOpenChange} onCreated={onCreated} {...props} />
    </NextIntlClientProvider>
  </QueryClientProvider>
)
async function open(props: Partial<React.ComponentProps<typeof CreateHabitModal>> = {}, locale: 'en' | 'pt-BR' = 'en') {
  const view = render(modal(props, locale))
  await settle()
  await settle()
  return view
}
const posts = (path: string = API.habits.create) => requests.filter((request) => request.method === 'POST' && request.path === path)
const alerts = () => screen.queryAllByRole('alert').map((node) => text(node))

describe('the create flow as the full screen editor', () => {
  it('opens on the question of the name from the first paint, with a way to close', () => {
    render(modal())
    expect(screen.getByLabelText(flow.what.label)).toBeInTheDocument()
    expect(control(flow.close)).toBeDefined()
  })

  it('creates a task with no date from the phrase to the saved answer, in one request', async () => {
    await open()
    await type(flow.what.label, 'tidy the garage')
    await primary()
    await tap(flow.when.noDate)
    await primary()
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'tidy the garage' })
    await settle()
    expect(document.body.textContent).toContain(en.result.savedUnread)
  })

  it('creates a sub-habit under its parent through the sub-habit request', async () => {
    const parent = createMockHabit({ id: 'parent-1', title: 'Morning routine', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13' })
    await open({ parentHabit: parent })
    await type(flow.what.label, 'stretch')
    await primary()
    await tap(flow.when.noDate)
    await primary()
    expect(posts()).toHaveLength(0)
    expect(posts(API.habits.subHabits('parent-1'))).toHaveLength(1)
    expect(posts(API.habits.subHabits('parent-1'))[0]!.body).toMatchObject({ title: 'stretch' })
  })

  it('opens a draft of the conversation on the summary with its notice, and saves it in one request', async () => {
    await open({ initialSuggestion: habitSuggestionDraftFixture, fromConversation: true })
    expect((screen.getByLabelText(flow.what.label) as HTMLTextAreaElement).value).toBe('Read')
    for (let step = 0; step < 8 && heading() !== flow.confirm.question; step += 1) await advance()
    expect(heading()).toBe(flow.confirm.question)
    expect(screen.getByText(en.habits.form.fromConversation)).toBeInTheDocument()
    await primary()
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'Read', frequencyUnit: 'Day', dueTime: '22:00', checklistItems: [{ text: 'Choose a book' }, { text: 'Read a page' }] })
  })

  it('closes at once when nothing changed, and asks before it drops what the person wrote', async () => {
    const empty = await open({ presentation: 'sheet' })
    await tap(flow.close)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    empty.unmount()
    onOpenChange.mockClear()
    await open({ presentation: 'sheet' })
    await type(flow.what.label, 'tidy the garage')
    await tap(flow.close)
    expect(onOpenChange).not.toHaveBeenCalled()
    const keep = control(en.common.keepEditing)
    expect(keep).toBeDefined()
    await tap(en.common.keepEditing)
    expect(onOpenChange).not.toHaveBeenCalled()
    await tap(flow.close)
    await tap(en.common.discardChangesAction)
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(posts()).toHaveLength(0)
  })

  it('goes back to the name with the words kept', async () => {
    await open()
    await type(flow.what.label, 'tidy the garage')
    await primary()
    await tap(flow.back)
    expect((screen.getByLabelText(flow.what.label) as HTMLTextAreaElement).value).toBe('tidy the garage')
  })

  it('keeps the answers and says why when the save fails, then saves the same habit on the next press', async () => {
    behaviour.createStatus = 500
    await open()
    await type(flow.what.label, 'tidy the garage')
    await primary()
    await tap(flow.when.noDate)
    await primary()
    expect(posts()).toHaveLength(1)
    expect(alerts().length).toBeGreaterThan(0)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(controls().some((node) => labelOf(node).includes('tidy the garage'))).toBe(true)
    behaviour.createStatus = 200
    await primary()
    expect(posts()).toHaveLength(2)
    expect(posts()[1]!.body).toEqual(posts()[0]!.body)
  })

  it('creates on the day that the screen was opened with', async () => {
    await open({ initialDate: '2026-12-30' })
    await type(flow.what.label, 'pay the rent')
    await primary()
    await tap(flow.continue)
    await tap(flow.time.none)
    await primary()
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'pay the rent', dueDate: '2026-12-30' })
  })

  it('states that it cannot save with no network, keeps the answers and sends nothing', async () => {
    await open()
    await type(flow.what.label, 'tidy the garage')
    await primary()
    await tap(flow.when.noDate)
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    await act(async () => { window.dispatchEvent(new Event('offline')) })
    expect(screen.getByText(en.offline.create.title)).toBeInTheDocument()
    await primary()
    expect(posts()).toHaveLength(0)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(controls().some((node) => labelOf(node).includes('tidy the garage'))).toBe(true)
  })

  it('opens in Brazilian Portuguese with the same question', async () => {
    await open({}, 'pt-BR')
    expect(screen.getByLabelText(ptBR.habits.flow.what.label)).toBeInTheDocument()
    expect(control(ptBR.habits.flow.close)).toBeDefined()
  })
})

const today = () => new Date().toISOString().slice(0, 10)
const read = (extra: object) => ({ ...UNREAD, read: true, ...extra })
const DAILY_READ = read({ emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '07:00' })
const LATER_READ = read({ emoji: '🌿', frequencyUnit: 'Week', frequencyQuantity: 1, days: ['Monday'], dueTime: '18:00' })
const reads = () => requests.filter((request) => request.path === API.habits.readPhrase)
const sent = () => posts()[0]!.body as Record<string, unknown>
const atSummary = () => heading() === flow.confirm.question
const proposedGroup = () => screen.queryByRole('group', { name: en.habits.detail.proposed })
const word = (part: Parameters<typeof partWord>[0]) => text(partWord(part) ?? document.body)
async function phrase(value: string, locale: 'en' | 'pt-BR' = 'en') {
  await type((locale === 'en' ? flow : ptBR.habits.flow).what.label, value)
  await primary()
  await settle()
  await settle()
}
async function toSummary(locale: 'en' | 'pt-BR' = 'en') {
  const words = (locale === 'en' ? en : ptBR).habits.flow
  const createsHere = () => heading() === words.confirm.question || heading() === words.more
  for (let guard = 0; guard < 7 && !createsHere(); guard += 1) {
    if (control(words.reminder.no)) await tap(words.reminder.no)
    else await advance()
  }
  expect(createsHere()).toBe(true)
}
async function chooseType(kind: 'task' | 'habit') {
  await tap(flow.more)
  await tap(flow.summary.type)
  await tap(new RegExp(`^${kind === 'task' ? en.habits.form.typeTask : en.habits.form.typeHabit}`))
}

describe('the title and the schedule that the create flow saves', () => {
  it.each([['en', 'call John every day at 8am', 'call John'], ['pt-BR', 'ligar para o João todo dia às 8', 'ligar para o João']] as const)(
    'gives a repeat phrase its start day and saves the title with no schedule words in %s', async (locale, sentence, title) => {
      await open({}, locale)
      await phrase(sentence, locale)
      await toSummary(locale)
      await primary()
      expect(posts()).toHaveLength(1)
      expect(sent()).toMatchObject({ title, startDate: today(), dueTime: '08:00', frequencyUnit: 'Day', frequencyQuantity: 1 })
      expect(alerts()).toEqual([])
    })

  it('saves the title with no schedule words when the flow opens with a day', async () => {
    await open({ initialDate: '2026-12-30' })
    await phrase('call John every day at 8am')
    await toSummary()
    await primary()
    expect(sent()).toMatchObject({ title: 'call John', startDate: '2026-12-30', dueTime: '08:00', frequencyUnit: 'Day' })
  })

  it('keeps the words of a time the person changed in the saved title', async () => {
    await open()
    await phrase('call John every day at 8am')
    await toSummary()
    await tapPart('time')
    await tap(/^(20:00|8:00 PM)$/)
    await primary()
    expect(sent()).toMatchObject({ title: 'call John at 8am', dueTime: '20:00', frequencyUnit: 'Day' })
  })

  it('gives the repeat of the date question its start day, and keeps the time of the phrase', async () => {
    await open()
    await phrase('call John at 8am')
    await type(flow.when.freeLabel, 'every day')
    await advance()
    await toSummary()
    await primary()
    expect(sent()).toMatchObject({ title: 'call John', startDate: today(), dueTime: '08:00', frequencyUnit: 'Day', frequencyQuantity: 1 })
  })

  it.each([['a day', flow.when.today, { dueDate: today() }], ['no date', flow.when.noDate, {}]] as const)(
    'keeps the repeat words of the phrase in the title after the type step makes the item a task with %s', async (_name, answer, dated) => {
      await open()
      await phrase('call John every day at 8am')
      await toSummary()
      await chooseType('task')
      if (!control(answer)) await tapPart('when')
      await tap(answer)
      await toSummary()
      await primary()
      expect(posts()).toHaveLength(1)
      expect(sent().title).toBe(_name === 'a day' ? 'call John every day' : 'call John every day at 8am')
      expect(sent()).toMatchObject(dated)
      expect(sent()).not.toHaveProperty('frequencyUnit')
    })

  it('reads a repeat typed in the phrase after the person makes a task a habit on the type step', async () => {
    await open()
    await phrase('call John')
    await tap(flow.when.tomorrow)
    await tap(/^(08:00|8:00 AM)$/)
    await toSummary()
    await chooseType('habit')
    await tapPart('what')
    await type(flow.what.label, 'call John every monday')
    await primary()
    await toSummary()
    await primary()
    expect(sent()).toMatchObject({ title: 'call John', frequencyUnit: 'Day', days: ['Monday'], dueTime: '08:00' })
  })

  it('states a refused save on the summary and sends nothing, when an undated task becomes a habit with no start day', async () => {
    await open()
    await phrase('call John')
    await tap(flow.when.noDate)
    await chooseType('habit')
    if (!atSummary()) await toSummary()
    await primary()
    expect(posts()).toHaveLength(0)
    expect(alerts().join(' ')).toContain(en.habits.form.dateStale)
  })

  it('drops the schedule words from the saved title of a sub-habit under a dated parent, and keeps them under a General parent', async () => {
    const parent = createMockHabit({ id: 'parent-1', title: 'Training', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3, dueTime: null })
    const view = await open({ parentHabit: parent })
    await phrase('stretch every day at 7am')
    await toSummary()
    await primary()
    expect(posts(API.habits.subHabits('parent-1'))[0]!.body).toMatchObject({ title: 'stretch', frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '07:00' })
    view.unmount()
    requests.length = 0
    const general = createMockHabit({ id: 'parent-2', title: 'Home', isGeneral: true, frequencyUnit: null, frequencyQuantity: null, dueTime: null })
    await open({ parentHabit: general })
    await phrase('stretch every day at 7am')
    await toSummary()
    await primary()
    const body = posts(API.habits.subHabits('parent-2'))[0]!.body as Record<string, unknown>
    expect(body.title).toBe('stretch every day at 7am')
    expect(body).not.toHaveProperty('frequencyUnit')
    expect(body).not.toHaveProperty('dueTime')
    expect(body).not.toHaveProperty('dueDate')
  })

  it('keeps a child of a General parent undated when the free read proposes a repeat and a time', async () => {
    behaviour.reads = [read({ emoji: '🪴', frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '07:00' })]
    const general = createMockHabit({ id: 'parent-2', title: 'Home', isGeneral: true, frequencyUnit: null, frequencyQuantity: null, dueTime: null })
    await open({ parentHabit: general })
    await phrase('water the plants')
    await toSummary()
    expect(partWord('when')).toHaveAttribute('aria-disabled', 'true')
    expect(partWord('time')).toBeNull()
    await primary()
    const body = posts(API.habits.subHabits('parent-2'))[0]!.body as Record<string, unknown>
    expect(body).toMatchObject({ title: 'water the plants', emoji: '🪴' })
    for (const field of ['frequencyUnit', 'dueTime', 'dueDate']) expect(body).not.toHaveProperty(field)
  })
})

describe('what the create flow keeps when the free read of the phrase proposes other values', () => {
  it('marks the guessed repeat and time as proposals on their steps, and stops marking each one when the person keeps it', async () => {
    behaviour.reads = [DAILY_READ]
    await open()
    await phrase('water the plants')
    expect(heading()).toBe(flow.when.question)
    expect(checked(flow.when.everyDay)).toBe(true)
    await advance()
    expect(heading()).toBe(flow.time.question)
    expect(screen.getByRole('slider', { name: en.habits.sentence.hourLabel })).toHaveAttribute('aria-valuetext', '07:00')
    await toSummary()
    expect(word('time')).toMatch(/07:00|7:00 AM/)
    expect(word('when')).toContain('every day')
    await primary()
    expect(sent()).toMatchObject({ title: 'water the plants', frequencyUnit: 'Day', dueTime: '07:00', emoji: '🪴' })
  })

  it('stops marking the repeat and the cleared time as proposals when the person answers the When with a date', async () => {
    behaviour.reads = [DAILY_READ]
    await open()
    await phrase('water the plants')
    expect(checked(flow.when.everyDay)).toBe(true)
    await tap(flow.when.tomorrow)
    expect(heading()).toBe(flow.time.question)
    await tap(flow.time.none)
    expect(atSummary()).toBe(true)
    await primary()
    const body = sent()
    expect(body).toMatchObject({ title: 'water the plants' })
    for (const field of ['frequencyUnit', 'dueTime']) expect(body).not.toHaveProperty(field)
    expect(body.dueDate).toBeTruthy()
  })

  it('stops marking the time and the repeat as proposals when the person types them in the phrase after the read', async () => {
    behaviour.reads = [DAILY_READ]
    await open()
    await phrase('water the plants')
    expect(checked(flow.when.everyDay)).toBe(true)
    await tap(flow.back)
    await phrase('water the plants every monday at 9am')
    expect(reads()).toHaveLength(1)
    await toSummary()
    expect(word('when')).toContain('every Monday')
    expect(word('time')).toMatch(/09:00|9:00 AM/)
    await primary()
    expect(sent()).toMatchObject({ title: 'water the plants', frequencyUnit: 'Day', days: ['Monday'], dueTime: '09:00' })
  })

  it.each([['an emoji', { emoji: '🪴', dueTime: null }, false], ['a time', { emoji: null, dueTime: '07:00' }, true]] as const)(
    'never marks a repeat the person typed as a proposal when the free read gives the same repeat and %s', async (_label, extra, timeProposed) => {
      behaviour.reads = [read({ frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'], ...extra })]
      await open()
      await phrase('water the plants every monday')
      expect(reads()).toHaveLength(1)
      expect(heading()).toBe(flow.time.question)
      expect(screen.getByRole('slider', { name: en.habits.sentence.hourLabel }).getAttribute('aria-valuetext') === '07:00').toBe(timeProposed)
      await toSummary()
      expect(word('when')).toContain('every Monday')
    })

  it('keeps the day the person answered when a later free read of the phrase proposes a repeat', async () => {
    behaviour.reads = [UNREAD, read({ frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '07:00' })]
    await open()
    await phrase('call mom')
    await tap(flow.when.tomorrow)
    await tap(flow.time.none)
    await tapPart('what')
    await type(flow.what.label, 'call mom and ask about the trip')
    await primary()
    await settle()
    expect(reads()).toHaveLength(2)
    expect(atSummary()).toBe(true)
    expect(word('when')).not.toContain('every day')
    await primary()
    expect(sent()).toMatchObject({ title: 'call mom and ask about the trip' })
    expect(sent().dueDate).toBeTruthy()
    for (const field of ['frequencyUnit', 'dueTime']) expect(sent()).not.toHaveProperty(field)
  })

  it('keeps the repeat the person answered when a later free read of the phrase proposes another repeat', async () => {
    behaviour.reads = [UNREAD, read({ frequencyUnit: 'Week', frequencyQuantity: 1, days: ['Monday'] })]
    await open()
    await phrase('call mom')
    await tap(flow.when.everyDay)
    await tap(flow.time.none)
    await tapPart('what')
    await type(flow.what.label, 'call mom and ask about the trip')
    await primary()
    await settle()
    expect(reads()).toHaveLength(2)
    expect(word('when')).toContain('every day')
    await primary()
    expect(sent()).toMatchObject({ title: 'call mom and ask about the trip', frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(sent().days ?? []).toEqual([])
  })

  const SET_ON_A_STEP: [string, object, () => Promise<void>, { when: string; time: string | null; sent: object; absent: string[] }][] = [
    ['"No date" on the When step', UNREAD, async () => { await tap(flow.when.noDate) },
      { when: en.habits.sentence.noDate, time: null, sent: { emoji: '🌿' }, absent: ['dueTime', 'frequencyUnit', 'dueDate'] }],
    ['"Tomorrow" on the When step', UNREAD, async () => { await tap(flow.when.tomorrow); await tap(flow.time.none) },
      { when: '', time: null, sent: { emoji: '🌿' }, absent: ['dueTime', 'frequencyUnit'] }],
    ['a repeat in the words of the When step', UNREAD, async () => { await type(flow.when.freeLabel, 'every friday'); await advance(); await tap(flow.time.none) },
      { when: 'Friday', time: null, sent: { frequencyUnit: 'Day', days: ['Friday'], emoji: '🌿' }, absent: ['dueTime'] }],
    ['a time on the time step', DAILY_READ, async () => { await toSummary(); await tapPart('time'); await tap(/^(20:00|8:00 PM)$/) },
      { when: 'every day', time: '20:00|8:00 PM', sent: { frequencyUnit: 'Day', dueTime: '20:00' }, absent: [] }],
  ]
  it.each(SET_ON_A_STEP)('keeps %s when a later free read of a new phrase proposes other values, and the summary shows what the save sends', async (_step, firstRead, setOnStep, after) => {
    behaviour.reads = [firstRead, LATER_READ]
    await open()
    await phrase('water the plants')
    await setOnStep()
    if (!atSummary()) await toSummary()
    await tapPart('what')
    await type(flow.what.label, 'water the plants in the garden')
    await primary()
    await settle()
    expect(reads()).toHaveLength(2)
    expect(atSummary()).toBe(true)
    expect(word('when')).toContain(after.when)
    if (after.time) expect(word('time')).toMatch(new RegExp(after.time))
    else expect(word('time')).not.toContain('18:00')
    await primary()
    expect(posts()).toHaveLength(1)
    expect(sent()).toMatchObject({ title: 'water the plants in the garden', ...after.sent })
    for (const field of after.absent) expect(sent()).not.toHaveProperty(field)
  })

  const ONE_TIME_READ = read({ emoji: '🌿', dueTime: '07:00' })
  const EVERY_DAY_READ = read({ emoji: '🌿', dueTime: '07:00', frequencyUnit: 'Day', frequencyQuantity: 1 })
  const TYPED: [string, string, object, { when: string; time: string; sent: object; absent: string[] }][] = [
    ['a time', 'water the plants at 9am', EVERY_DAY_READ, { when: 'every day', time: '09:00|9:00 AM', sent: { title: 'water the plants', frequencyUnit: 'Day', dueTime: '09:00', emoji: '🌿' }, absent: ['days'] }],
    ['a repeat', 'water the plants 3 times a week', EVERY_DAY_READ, { when: 'times a week', time: '07:00|7:00 AM', sent: { title: 'water the plants', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3, dueTime: '07:00' }, absent: ['days'] }],
    ['a day', 'water the plants every monday', EVERY_DAY_READ, { when: 'every Monday', time: '07:00|7:00 AM', sent: { title: 'water the plants', frequencyUnit: 'Day', days: ['Monday'], dueTime: '07:00' }, absent: [] }],
    ['an emoji', '💧 water the plants', EVERY_DAY_READ, { when: 'every day', time: '07:00|7:00 AM', sent: { title: '💧 water the plants', frequencyUnit: 'Day', dueTime: '07:00' }, absent: ['emoji'] }],
    ['the type', 'water the plants every monday', ONE_TIME_READ, { when: 'every Monday', time: '07:00|7:00 AM', sent: { title: 'water the plants', frequencyUnit: 'Day', days: ['Monday'], dueTime: '07:00' }, absent: [] }],
    ['a date', 'call mom tomorrow', EVERY_DAY_READ, { when: '', time: '07:00|7:00 AM', sent: { title: 'call mom', dueTime: '07:00' }, absent: ['frequencyUnit', 'startDate'] }],
    ['a bare interval', 'water the plants every 2 weeks', EVERY_DAY_READ, { when: 'weeks', time: '07:00|7:00 AM', sent: { title: 'water the plants', frequencyUnit: 'Week', frequencyQuantity: 2, dueTime: '07:00' }, absent: ['days'] }],
  ]
  it.each(TYPED)('keeps %s the person typed in the phrase when the free read of that phrase proposes another value, and the title shows what the save sends', async (_field, typed, firstRead, after) => {
    behaviour.reads = [firstRead]
    await open()
    await phrase(typed)
    await toSummary()
    expect(word('when')).toContain(after.when)
    expect(word('time')).toMatch(new RegExp(after.time))
    await primary()
    expect(sent()).toMatchObject(after.sent)
    for (const field of after.absent) expect(sent()).not.toHaveProperty(field)
  })
})

describe('the result dialog of the create flow', () => {
  const saved = { ...createMockHabit({ id: SAVED_ID, title: 'Call John', isGeneral: false, dueDate: '2026-11-14', dueTime: '08:30', frequencyUnit: null, frequencyQuantity: null, isFlexible: false }), createdAtUtc: '2026-12-23T00:00:00Z', reminderEnabled: false, reminderTimes: [], scheduledReminders: [], children: [] }
  async function saveTask(props: Partial<React.ComponentProps<typeof CreateHabitModal>> = {}, locale: 'en' | 'pt-BR' = 'en') {
    const messages = locale === 'en' ? en : ptBR
    await open(props, locale)
    await phrase('call John', locale)
    await tap(messages.habits.flow.when.noDate)
    await primary()
    await screen.findByRole('dialog', { name: messages.result.title })
    return messages
  }

  it('creates once on a double press and names the saved record in a dialog with the focus on its action', async () => {
    behaviour.saved = saved
    await open()
    await phrase('call John')
    await tap(flow.when.tomorrow)
    await tap(/^(08:00|8:00 AM)$/)
    await tap(en.habits.sentence.atTime)
    await primary()
    const action = document.querySelector<HTMLElement>('[data-scene="ways"] button[data-variant="primary"]')!
    await act(async () => { action.click(); action.click() })
    await settle()
    expect(posts()).toHaveLength(1)
    expect(sent()).toMatchObject({ title: 'call John', dueTime: '08:00', reminderEnabled: true })
    expect(sent().relativeReminders).toHaveLength(1)
    const dialog = await screen.findByRole('dialog', { name: en.result.title })
    await waitFor(() => expect(dialog).toHaveAccessibleDescription(expect.stringContaining('8:30')))
    expect(screen.getByRole('button', { name: en.result.seeToday })).toHaveFocus()
  })

  it('names the time of the saved record in the 12 hour clock of the person', async () => {
    behaviour.saved = saved
    behaviour.clock24 = false
    await saveTask()
    const dialog = await screen.findByRole('dialog', { name: en.result.title })
    await waitFor(() => expect(dialog).toHaveAccessibleDescription(expect.stringContaining('8:30 AM')))
  })

  it('opens Today from the dialog in one navigation, with no discard question', async () => {
    behaviour.saved = { ...saved, dueDate: today() }
    await saveTask()
    await tap(en.result.seeToday)
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'))
    expect(router.replace).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(en.common.discardChangesTitle)).not.toBeInTheDocument()
  })

  it('restarts the flow on Create another and does not navigate', async () => {
    behaviour.saved = saved
    await saveTask()
    await tap(en.result.createAnother)
    await settle()
    expect(screen.getByLabelText(flow.what.label)).toBeInTheDocument()
    expect(router.replace).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('leaves through Escape with no discard sheet', async () => {
    behaviour.saved = saved
    await saveTask()
    await act(async () => { fireEvent.keyDown(screen.getByRole('dialog', { name: en.result.title }), { key: 'Escape' }) })
    expect(screen.queryByText(en.common.discardChangesTitle)).not.toBeInTheDocument()
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })
})

describe('the create flow at its boundaries', () => {
  async function toCreate(props: Partial<React.ComponentProps<typeof CreateHabitModal>> = {}) {
    await open(props)
    await phrase('tidy the garage')
    await tap(flow.when.noDate)
  }

  it('draws the close control before the deferred flow, then takes the name', async () => {
    render(modal({ deferFields: true }))
    expect(control(flow.close)).toBeDefined()
    expect(screen.queryByLabelText(flow.what.label)).toBeNull()
    const field = await screen.findByLabelText(flow.what.label)
    await type(flow.what.label, 'read')
    expect(field).toHaveValue('read')
  })

  it('shows a saving screen with no action to press from the start of the request until it ends', async () => {
    let release!: () => void
    behaviour.hold = new Promise<void>((resolve) => { release = resolve })
    await toCreate()
    await primary()
    await waitFor(() => expect(heading()).not.toBe(flow.confirm.question))
    expect(document.querySelector('[data-scene="ways"] button[data-variant="primary"]')).toBeNull()
    expect(posts()).toHaveLength(1)
    release()
    await screen.findByRole('dialog', { name: en.result.title })
    expect(posts()).toHaveLength(1)
  })

  it('keeps the flow with no question when the person leaves while the habit saves', async () => {
    let release!: () => void
    behaviour.hold = new Promise<void>((resolve) => { release = resolve })
    await toCreate()
    await primary()
    await act(async () => { fireEvent.keyDown(document.body, { key: 'Escape' }) })
    expect(screen.queryByText(en.common.discardChangesTitle)).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
    release()
    await screen.findByRole('dialog', { name: en.result.title })
  })

  it('offers no second Create between the save and the result', async () => {
    let release!: () => void
    behaviour.holdRead = new Promise<void>((resolve) => { release = resolve })
    await toCreate()
    await primary()
    await settle()
    expect(posts()).toHaveLength(1)
    expect(controls().map(labelOf)).not.toContain(en.habits.createTask)
    release()
    await screen.findByRole('dialog', { name: en.result.title })
  })

  it('starts empty on Create another after a suggestion, and names each habit it made', async () => {
    const onHabitMade = vi.fn()
    await open({ initialTitle: 'Read', onHabitMade })
    for (let step = 0; step < 8 && heading() !== flow.confirm.question; step += 1) {
      if (control(flow.when.noDate)) await tap(flow.when.noDate)
      else await advance()
    }
    await primary()
    await screen.findByRole('dialog', { name: en.result.title })
    expect(onHabitMade.mock.calls).toEqual([[SAVED_ID]])
    await tap(en.result.createAnother)
    await settle()
    expect(screen.getByLabelText(flow.what.label)).toHaveValue('')
  })

  it('starts the weekdays on the first day of the week of the account', async () => {
    await open()
    await phrase('stretch')
    await tap(en.onboarding.flow.guided.mode.fixed)
    const names = controls().map(labelOf)
    expect(names.indexOf('Sunday')).toBeGreaterThanOrEqual(0)
    expect(names.indexOf('Sunday')).toBeLessThan(names.indexOf('Monday'))
  })

  it('ends the wait when the request fails, and leaves the action ready', async () => {
    behaviour.createStatus = 500
    await toCreate()
    await primary()
    await settle()
    const create = document.querySelector<HTMLElement>('[data-scene="ways"] button[data-variant="primary"]')!
    expect(create).not.toHaveAttribute('aria-busy', 'true')
    expect(create).toBeEnabled()
  })

  it('keeps the draft and the action ready with an inline notice at the habit limit, and sends the same habit again', async () => {
    behaviour.createStatus = 400
    behaviour.createCode = 'HABIT_LIMIT_REACHED'
    await toCreate()
    await primary()
    await settle()
    expect(document.querySelector('[data-capacity-notice]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: en.common.upgrade })).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(controls().some((node) => labelOf(node).includes('tidy the garage'))).toBe(true)
    behaviour.createStatus = 200
    await primary()
    expect(posts()).toHaveLength(2)
  })

  it('opens Upgrade from the Pro notice only after the person confirms the discard', async () => {
    behaviour.createStatus = 403
    behaviour.createCode = 'PAY_GATE'
    await toCreate()
    await primary()
    await settle()
    expect(screen.getByText(en.habits.form.proRequired)).toBeInTheDocument()
    await tap(en.common.upgrade)
    expect(router.push).not.toHaveBeenCalled()
    await tap(en.common.discardChangesAction)
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/upgrade'))
    expect(router.push).toHaveBeenCalledTimes(1)
  })

  // WHY: a server error may come after the API saved, so the summary says that the result is unknown, as the edit does, https://github.com/orbit-habits/orbit-tickets/issues/3167
  it.each([[429, 'RATE_LIMITED', en.toast.errors.tooManyRequests], [500, 'INTERNAL_SERVER_ERROR', en.habits.form.saveUncertain]])(
    'states the classified error for %i %s on the summary', async (status, code, message) => {
      behaviour.createStatus = status
      behaviour.createCode = code
      await toCreate()
      await primary()
      await settle()
      expect(alerts().join(' ')).toContain(message)
      expect(alerts().join(' ')).not.toContain(en.errors.createHabit)
    })

  it('never submits the form that surrounds the flow, on Enter in the name field or on the action', async () => {
    const outer = vi.fn()
    render(<form onSubmit={(event) => { event.preventDefault(); outer() }}>{modal({ presentation: 'sheet' })}</form>)
    await settle()
    await type(flow.what.label, 'tidy the garage')
    await act(async () => { fireEvent.keyDown(screen.getByLabelText(flow.what.label), { key: 'Enter' }) })
    await tap(flow.when.noDate)
    await primary()
    await settle()
    expect(posts()).toHaveLength(1)
    expect(outer).not.toHaveBeenCalled()
  })
})

describe('the create screen and the browser Back', () => {
  it('asks before it drops the words, keeps them on Keep editing, and leaves on discard', async () => {
    history.pushState(null, '', '/')
    history.pushState(null, '', '/habits/new?from=%2F')
    await open({ presentation: 'screen' })
    await type(flow.what.label, 'tidy the garage')
    act(() => history.back())
    await waitFor(() => expect(control(en.common.keepEditing)).toBeDefined())
    await tap(en.common.keepEditing)
    await settle()
    expect((screen.getByLabelText(flow.what.label) as HTMLTextAreaElement).value).toBe('tidy the garage')
    expect(onOpenChange).not.toHaveBeenCalled()
    act(() => history.back())
    await waitFor(() => expect(control(en.common.discardChangesAction)).toBeDefined())
    await tap(en.common.discardChangesAction)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(posts()).toHaveLength(0)
  })

  it('leaves a clean screen on browser Back with no question', async () => {
    history.pushState(null, '', '/')
    history.pushState(null, '', '/habits/new?from=%2F')
    await open({ presentation: 'screen' })
    act(() => history.back())
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(screen.queryByText(en.common.discardChangesTitle)).not.toBeInTheDocument()
  })
})
