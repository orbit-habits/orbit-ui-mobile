import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { parseAPIDate } from '../utils/dates'
import { appConfigSchema } from '../types/config'
import { buildRescheduleProposalLabels, canMoveTurnFrom, isRescheduleReadOnly, rescheduleMoveIds, rescheduleNextDay, rescheduleWay } from '../utils/reschedule-proposal'
import { createMockHabit, createMockRescheduleSuggestion } from './factories'

function translatorFor(messages: Record<string, unknown>) {
  return (key: string) => key.split('.').reduce<unknown>(
    (node, part) => (node as Record<string, unknown> | undefined)?.[part],
    messages,
  ) as string
}

const suggestion = createMockRescheduleSuggestion({
  dueDate: '2026-08-20',
  dueTime: '07:30:00',
  frequencyUnit: 'Day',
  frequencyQuantity: 1,
  days: ['Tuesday', 'Thursday'],
})
const today = parseAPIDate('2026-08-17')
const formatTime = (time: string) => `clock(${time})`

describe('buildRescheduleProposalLabels', () => {
  it('labels the proposed date, time and frequency in the profile language', () => {
    expect(buildRescheduleProposalLabels(suggestion, { locale: 'en', today, translate: translatorFor(en), formatTime })).toEqual({
      dateLabel: 'Thu, Aug 20',
      timeLabel: 'clock(07:30:00)',
      scheduleLabel: 'Tue, Thu',
    })
    expect(buildRescheduleProposalLabels(suggestion, { locale: 'pt-BR', today, translate: translatorFor(ptBR), formatTime })).toEqual({
      dateLabel: 'qui., 20 de ago.',
      timeLabel: 'clock(07:30:00)',
      scheduleLabel: 'Ter, Qui',
    })
  })

  it('adds the year only when the proposed date is outside the current year', () => {
    const nextYear = { ...suggestion, dueDate: '2027-01-05' }
    const labels = buildRescheduleProposalLabels(nextYear, { locale: 'en', today: parseAPIDate('2026-12-30'), translate: translatorFor(en), formatTime })
    expect(labels.dateLabel).toBe('Tue, Jan 5, 2027')
    const sameYear = buildRescheduleProposalLabels(nextYear, { locale: 'en', today: parseAPIDate('2027-01-02'), translate: translatorFor(en), formatTime })
    expect(sameYear.dateLabel).toBe('Tue, Jan 5')
  })

  it('omits the time without a due time and the frequency for a one time plan', () => {
    const oneTime = { ...suggestion, dueTime: null, frequencyUnit: null, frequencyQuantity: null, days: [] }
    expect(buildRescheduleProposalLabels(oneTime, { locale: 'en', today, translate: translatorFor(en), formatTime })).toEqual({
      dateLabel: 'Thu, Aug 20',
      timeLabel: null,
      scheduleLabel: null,
    })
  })
})

describe('rescheduleWay', () => {
  const open = { readOnly: false, done: false }

  it('sends an overdue habit to the plan of Orbit and any other open habit to the sheet that moves one turn', () => {
    expect(rescheduleWay({ isGeneral: false, isOverdue: true }, open)).toBe('plan')
    expect(rescheduleWay({ isGeneral: false, isOverdue: false }, open)).toBe('move')
    expect(rescheduleWay({ isGeneral: false }, open)).toBe('move')
  })

  it('never leads a habit to the edit flow, where a date drops its repeat', () => {
    for (const isOverdue of [true, false, null, undefined]) {
      for (const readOnly of [true, false]) {
        for (const done of [true, false]) {
          expect(['plan', 'move', null]).toContain(rescheduleWay({ isGeneral: false, isOverdue }, { readOnly, done }))
        }
      }
    }
  })

  it('offers nothing for a general habit, a done habit or a read-only day', () => {
    expect(rescheduleWay({ isGeneral: true, isOverdue: false }, open)).toBeNull()
    expect(rescheduleWay({ isGeneral: false, isOverdue: true }, { readOnly: false, done: true })).toBeNull()
    expect(rescheduleWay({ isGeneral: false, isOverdue: true }, { readOnly: true, done: false })).toBeNull()
  })
})

