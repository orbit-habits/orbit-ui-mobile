import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { createHabitFormController } from '@orbit/shared/utils'
import { useReminderKindView } from '@/components/habits/guided/reminder-kind-step'
import { HabitTimingField } from '@/components/habits/habit-form-fields/habit-timing-field'
import { RepeatReminderFields } from '@/components/habits/habit-form-fields/repeat-reminder-section'
import { useHabitForm } from '@/hooks/use-habit-form'
import { AccountClock } from '@/lib/account-clock'

type InitialData = NonNullable<Parameters<typeof useHabitForm>[0]>['initialData']

const repeating: InitialData = { title: 'Stretch', itemType: 'habit', isGeneral: true, reminderEnabled: true, repeatReminder: { intervalMinutes: 30, startAtUtc: '2026-11-13T12:00:00.000Z' } }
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

function TimingField({ initialData }: Readonly<{ initialData: InitialData }>) {
  const formHelpers = useHabitForm({ initialData })
  const controller = { setDueTime: vi.fn(), clearDueTime: vi.fn(), setReminderEnabled: vi.fn() } as unknown as ReturnType<typeof createHabitFormController>
  return <HabitTimingField disabled={false} formHelpers={formHelpers} controller={controller} reminderTimes={[]} onReminderTimesChange={vi.fn()} showError={vi.fn()} />
}

const surfaces = [
  { surface: 'reminder step', Surface: ReminderStep, open: async () => {} },
  { surface: 'timing field', Surface: TimingField, open: () => act(async () => { fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${en.habits.form.timingAndReminder}`) })) }) },
]

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the repeat start field before the profile loads', () => {
  const start = () => screen.getByLabelText(en.habits.form.repeatStart)

  it.each(surfaces)('is disabled on the $surface until a late zone gives the account clock time', async ({ Surface, open }) => {
    mount(<Surface initialData={repeating} />, null)
    await open()
    expect(start()).toBeDisabled()
    expect(start()).toHaveValue('')
    await loadProfile('Pacific/Auckland')
    expect(start()).toBeEnabled()
    expect(start()).toHaveValue('1:00 am')
  })

  it.each(surfaces)('reads the server seed on the $surface', async ({ Surface, open }) => {
    mount(<Surface initialData={repeating} />, 'Pacific/Auckland')
    await open()
    expect(start()).toHaveValue('1:00 am')
  })

  it.each(surfaces)('reads a null profile zone as UTC on the $surface', async ({ Surface, open }) => {
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    mount(<Surface initialData={repeating} />, null)
    await open()
    expect(start()).toHaveValue('12:00 pm')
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

  it.each(surfaces)('stays on the $surface until the account day is known', async ({ Surface, open }) => {
    mount(<Surface initialData={dueToday} />, null)
    await open()
    expect(dayBefore()).toBeInTheDocument()
    await loadProfile(null)
    expect(dayBefore()).not.toBeInTheDocument()
  })
})
