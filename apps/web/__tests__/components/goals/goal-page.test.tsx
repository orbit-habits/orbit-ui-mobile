import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { holdAccount } from '@/__tests__/support/account-change'
import { TodayProvider } from '@/app/(app)/today-provider'
import { useAppToastStore } from '@/stores/app-toast-store'
import { usePageComposerSlot } from '@/stores/page-composer-slot'
import { useUIStore } from '@/stores/ui-store'

const server = vi.hoisted(() => ({ progress: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/progress/goals/goal-1', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/actions/goals', async (original) => ({ ...await original<typeof import('@/lib/actions/goals')>(), updateGoalProgress: server.progress }))

import { GoalPage } from '@/components/goals/goal-page'

const metrics = { progressPercentage: 25, velocityPerDay: 0.2, projectedCompletionDate: null, daysToDeadline: null, trackingStatus: 'on_track', habitAdherence: [{ habitId: 'habit-1', habitTitle: 'Read', weeklyCompletionRate: 71.4, monthlyCompletionRate: 60, currentStreak: 3 }] }
const api = { goal: createMockGoal(), status: 200, listed: true }

beforeEach(() => {
  holdAccount('user-1')
  useAppToastStore.setState({ currentToast: null, queue: [] })
  server.progress.mockReset()
  api.goal = createMockGoal({ id: 'goal-1', title: 'Read 12 books', currentValue: 3, targetValue: 12, progressPercentage: 25, linkedHabits: [{ id: 'habit-1', title: 'Read' }] })
  api.status = 200
  api.listed = true
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes(API.goals.detail('goal-1'))) return Promise.resolve(api.status === 200 ? Response.json({ goal: { ...api.goal, progressHistory: [] }, metrics }) : Response.json({ error: 'Server' }, { status: api.status }))
    if (url.includes(API.goals.list)) return Promise.resolve(Response.json({ items: api.listed ? [api.goal] : [], page: 1, pageSize: 200, totalCount: api.listed ? 1 : 0, totalPages: 1 }))
    return Promise.resolve(Response.json({ error: 'Not stubbed' }, { status: 404 }))
  })
})
afterEach(() => { vi.unstubAllGlobals() })

async function open(locale: 'en' | 'pt-BR' = 'en') {
  const messages = locale === 'en' ? en : ptBR
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages}><TodayProvider><GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" /></TodayProvider></NextIntlClientProvider></QueryClientProvider>)
  await screen.findByRole('button', { name: messages.goals.updateProgress })
}

describe('the goal page', () => {
  it('changes the value by one tap, sends one request at a time and ends on the last value', async () => {
    let answer: () => void = () => undefined
    server.progress.mockImplementation((_id: string, data: { currentValue: number }) => new Promise<void>((resolve) => { answer = () => { api.goal = { ...api.goal, currentValue: data.currentValue }; resolve() } }))
    await open()
    fireEvent.click(screen.getByRole('button', { name: en.goals.detail.increase }))
    await waitFor(() => expect(server.progress).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: en.goals.detail.increase }))
    fireEvent.click(screen.getByRole('button', { name: en.goals.detail.increase }))
    fireEvent.click(screen.getByRole('button', { name: en.goals.detail.decrease }))
    expect(screen.getByText('5')).toBeInTheDocument()
    expect(server.progress).toHaveBeenCalledTimes(1)
    await act(async () => { answer(); await Promise.resolve() })
    await waitFor(() => expect(server.progress).toHaveBeenCalledTimes(2))
    expect(server.progress.mock.calls.map((call) => (call[1] as { currentValue: number }).currentValue)).toEqual([4, 5])
    await act(async () => { answer(); await Promise.resolve() })
  })

  it('returns to the saved value and says so when a tap does not save', async () => {
    server.progress.mockRejectedValue(new Error('offline'))
    await open()
    fireEvent.click(screen.getByRole('button', { name: en.goals.detail.decrease }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.goals.errors.progress)
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('says the week of each linked habit in words', async () => {
    await open()
    expect(await screen.findByText('Weekly rate: 71%')).toBeInTheDocument()
  })

  it('writes the numbers of the goal with the comma of Portuguese on the page and in the sentence of its progress', async () => {
    api.goal = createMockGoal({ id: 'goal-1', title: 'Correr', currentValue: 3.5, targetValue: 10.5, unit: 'km', progressPercentage: 33 })
    await open('pt-BR')
    expect(screen.getByRole('img', { name: /3,5 de 10,5 km/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: ptBR.goals.updateProgress }))
    expect(await screen.findByText('de 10,5')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: ptBR.goals.form.progressQuestion })).toHaveTextContent('3,5')
  })

  it('says that the last step did not save, after the target page closes', async () => {
    api.goal = { ...api.goal, currentValue: 11, progressPercentage: 92 }
    server.progress.mockRejectedValue(new Error('offline'))
    await open()
    fireEvent.click(screen.getByRole('button', { name: en.goals.detail.increase }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.goals.errors.progress)
    expect(screen.getByText('11')).toBeInTheDocument()
  })

  it('takes an amount with a comma, and steps from it', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: en.goals.updateProgress }))
    const field = await screen.findByRole('textbox', { name: en.goals.form.progressQuestion })
    fireEvent.change(field, { target: { value: '2,5' } })
    fireEvent.click(screen.getByRole('button', { name: en.goals.form.targetMore }))
    expect(field).toHaveValue('3.5')
  })

  it('says the year of a deadline in another year', async () => {
    api.goal = { ...api.goal, deadline: '2099-01-10' }
    await open()
    expect(await screen.findByText('January 10, 2099')).toBeInTheDocument()
  })

  it('says that the saved data shows when the details of a listed goal do not load', async () => {
    api.status = 500
    await open()
    expect(await screen.findByText(en.goals.detail.loadError)).toBeInTheDocument()
  })

  it('names the goal in the failure, and the message field is away from the skeleton to the failure, so nothing moves', async () => {
    api.status = 500
    api.listed = false
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><NextIntlClientProvider locale="pt-BR" messages={ptBR}><TodayProvider><GoalPage goalId="goal-1" onBack={vi.fn()} backLabel="Back to Goals" /></TodayProvider></NextIntlClientProvider></QueryClientProvider>)
    expect(usePageComposerSlot.getState().slot).toBe('none')
    expect(await screen.findByRole('alert')).toHaveTextContent(ptBR.progressScreen.goalError)
    expect(usePageComposerSlot.getState().slot).toBe('none')
  })

  it('asks before it drops a changed value, and says that a value over the target is capped', async () => {
    await open()
    fireEvent.click(screen.getByRole('button', { name: en.goals.updateProgress }))
    fireEvent.change(await screen.findByRole('textbox', { name: en.goals.form.progressQuestion }), { target: { value: '40' } })
    expect(screen.getByText(en.goals.form.progressExceedsTarget)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: en.habits.flow.close })[0]!)
    expect(await screen.findByText(en.common.discardChangesTitle)).toBeInTheDocument()
  })

  it('closes the conversation when a linked habit opens from the goal over it', async () => {
    await open()
    useUIStore.getState().setAiConversationOpen(true)
    const link = await screen.findByRole('link', { name: /Read/ })
    link.addEventListener('click', (event) => event.preventDefault())
    fireEvent.click(link)
    expect(useUIStore.getState().aiConversationOpen).toBe(false)
  })
})
