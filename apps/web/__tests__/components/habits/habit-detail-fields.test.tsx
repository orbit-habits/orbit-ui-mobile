import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { useAppToastStore } from '@/stores/app-toast-store'
import { HabitDetailFields } from '@/components/habits/habit-detail-fields'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))
vi.mock('@/components/goals/goal-page-overlay', () => ({ GoalPageOverlay: ({ goalId }: { goalId: string }) => <output aria-label="Goal">{goalId}</output> }))

const writes: string[] = []

beforeEach(() => {
  push.mockClear()
  writes.length = 0
  useAppToastStore.setState(useAppToastStore.getInitialState())
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') writes.push(input instanceof Request ? input.url : input.toString())
    return Response.json({ error: 'No' }, { status: 500 })
  })
})
afterEach(() => { vi.unstubAllGlobals() })

function renderFields(locale: string, habit = createMockHabit(), onEdit = vi.fn(), hasProAccess = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', hasProAccess }))
  const messages = locale === 'en' ? en : ptBR
  render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages}><HabitDetailFields habit={habit} onEdit={onEdit} /></NextIntlClientProvider></QueryClientProvider>)
  return { messages, onEdit }
}

describe.each(['en', 'pt-BR'])('habit read facts in %s', (locale) => {
  it('keeps the start and the end date read-only and opens linked goal details', () => {
    const { messages } = renderFields(locale, createMockHabit({ endDate: '2027-01-01', linkedGoals: [{ id: 'goal-1', title: 'Read books' }] }))
    expect(screen.getByText(messages.habits.form.endDate)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Read books/ }))
    expect(screen.getByLabelText('Goal')).toHaveTextContent('goal-1')
  })

  it('always shows reminders, goals and tags, with a quiet none that opens the editor', () => {
    const { messages, onEdit } = renderFields(locale, createMockHabit({ linkedGoals: [], tags: [] }))
    const detail = messages.habits.detail
    const rows = screen.getAllByText(new RegExp(`^(${detail.noneReminders}|${detail.noneGoals}|${detail.noneTags})$`))
    expect(rows).toHaveLength(3)
    for (const row of rows) fireEvent.click(row.closest('button')!)
    expect(onEdit).toHaveBeenCalledTimes(3)
  })

  it('asks for the kind of the reminder when the habit has no time, and for the minutes before when it has one', () => {
    const { messages, onEdit } = renderFields(locale, createMockHabit({ dueTime: null }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(messages.habits.detail.reminders) }))
    expect(onEdit).toHaveBeenLastCalledWith('reminderKind')
    cleanup()
    const timed = renderFields(locale, createMockHabit({ dueTime: '08:00' }))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(messages.habits.detail.reminders) }))
    expect(timed.onEdit).toHaveBeenLastCalledWith('reminder')
  })

  it('says which day each reminder rings', () => {
    const { messages } = renderFields(locale, createMockHabit({ dueTime: null, reminderEnabled: true, reminderTimes: [], scheduledReminders: [{ when: 'day_before', time: '20:00' }, { when: 'same_day', time: '08:00' }] }))
    const detail = messages.habits.detail
    expect(screen.getByText(`20:00 ${detail.reminderDayBefore} · 08:00 ${detail.reminderSameDay}`)).toBeInTheDocument()
  })

  it('says the year of a day that is not in this year', () => {
    renderFields(locale, createMockHabit({ startDate: '2019-03-04', endDate: '2091-01-01' }))
    expect(screen.getByText(/2019/)).toBeInTheDocument()
    expect(screen.getByText(/2091/)).toBeInTheDocument()
  })

  it('says that the slip alert was not saved', async () => {
    const { messages } = renderFields(locale, createMockHabit({ isBadHabit: true, slipAlertEnabled: false }))
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(JSON.stringify(useAppToastStore.getState())).toContain(messages.errors.updateHabit))
  })

  it('opens the plans, and sends nothing, when a free account turns the slip alert on', () => {
    renderFields(locale, createMockHabit({ isBadHabit: true, slipAlertEnabled: false }), vi.fn(), false)
    fireEvent.click(screen.getByRole('switch'))
    expect(push).toHaveBeenCalledWith('/upgrade')
    expect(writes).toEqual([])
  })

  it('does not fail when an older response gives the start as a full instant', () => {
    const { messages } = renderFields(locale, createMockHabit({ startDate: undefined, createdAtUtc: '2026-08-01T12:00:00Z' }))
    expect(screen.getByText(messages.habits.detail.startedOn)).toBeInTheDocument()
  })
})
