import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { TodayProvider } from '@/app/(app)/today-provider'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { GoalMade } from '@/components/goals/guided/goal-made'
import { GoalPage } from '@/components/goals/goal-page'
import { Desk } from '@/components/kit/desk'

vi.mock('next/navigation', () => ({ usePathname: () => '/progress/goals/goal-1', useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }) }))

const api = vi.hoisted(() => ({ goal: null as unknown, history: [] as unknown[] }))
let queryClient: QueryClient

function wrap(node: React.ReactNode, locale: 'en' | 'pt-BR' = 'en') {
  return <QueryClientProvider client={queryClient}><NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}><TodayProvider>{node}</TodayProvider></NextIntlClientProvider></QueryClientProvider>
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  api.history = []
  api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 12, progressPercentage: 100 })
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost')
    if (url.pathname === API.goals.detail('goal-1')) return Promise.resolve(Response.json({ goal: { ...(api.goal as object), progressHistory: api.history }, metrics: { progressPercentage: 100, velocityPerDay: 0, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'on_track', habitAdherence: [] } }))
    if (url.pathname === API.goals.list) return Promise.resolve(Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 1 }))
    if (url.pathname === API.habits.list) return Promise.resolve(Response.json({ items: [], page: 1, pageSize: 200, totalCount: 0, totalPages: 1 }))
    return Promise.resolve(Response.json({}, { status: 404 }))
  })
})
afterEach(() => { cleanup(); queryClient.clear(); vi.unstubAllGlobals() })

const press = (name: string | RegExp) => act(() => { fireEvent.click(screen.getByRole('button', { name })) })
const word = (part: string, value: string) => en.goalSentence.change.replace('{part}', part).replace('{value}', value)

async function openCreate() {
  render(wrap(<CreateGoalSheet open onClose={vi.fn()} onOpenGoal={vi.fn()} />))
  await screen.findByRole('textbox')
}
async function toAmount() {
  await openCreate()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Read 12 books' } })
  press(en.habits.flow.continue)
  await screen.findByRole('button', { name: new RegExp(`^Change ${en.goals.flow.summary.amount}`) })
}

describe('the goal flow on the web', () => {
  it('asks for the goal first and names the missing title when Continue has no answer', async () => {
    await openCreate()
    press(en.habits.flow.continue)
    expect(await screen.findByText(en.goals.form.titleRequired)).toBeTruthy()
  })

  it('gives a title that is opened from the sentence its Continue, which refuses an empty title', async () => {
    await toAmount()
    press(word(en.goals.flow.summary.what, 'Read 12 books'))
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '' } })
    press(en.habits.flow.continue)
    expect(await screen.findByText(en.goals.form.titleRequired)).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Read 20 books' } })
    press(en.habits.flow.continue)
    expect(await screen.findByRole('textbox', { name: en.goals.form.unitQuestion })).toBeTruthy()
  })

  it('reads the target as 0 while no amount is typed, and as the number and the unit when they are', async () => {
    await toAmount()
    expect(screen.getByRole('button', { name: word(en.goals.flow.summary.amount, '0') })).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: en.goals.form.unitQuestion }), { target: { value: 'books' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.goals.form.targetMore })) })
    expect(screen.getByRole('button', { name: word(en.goals.flow.summary.amount, '1 books') })).toBeTruthy()
  })

  it('holds a unit field on the amount step, and names the missing amount on Continue', async () => {
    await toAmount()
    expect(screen.getByRole('textbox', { name: en.goals.form.unitQuestion })).toBeTruthy()
    press(en.habits.flow.continue)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: word(en.goals.flow.summary.amount, '0') })).toBeTruthy()
  })

  it('keeps the deadline question open while the arrow keys move between its answers', async () => {
    await toAmount()
    fireEvent.change(screen.getByRole('textbox', { name: en.goals.form.unitQuestion }), { target: { value: 'books' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.goals.form.targetMore })) })
    press(en.habits.flow.continue)
    const group = await screen.findByRole('radiogroup', { name: en.goals.form.deadlineQuestion })
    const enabled = within(group).getAllByRole('radio').filter((option) => !(option as HTMLButtonElement).disabled)
    await act(async () => { fireEvent.keyDown(enabled[0]!, { key: 'ArrowRight' }) })
    expect(group).toBeInTheDocument()
    expect(enabled[1 % enabled.length]).toHaveFocus()
  })

  it('reaches the summary with one word for each part, and Create goal as its only way on', async () => {
    await toAmount()
    fireEvent.change(screen.getByRole('textbox', { name: en.goals.form.unitQuestion }), { target: { value: 'books' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: en.goals.form.targetMore })) })
    press(en.habits.flow.continue)
    await act(async () => { fireEvent.click(await screen.findByRole('radio', { name: en.goals.flow.deadline.none })) })
    await act(async () => { fireEvent.click(await screen.findByRole('radio', { name: en.goals.form.typeStandard })) })
    press(en.habits.flow.continue)
    expect(await screen.findByRole('button', { name: en.goals.create })).toBeTruthy()
    for (const part of [en.goals.flow.summary.what, en.goals.flow.summary.amount, en.goals.flow.summary.deadline, en.goals.flow.summary.track]) {
      expect(screen.getAllByRole('button', { name: new RegExp(`^Change ${part}:`) }).length).toBeGreaterThan(0)
    }
    const create = screen.getByRole('button', { name: en.goals.create })
    expect(create.closest('.k-foot')!.querySelectorAll('button')).toHaveLength(1)
    expect(create.closest('[data-scene="desk"]')).toBeNull()
  })
})