describe('a move of one turn from a day that is not today (orbit-tickets#3206)', () => {
  const today = '2026-12-28'

  it('shows only on an API whose config says that it keeps the other days', () => {
    const oldApi = appConfigSchema.parse({ limits: {}, features: {}, settings: { syncIntervalSeconds: 300, syncMaxBatchSize: 100 }, minVersion: '0.0.0' })
    expect(oldApi.moveKeepsOtherDays).toBe(false)
    expect(canMoveTurnFrom(today, today, oldApi.moveKeepsOtherDays)).toBe(true)
    expect(canMoveTurnFrom('2026-12-29', today, false)).toBe(false)
    expect(canMoveTurnFrom('2026-12-27', today, false)).toBe(false)
    expect(canMoveTurnFrom('2026-12-29', today, true)).toBe(true)
    expect(canMoveTurnFrom('2026-12-27', today, true)).toBe(true)
  })

  it('takes Reschedule away from a habit that is not late, and keeps it for a late habit', () => {
    const closed = { readOnly: false, done: false, movesTurn: false }
    expect(rescheduleWay({ isGeneral: false, isOverdue: false }, closed)).toBeNull()
    expect(rescheduleWay({ isGeneral: false, isOverdue: true }, closed)).toBe('plan')
    expect(rescheduleWay({ isGeneral: false, isOverdue: false }, { ...closed, movesTurn: true })).toBe('move')
  })

  it('lets a later day move the turn of a repeating habit that it cannot log yet', () => {
    const daily = createMockHabit({ frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today, '2026-12-29'], isLoggedInRange: false, isCompleted: false })
    expect(isRescheduleReadOnly(daily, '2026-12-29', today, true)).toBe(false)
    expect(isRescheduleReadOnly(daily, '2026-12-30', today, true)).toBe(true)
    expect(isRescheduleReadOnly(daily, '2026-12-27', today, true)).toBe(true)
    expect(isRescheduleReadOnly(daily, today, today, false)).toBe(false)
  })
})

describe('rescheduleNextDay', () => {
  it('offers Tomorrow on the account day', () => {
    expect(rescheduleNextDay('2026-12-27', '2026-12-27', { locale: 'en', tomorrowLabel: 'Tomorrow' })).toEqual({ date: '2026-12-28', label: 'Tomorrow' })
  })

  it('offers the day after a later open day by its date, across a month and a year', () => {
    expect(rescheduleNextDay('2026-12-31', '2026-12-27', { locale: 'en', tomorrowLabel: 'Tomorrow' })).toEqual({ date: '2027-01-01', label: 'Fri, Jan 1' })
    expect(rescheduleNextDay('2026-12-28', '2026-12-27', { locale: 'pt-BR', tomorrowLabel: 'Amanhã' })).toEqual({ date: '2026-12-29', label: 'ter., 29 de dez.' })
  })
})

describe('rescheduleMoveIds', () => {
  const open = (id: string) => ({ id, isCompleted: false, isLoggedInRange: false })
  const children: Record<string, ReturnType<typeof open>[]> = {
    house: [open('kitchen'), { ...open('bedroom'), isLoggedInRange: true }, open('bathroom')],
    bathroom: [open('sink'), { ...open('mirror'), isCompleted: true }],
  }
  const getVisibleChildren = (id: string) => children[id] ?? []

  it('moves a habit with no sub-habits alone', () => {
    expect(rescheduleMoveIds({ id: 'vitamin' }, getVisibleChildren)).toEqual(['vitamin'])
  })

  it('moves a parent with its open sub-habits of the day and leaves the done ones', () => {
    expect(rescheduleMoveIds({ id: 'house' }, getVisibleChildren).sort((left, right) => left.localeCompare(right))).toEqual(['bathroom', 'house', 'kitchen', 'sink'])
  })
})
