import { useEffect, useState } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { ScheduledReminderTime } from '@orbit/shared/types/habit'
import { useReminderKindView } from '@/components/habits/guided/reminder-kind-step'
import { SetTimeReminders } from '@/components/habits/habit-form-fields/set-time-reminders'
import { useHabitForm } from '@/hooks/use-habit-form'
import { AccountClock } from '@/lib/account-clock'

type InitialData = NonNullable<Parameters<typeof useHabitForm>[0]>['initialData']
type StepInput = Parameters<typeof useReminderKindView>[0]

const form = en.habits.form
const kinds = en.habits.flow.reminderKind
const RUN: InitialData = { title: 'Run', itemType: 'habit', isGeneral: false, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-12-31', dueTime: '18:00', reminderEnabled: true }
const FULL_OFFSETS = Array.from({ length: 15 }, (_, index) => (15 - index) * 7)

let client: QueryClient
const held: { form?: ReturnType<typeof useHabitForm>['form']; offsets: number[] } = { offsets: [] }
const formValue = (name: 'repeatReminder' | 'scheduledReminders') => held.form!.getValues(name)

function Step({ initialData, offsets }: Readonly<{ initialData: InitialData; offsets: number[] }>) {
  const formHelpers = useHabitForm({ initialData })
  const [reminderTimes, setReminderTimes] = useState(offsets)
  useEffect(() => { held.form = formHelpers.form; held.offsets = reminderTimes })
  const flow = { advance: vi.fn(), controller: { setReminderEnabled: vi.fn() } } as unknown as StepInput['flow']
  const fields = { reminderTimes, onReminderTimesChange: setReminderTimes } as unknown as StepInput['fields']
  const view = useReminderKindView({ flow, formHelpers, fields })
  return <>{view.options}{view.free}</>
}

const mount = (element: React.ReactNode, locale: 'en' | 'pt-BR' = 'en') => render(
  <AccountClock now={Date.now()} timeZone="UTC"><QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC">
    {element}
  </NextIntlClientProvider></QueryClientProvider></AccountClock>,
)
const openStep = (initialData: InitialData = {}, offsets = [15, 0], locale: 'en' | 'pt-BR' = 'en') => mount(<Step initialData={{ ...RUN, ...initialData }} offsets={offsets} />, locale)

function openList({ offsets = [15, 0], clocks = [] }: { offsets?: number[]; clocks?: ScheduledReminderTime[] }) {
  const calls = { onOffsetsChange: vi.fn(), onClocksChange: vi.fn(), onRefuse: vi.fn() }
  mount(<SetTimeReminders hasTime offsets={offsets} clocks={clocks} hideDayBefore={false} {...calls} />)
  return calls
}

const names = (found: HTMLElement[]) => found.map((node) => node.textContent)
const reminder = (name: string) => screen.getByRole('checkbox', { name })
const on = () => names(screen.queryAllByRole('checkbox', { checked: true }))
const tool = (name: string) => screen.getByRole('button', { name })
const answer = (name: string) => screen.getByRole('radio', { name })
const tap = (node: HTMLElement) => act(async () => { fireEvent.click(node) })
const write = (label: string, value: string) => act(async () => { fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } }) })

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', uses24HourClock: true }))
})
afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the reminders at set times', () => {
  it.each([['en', en], ['pt-BR', ptBR]] as const)('reads each reminder as one answer, with the chosen ones on, in %s', (locale, messages) => {
    openStep({}, [15, 0], locale)
    const words = messages.habits.form
    const list = screen.getByRole('group', { name: messages.habits.sentence.reminderChoices })
    expect(names(within(list).getAllByRole('checkbox'))).toEqual([
      words.reminderAtTime, words.reminder5min, words.reminder10min, words.reminder15min, words.reminder30min, words.reminder1hour, words.reminder2hours, words.reminder6hours, words.reminder12hours, words.reminder1day,
      words.reminder5minAfter, words.reminder15minAfter, words.reminder30minAfter, words.reminder1hourAfter,
    ])
    expect(on()).toEqual([words.reminderAtTime, words.reminder15min])
    expect(screen.getByRole('radio', { name: messages.habits.flow.reminderKind.scheduled })).toBeChecked()
  })

  it('turns a reminder on and off with one tap, and keeps the one that went off in the list', async () => {
    openStep({ scheduledReminders: [{ when: 'day_before', time: '20:00' }] }, [45, 0])
    expect(on()).toEqual([form.reminderAtTime, '45 min before', 'Day before at 20:00'])
    await tap(reminder(form.reminder30min))
    expect(held.offsets).toEqual([45, 30, 0])
    await tap(reminder('45 min before'))
    await tap(reminder('Day before at 20:00'))
    expect(held.offsets).toEqual([30, 0])
    expect(formValue('scheduledReminders')).toEqual([])
    expect(reminder('45 min before')).not.toBeChecked()
    await tap(reminder('Day before at 20:00'))
    expect(formValue('scheduledReminders')).toEqual([{ when: 'day_before', time: '20:00' }])
  })

  it('keeps the last reminder on and says why', async () => {
    openStep()
    expect(screen.queryByText(form.reminderLastRequired)).not.toBeInTheDocument()
    await tap(reminder(form.reminder15min))
    expect(screen.getByText(form.reminderLastRequired)).toBeVisible()
    await tap(reminder(form.reminderAtTime))
    expect(held.offsets).toEqual([0])
    expect(on()).toEqual([form.reminderAtTime])
  })

  it('says the limit of a habit and offers no other reminder there', () => {
    openList({ offsets: FULL_OFFSETS })
    expect(screen.getByText('Maximum 15 reminders')).toBeVisible()
    expect(reminder(form.reminderAtTime)).toBeDisabled()
    expect(reminder('105 min before')).toBeEnabled()
    expect(tool(form.reminderAddOffset)).toBeDisabled()
    expect(tool(form.reminderAddClock)).toBeDisabled()
  })

  it('says the limit of the clock reminders and still offers another interval', () => {
    openList({ clocks: ['08:00', '09:00', '10:00', '11:00', '12:00'].map((time) => ({ when: 'same_day', time })) })
    expect(screen.getByText(form.scheduledReminderMax)).toBeVisible()
    expect(tool(form.reminderAddClock)).toBeDisabled()
    expect(tool(form.reminderAddOffset)).toBeEnabled()
  })
})