describe('the ways of a desk with no answers', () => {
  it('stand on the page under the sentence, in the foot that carries the margin of the page, not on a desk', () => {
    const { container } = render(<Desk ways={<button type="button">Continue</button>}>{null}</Desk>)
    expect(container.querySelector('[data-scene="desk"]')).toBeNull()
    expect(container.querySelector('[data-scene="ways"]')?.className).toBe('k-foot')
  })

  it('go onto the desk when the step has answers', () => {
    const { container } = render(<Desk ways={<button type="button">Continue</button>}><p>answer</p></Desk>)
    expect(container.querySelector('[data-scene="desk"] [data-scene="ways"]')).toBeTruthy()
  })
})

describe('the screen of a made goal', () => {
  it.each([['en', en], ['pt-BR', ptBR]] as const)('names the goal and its deadline, and offers to open it or to make another in %s', (locale, messages) => {
    const another = vi.fn()
    const open = vi.fn()
    render(wrap(<GoalMade title="Read 12 books" deadline="2027-03-01" change="created" opensGoal onPrimary={open} onCreateAnother={another} />, locale))
    expect(screen.getByRole('heading').textContent.replace(/\s+/g, ' ')).toContain(messages.result.title.replace('|', ' '))
    expect(document.body.textContent).toContain('Read 12 books')
    fireEvent.click(screen.getByRole('button', { name: messages.result.goal.open }))
    fireEvent.click(screen.getByRole('button', { name: messages.result.goal.another }))
    expect(open).toHaveBeenCalledOnce()
    expect(another).toHaveBeenCalledOnce()
  })

  it('offers Continue when the goal has no page to open', () => {
    render(wrap(<GoalMade title="Read 12 books" deadline="" change="updated" opensGoal={false} onPrimary={vi.fn()} />))
    expect(screen.getByRole('button', { name: en.habits.flow.continue })).toBeTruthy()
    expect(screen.queryByRole('button', { name: en.result.goal.another })).toBeNull()
  })
})

describe('the goal that reached its target', () => {
  it('asks to finish it or to wait, and the question goes away on Not now', async () => {
    render(wrap(<GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" />))
    await waitFor(() => expect(screen.getByRole('button', { name: en.progressScreen.goals.finish })).toBeTruthy())
    expect(document.body.textContent).toContain(en.progressScreen.goals.targetReached.replace('|', ''))
    press(en.common.notNow)
    await waitFor(() => expect(screen.queryByRole('button', { name: en.progressScreen.goals.finish })).toBeNull())
    expect(within(document.body).getAllByText(/Read 12 books/).length).toBeGreaterThan(0)
  })
})

describe('the history of a goal', () => {
  it('keeps the last three changes with their notes, and opens and closes the rest', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 4, targetValue: 12, unit: 'books', progressPercentage: 33 })
    api.history = [4, 3, 2, 1].map((value) => ({ value, previousValue: value - 1, note: value === 4 ? 'Finished it on the train' : null, createdAtUtc: `2026-12-0${value}T12:00:00Z` }))
    render(wrap(<GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" />))
    await waitFor(() => expect(screen.getAllByLabelText('+1 books')).toHaveLength(3))
    expect(screen.getByLabelText(/Finished it on the train/)).toBeTruthy()
    expect(screen.getByText(en.goals.metrics.onTrack)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(en.common.seeMore) }))
    expect(screen.getAllByLabelText('+1 books')).toHaveLength(4)
    press(en.common.seeLess)
    expect(screen.getAllByLabelText('+1 books')).toHaveLength(3)
  })
})
