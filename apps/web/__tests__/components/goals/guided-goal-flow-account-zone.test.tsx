import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { enableTestFlags, resetTestFlags } from '@orbit/shared/test-support/flag-state'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { AccountClock } from '@/lib/account-clock'

const when = en.habits.flow.when
let client: QueryClient
const loadProfile = (timeZone: string | null) => act(async () => { client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone })); await new Promise((resolve) => setTimeout(resolve, 0)) })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = (name: string | RegExp) => act(async () => { fireEvent.click(button(name)) })
const type = (label: string, value: string) => act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }) })
const deadlineChip = () => button(/^By when/)
const openCalendar = () => press(new RegExp(`^${when.calendar}`))
const lastDayOfYear = () => button('December 31, 2026')
const calendarClosed = () => waitFor(() => expect(screen.queryByRole('button', { name: 'December 31, 2026' })).not.toBeInTheDocument())
const mount = (element: React.ReactNode, seed: string | null) => render(
  <AccountClock now={Date.now()} timeZone={seed}><QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    {element}
  </NextIntlClientProvider></QueryClientProvider></AccountClock>,
)

async function openDeadline(seed: string | null) {
  mount(<CreateGoalSheet open onClose={vi.fn()} initialHabitIds={['h1']} />, seed)
  await type('What do you want to reach?', 'Run'); await press('Continue'); await press('Progress')
  await type('How much?', '5'); await type('Of what?', 'km'); await press('Continue')
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  enableTestFlags('orbit_guided_flows')
})
afterEach(() => { resetTestFlags(); client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the By when step before the profile loads', () => {
  it('reads the account day from the server seed', async () => {
    await openDeadline('Pacific/Auckland')
    await openCalendar()
    expect(lastDayOfYear()).toBeDisabled()
    await press(en.common.close)
    await calendarClosed()
    await press('This month')
    expect(deadlineChip()).toHaveTextContent('1/31/2027')
  })

  it('holds the date cards and typed words while the zone is unknown, then reads them in the late zone', async () => {
    await openDeadline(null)
    for (const name of ['This month', 'This year']) { expect(button(name)).toBeDisabled(); expect(button(name)).toHaveAttribute('aria-busy', 'true') }
    await type(when.freeLabel, 'tomorrow')
    expect(button('Continue')).toHaveAttribute('aria-busy', 'true')
    await act(async () => { fireEvent.keyDown(screen.getByLabelText(when.freeLabel), { key: 'Enter' }) })
    expect(screen.queryByText(when.unresolved)).not.toBeInTheDocument()
    expect(screen.getByLabelText(when.freeLabel)).toHaveValue('tomorrow')
    await openCalendar()
    expect(lastDayOfYear()).toBeEnabled()
    await loadProfile('Pacific/Auckland')
    expect(lastDayOfYear()).toBeDisabled()
    await press(en.common.close)
    await calendarClosed()
    expect(button('This month')).toBeEnabled()
    await press('Continue')
    expect(deadlineChip()).toHaveTextContent('01/02/2027')
  })

  it('keeps a picked date and No deadline usable while the zone is unknown', async () => {
    await openDeadline(null)
    await openCalendar()
    expect(lastDayOfYear()).toBeEnabled()
    expect(button('December 30, 2026')).toBeEnabled()
    await press('December 31, 2026')
    await calendarClosed()
    await loadProfile('Pacific/Auckland')
    expect(deadlineChip()).toHaveTextContent('12/31/2026')
    await press(/^By when/); await press('No deadline')
    expect(deadlineChip()).toHaveTextContent(en.goals.flow.deadline.none)
  })

  it('reads a null profile zone as UTC', async () => {
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    await openDeadline(null)
    await press('This month')
    expect(deadlineChip()).toHaveTextContent('12/31/2026')
  })
})