describe('the tool that adds an interval', () => {
  it('opens in place, adds with one tap, closes and gives the focus back', async () => {
    openStep()
    await tap(tool(form.reminderAddOffset))
    expect(tool(form.reminderAddOffset)).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await write(form.reminderCustomLabel, '2')
    await tap(tool(form.reminderMore))
    await tap(answer(form.reminderUnitHours))
    await tap(answer(form.reminderAfter))
    await tap(tool(en.common.add))
    expect(held.offsets).toEqual([15, 0, -180])
    expect(on()).toEqual([form.reminderAtTime, form.reminder15min, '3 hours after'])
    expect(screen.queryByRole('textbox', { name: form.reminderCustomLabel })).not.toBeInTheDocument()
    expect(tool(form.reminderAddOffset)).toHaveFocus()
  })

  it('gives the focus to the reminders when the new one is the last that the habit takes', async () => {
    openStep({}, FULL_OFFSETS.slice(1))
    await tap(tool(form.reminderAddOffset))
    await tap(tool(en.common.add))
    expect(held.offsets).toHaveLength(FULL_OFFSETS.length)
    expect(tool(form.reminderAddOffset)).toBeDisabled()
    expect(screen.getAllByRole('checkbox', { checked: true })[0]).toHaveFocus()
  })

  it.each(['1,5', '1.5'])('takes "%s" hours as one hour and a half', async (typed) => {
    openStep()
    await tap(tool(form.reminderAddOffset))
    await write(form.reminderCustomLabel, typed)
    expect(screen.getByRole('textbox', { name: form.reminderCustomLabel })).toHaveValue(typed)
    await tap(answer(form.reminderUnitHours))
    await tap(tool(en.common.add))
    expect(held.offsets).toEqual([90, 15, 0])
  })

  it('adds with Enter in the number', async () => {
    openStep()
    await tap(tool(form.reminderAddOffset))
    await act(async () => { fireEvent.keyDown(screen.getByRole('textbox', { name: form.reminderCustomLabel }), { key: 'Enter' }) })
    expect(held.offsets).toEqual([45, 15, 0])
  })

  it.each([['8', 'an interval above 7 days'], ['', 'no number']])('refuses "%s": %s', async (typed) => {
    const { onOffsetsChange, onRefuse } = openList({})
    await tap(tool(form.reminderAddOffset))
    await write(form.reminderCustomLabel, typed)
    await tap(answer(form.reminderUnitDays))
    await tap(tool(en.common.add))
    expect(onRefuse).toHaveBeenCalledExactlyOnceWith(form.invalidRelativeReminder)
    expect(onOffsetsChange).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: form.reminderCustomLabel })).toHaveValue(typed)
  })
})

