import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { dueTimeInstant } from '../utils/repeat-reminders'
import { habitFormSchema, validateHabitForm } from '../validation/habit-form'
import { habitDetailSchema, habitScheduleItemSchema, normalizedHabitSchema } from '../types/habit'
import { createMockHabit } from './factories'

const repeat = { intervalMinutes: 30 }
describe('the instant of the reminder time', () => {
  it.each([
    ['Asia/Tokyo', '2026-12-22T09:00:00.000Z'],
    ['America/Sao_Paulo', '2026-12-22T21:00:00.000Z'],
    ['Pacific/Auckland', '2026-12-22T05:00:00.000Z'],
  ])('reads 18:00:00 on the clock of %s, not of the device', (zone, instant) => {
    expect(dueTimeInstant('2026-12-22', '18:00:00', zone)).toBe(instant)
  })
  it('is null for a time that is not a clock', () => { expect(dueTimeInstant('2026-12-22', 'soon', 'Asia/Tokyo')).toBeNull() })
})

describe('repeat reminder contract and validation', () => {
  it.each([habitDetailSchema, habitScheduleItemSchema, normalizedHabitSchema])('preserves next instant absence, null and UTC value', (schema) => {
    const habit = { ...createMockHabit(), linkedGoals: [], children: [] }
    expect(schema.parse({ ...habit, nextReminderAtUtc: '2026-10-29T04:00:00Z' })).toHaveProperty('nextReminderAtUtc', '2026-10-29T04:00:00Z')
    expect(schema.parse({ ...habit, nextReminderAtUtc: null })).toHaveProperty('nextReminderAtUtc', null)
    expect(schema.parse(habit)).not.toHaveProperty('nextReminderAtUtc')
  })
  it.each([
    { frequencyUnit: 'Week', frequencyQuantity: 1 },
    { frequencyUnit: 'Day', frequencyQuantity: 2 },
    { frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'] },
    { frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 2 },
    {},
  ])('accepts repeat on every dated schedule %j', (schedule) => {
    expect(validateHabitForm(habitFormSchema.parse({ title: 'Water', dueDate: '2026-10-20', ...schedule, reminderEnabled: true, repeatReminder: repeat }))).toBeNull()
  })
  it.each([
    { isGeneral: true },
    { frequencyUnit: 'Day', frequencyQuantity: 1 },
    { frequencyUnit: 'Day', frequencyQuantity: 8, isFlexible: true },
  ])('accepts supported everyday schedules %j', (schedule) => {
    expect(validateHabitForm(habitFormSchema.parse({ title: 'Water', ...schedule, reminderEnabled: true, repeatReminder: repeat }))).toBeNull()
  })
  it.each([{ intervalMinutes: 10 }, { intervalMinutes: 90 }, { intervalMinutes: 1440 }, { intervalMinutes: 30, activeStart: '20:00' }, { intervalMinutes: 30, activeStart: '20:00', activeEnd: '20:00' }])('refuses invalid options %j', (repeatReminder) => {
    expect(validateHabitForm(habitFormSchema.parse({ title: 'Water', isGeneral: true, reminderEnabled: true, repeatReminder }))).toBe('habits.form.repeatInvalid')
  })
})

import { repeatReminderClock, repeatReminderInstant, startRepeatReminder } from '../utils/repeat-reminders'
import { createTimeDisplay } from '../utils/locale-format'
import { normalizeHabitDetailForDrill } from '../utils/drill-navigation'
it('keeps next time and cadence through detail normalization for roots and children', () => {
  const child = { ...createMockHabit(), children: [], repeatReminder: { intervalMinutes: 480 }, nextReminderAtUtc: null }
  const habit = habitDetailSchema.parse({ ...child, nextReminderAtUtc: '2026-10-29T04:00:00Z', children: [child] })
  const normalized = normalizeHabitDetailForDrill(habit, '2026-10-28')
  expect(normalized.parent).toMatchObject({ nextReminderAtUtc: habit.nextReminderAtUtc, repeatReminder: habit.repeatReminder })
  expect(normalized.childrenByParent.get(habit.id)?.[0]).toMatchObject({ nextReminderAtUtc: null, repeatReminder: child.repeatReminder })
})
it('edits account-local times across midnight and refuses nonexistent daylight-saving times', () => {
  expect(repeatReminderClock('2026-10-29T02:30:00Z', 'America/Sao_Paulo')).toBe('23:30')
  expect(repeatReminderInstant('2026-10-28', '23:00', 'America/Sao_Paulo')).toBe('2026-10-29T02:00:00.000Z')
  expect(repeatReminderInstant('2026-03-08', '02:30', 'America/New_York')).toBeNull()
  expect(repeatReminderInstant('2026-03-08', '03:30', 'America/New_York')).toBe('2026-03-08T07:30:00.000Z')
  expect(createTimeDisplay('en', false, 'America/Sao_Paulo').displayClock('2026-10-29T02:30:00Z')).toBe('11:30 PM')
})

it('makes the reminder utility resolvable through the public package used by both apps', () => {
  const require = createRequire(import.meta.url)
  expect(require.resolve('@orbit/shared/utils/repeat-reminders')).toMatch(/utils\/repeat-reminders\.ts$/)
})

import en from '../i18n/en.json'
import pt from '../i18n/pt-BR.json'

it.each([
  [en, { takenAt: 'Done at {time}', changeTakenAt: 'Change time', doseDate: 'Date', doseTime: 'Time', repeatRecoveryTitle: "Couldn't log from the reminder", repeatRecoveryBody: 'Open the habit to log it.', form: { repeatInvalid: 'Choose an interval and two different times, or allow reminders all day.' } }],
  [pt, { takenAt: 'Feito às {time}', changeTakenAt: 'Alterar horário', doseDate: 'Data', doseTime: 'Horário', repeatRecoveryTitle: 'Não deu para registrar pelo lembrete', repeatRecoveryBody: 'Abra o hábito para registrar.', form: { repeatInvalid: 'Escolha um intervalo e dois horários diferentes, ou permita lembretes o dia todo.' } }],
])('uses the approved repeat copy in each locale', (locale, expected) => {
  expect(locale.habits).toMatchObject(expected)
})

it('starts a repeat reminder every 30 minutes from now, all day, and the form accepts it', () => {
  const started = startRepeatReminder(new Date('2026-11-13T12:34:00.000Z'))
  expect(started).toEqual({ intervalMinutes: 30, startAtUtc: '2026-11-13T12:34:00.000Z' })
  expect(started).not.toHaveProperty('activeHoursStart')
  expect(Date.parse(startRepeatReminder().startAtUtc!)).not.toBeNaN()
})
