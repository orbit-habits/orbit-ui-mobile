import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { useReminderKindView } from '@/components/habits/guided/reminder-kind-step'
import { RepeatReminderFields } from '@/components/habits/habit-form-fields/repeat-reminder-fields'
import { useHabitForm } from '@/hooks/use-habit-form'
import { AccountClock } from '@/lib/account-clock'

type InitialData = NonNullable<Parameters<typeof useHabitForm>[0]>['initialData']

const repeating: InitialData = { title: 'Stretch', itemType: 'habit', isGeneral: true, reminderEnabled: true, repeatReminder: { intervalMinutes: 30, startAtUtc: '2026-11-13T12:10:00.000Z' } }
const dueToday: InitialData = { title: 'Call', itemType: 'task', isGeneral: false, dueDate: '2026-12-31', reminderEnabled: true }

let client: QueryClient
const loadProfile = (timeZone: string | null) => act(async () => { client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone })); await new Promise((resolve) => setTimeout(resolve, 0)) })
const mount = (element: React.ReactNode, seed: string | null) => render(
  <AccountClock now={Date.now()} timeZone={seed}><QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    {element}
  </NextIntlClientProvider></QueryClientProvider></AccountClock>,
)

function ReminderStep({ initialData }: Readonly<{ initialData: InitialData }>) {
  const formHelpers = useHabitForm({ initialData })
  const flow = { advance: vi.fn(), controller: { setReminderEnabled: vi.fn() } } as unknown as Parameters<typeof useReminderKindView>[0]['flow']
  const fields = { reminderTimes: [], onReminderTimesChange: vi.fn() } as unknown as Parameters<typeof useReminderKindView>[0]['fields']
  return <>{useReminderKindView({ flow, formHelpers, fields }).free}</>
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the repeat start field before the profile loads', () => {
  const start = () => screen.getByRole('textbox', { name: en.habits.form.repeatStart })

  it('is disabled on the reminder step until a late zone gives the account clock time', async () => {
    mount(<ReminderStep initialData={repeating} />, null)
    expect(start()).toBeDisabled()
    expect(start()).toHaveValue('')
    await loadProfile('Pacific/Auckland')
    expect(start()).toBeEnabled()
    expect(start()).toHaveValue('1:10 am')
  })

  it('reads the server seed on the reminder step', () => {
    mount(<ReminderStep initialData={repeating} />, 'Pacific/Auckland')
    expect(start()).toHaveValue('1:10 am')
  })

  it('reads a null profile zone as UTC on the reminder step', () => {
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    mount(<ReminderStep initialData={repeating} />, null)
    expect(start()).toHaveValue('12:10 pm')
  })

  it('writes a typed start on the account day in the account zone', () => {
    const value = repeating.repeatReminder!
    const onChange = vi.fn()
    mount(<RepeatReminderFields value={value} timeZone="Pacific/Auckland" onChange={onChange} />, null)
    fireEvent.change(start(), { target: { value: '9:00 am' } })
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...value, startAtUtc: '2026-11-13T20:00:00.000Z' })
  })
})

describe('the day-before reminder before the profile loads', () => {
  const dayBefore = () => screen.queryByRole('radio', { name: en.habits.form.scheduledReminderDayBefore })

  it('stays on the reminder step until the account day is known', async () => {
    mount(<ReminderStep initialData={dueToday} />, null)
    expect(dayBefore()).toBeInTheDocument()
    await loadProfile(null)
    expect(dayBefore()).not.toBeInTheDocument()
  })
})