describe('the tool that adds a clock time', () => {
  it('adds the day before at a half hour of the ruler', async () => {
    openStep()
    await tap(tool(form.reminderAddClock))
    expect(answer(form.scheduledReminderSameDay)).toBeChecked()
    await tap(answer(form.scheduledReminderDayBefore))
    await act(async () => { fireEvent.keyDown(screen.getByRole('slider', { name: form.scheduledReminderTime }), { key: 'ArrowRight' }) })
    await tap(tool(en.common.add))
    expect(formValue('scheduledReminders')).toEqual([{ when: 'day_before', time: '20:30' }])
    expect(on()).toEqual([form.reminderAtTime, form.reminder15min, 'Day before at 20:30'])
    expect(tool(form.reminderAddClock)).toHaveFocus()
  })

  it('takes an exact time from the field', async () => {
    openStep()
    await tap(tool(form.reminderAddClock))
    await tap(reminder(en.habits.flow.time.freeLabel))
    await write(form.scheduledReminderTime, '21:10')
    await tap(tool(en.common.add))
    expect(formValue('scheduledReminders')).toEqual([{ when: 'same_day', time: '21:10' }])
  })

  it('refuses a clock time that the habit has already', async () => {
    const { onClocksChange, onRefuse } = openList({ clocks: [{ when: 'same_day', time: '20:00' }] })
    await tap(tool(form.reminderAddClock))
    await tap(tool(en.common.add))
    expect(onRefuse).toHaveBeenCalledExactlyOnceWith(form.duplicateScheduledReminder)
    expect(onClocksChange).not.toHaveBeenCalled()
  })
})

describe('the rules of each kind of habit', () => {
  it('offers an undated habit no reminder at a set time', () => {
    openStep({ isGeneral: true, dueDate: '', dueTime: '' })
    expect(names(screen.getAllByRole('radio'))).toEqual([kinds.repeat, en.habits.flow.reminder.no])
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    expect(screen.queryByRole('button', { name: form.reminderAddClock })).not.toBeInTheDocument()
  })

  it('offers a habit with no time clock reminders only', async () => {
    openStep({ dueTime: '' })
    expect(screen.queryByRole('checkbox', { name: form.reminder15min })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: form.reminderAddOffset })).not.toBeInTheDocument()
    expect(tool(form.reminderAddClock)).toHaveAttribute('aria-expanded', 'true')
    await tap(tool(en.common.add))
    expect(formValue('scheduledReminders')).toEqual([{ when: 'same_day', time: '20:00' }])
    expect(names(screen.getAllByRole('checkbox'))).toEqual(['Same day at 20:00'])
  })

  it.each([
    ['a task that is due today', { itemType: 'task', dueDate: '2026-12-31' }, false],
    ['a task that is due tomorrow', { itemType: 'task', dueDate: '2027-01-01' }, true],
    ['a habit that starts today', { itemType: 'habit', dueDate: '2026-12-31' }, true],
  ] as const)('offers the day before to %s: %s', async (_, initialData, offered) => {
    openStep(initialData)
    await tap(tool(form.reminderAddClock))
    expect(screen.queryAllByRole('radio', { name: form.scheduledReminderDayBefore })).toHaveLength(offered ? 1 : 0)
    await tap(tool(en.common.add))
    expect(formValue('scheduledReminders')).toEqual([{ when: 'same_day', time: '20:00' }])
  })
})

describe('a reminder that comes several times', () => {
  it('replaces the set times, and the set times come back with their default', async () => {
    openStep({ scheduledReminders: [{ when: 'same_day', time: '20:00' }] }, [30])
    await tap(answer(kinds.repeat))
    expect(held.offsets).toEqual([])
    expect(formValue('scheduledReminders')).toEqual([])
    expect(formValue('repeatReminder')).toMatchObject({ intervalMinutes: 30, startAtUtc: '2026-12-31T12:00:00.000Z' })
    await tap(answer(kinds.scheduled))
    expect(formValue('repeatReminder')).toBeNull()
    expect(held.offsets).toEqual([0, 15])
  })

  it('holds the interval, the start and the two active hours', async () => {
    openStep()
    await tap(answer(kinds.repeat))
    await tap(answer('2 hours'))
    await act(async () => { fireEvent.keyDown(screen.getByRole('slider', { name: form.repeatStart }), { key: 'ArrowRight' }) })
    expect(formValue('repeatReminder')).toMatchObject({ intervalMinutes: 120, startAtUtc: '2026-12-31T12:30:00.000Z' })
    expect(reminder(form.repeatAllDay)).toBeChecked()
    expect(screen.queryByRole('textbox', { name: form.repeatActiveStart })).not.toBeInTheDocument()
    await tap(reminder(form.repeatAllDay))
    expect(formValue('repeatReminder')).toMatchObject({ activeStart: '', activeEnd: '' })
    await write(form.repeatActiveStart, '09:15')
    await write(form.repeatActiveEnd, '22:00')
    expect(formValue('repeatReminder')).toMatchObject({ intervalMinutes: 120, activeStart: '09:15', activeEnd: '22:00' })
    await tap(reminder(form.repeatAllDay))
    expect(formValue('repeatReminder')).toMatchObject({ activeStart: null, activeEnd: null })
  })
})
