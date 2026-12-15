import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { AccountClock } from '@/lib/account-clock'

vi.mock('@/hooks/use-flag', () => ({ useFlag: () => true }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/ui/date-field', () => ({
  DateField: ({ label, value, minDate, onChange }: { label: string; value: string; minDate?: string; onChange: (value: string) => void }) =>
    <input aria-label={label} type="date" min={minDate} value={value} onChange={(event) => onChange(event.target.value)} />,
}))

const when = en.habits.flow.when
let client: QueryClient
const loadProfile = (timeZone: string | null) => act(async () => { client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone })); await new Promise((resolve) => setTimeout(resolve, 0)) })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const press = (name: string | RegExp) => act(async () => { fireEvent.click(button(name)) })
const type = (label: string, value: string) => act(async () => { fireEvent.change(screen.getByLabelText(label), { target: { value } }) })
const deadlineChip = () => button(/^By when/)

async function openDeadline(seed: string | null) {
  render(
    <AccountClock now={Date.now()} timeZone={seed}><QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <CreateGoalSheet open onClose={vi.fn()} initialHabitIds={['h1']} />
    </NextIntlClientProvider></QueryClientProvider></AccountClock>,
  )
  await type('What do you want to reach?', 'Run'); await press('Continue'); await press('Progress')
  await type('How much?', '5'); await type('Of what?', 'km'); await press('Continue')
}

describe('the By when step before the profile loads', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  })
  afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

  it('reads the account day from the server seed', async () => {
    await openDeadline('Pacific/Auckland')
    expect(screen.getByLabelText(when.calendar)).toHaveAttribute('min', '2027-01-01')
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
    await loadProfile('Pacific/Auckland')
    expect(button('This month')).toBeEnabled()
    await press('Continue')
    expect(deadlineChip()).toHaveTextContent('01/02/2027')
  })

  it('keeps a picked date and No deadline usable while the zone is unknown', async () => {
    await openDeadline(null)
    expect(screen.getByLabelText(when.calendar)).not.toHaveAttribute('min')
    await type(when.calendar, '2026-12-31')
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
