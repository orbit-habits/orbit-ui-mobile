import { describe, expect, it, vi } from 'vitest'
import { createUseSetTimeReminders, reminderAmountText, reminderOffsetMinutes, type SetTimeRemindersInput } from '../hooks/set-time-reminders-core'
import { createHookStateHarness } from '../test-support/hook-state'
import type { ScheduledReminderTime } from '../types/habit'
import { MAX_REMINDERS_PER_HABIT, MAX_SCHEDULED_REMINDERS } from '../validation/constants'

const clock = (time: string, when: ScheduledReminderTime['when'] = 'same_day'): ScheduledReminderTime => ({ when, time })
const FULL_OFFSETS = Array.from({ length: MAX_REMINDERS_PER_HABIT }, (_, index) => (MAX_REMINDERS_PER_HABIT - index) * 7)
const FULL_CLOCKS = Array.from({ length: MAX_SCHEDULED_REMINDERS }, (_, index) => clock(`1${index}:00`))

function openList(start: Partial<Pick<SetTimeRemindersInput, 'hasTime' | 'hideDayBefore' | 'offsets' | 'clocks'>> = {}) {
  const harness = createHookStateHarness()
  const useList = createUseSetTimeReminders({ useState: harness.useState })
  const held = { hasTime: true, hideDayBefore: false, offsets: [15, 0] as readonly number[], clocks: [] as readonly ScheduledReminderTime[], ...start }
  const onRefuse = vi.fn()
  const list = () => harness.render(() => useList({
    ...held, onRefuse,
    onOffsetsChange: (offsets) => { held.offsets = offsets },
    onClocksChange: (clocks) => { held.clocks = clocks },
  }))
  return { held, list, onRefuse, ids: () => list().reminders.map((reminder) => reminder.id) }
}

describe('the minutes of an offset', () => {
  it.each([['1,5', '1,5'], ['1.5', '1.5'], ['1,5,2', '1,5,2'], ['1.500', '1.500'], ['12', '12'], [',5', ',5'], ['2 h', '2'], ['', '']])('keeps the marks of "%s"', (typed, text) => {
    expect(reminderAmountText(typed)).toBe(text)
  })

  it.each([
    [45, 'min', 'before', 45], [3, 'hours', 'after', -180], [7, 'days', 'before', 10_080], [1439, 'min', 'after', -1439],
    [8, 'days', 'before', null], [1, 'days', 'after', null], [0, 'min', 'before', null], [1.5, 'hours', 'before', 90], [1.1, 'hours', 'after', -66], [0.3, 'min', 'before', null], [Number.NaN, 'min', 'before', null],
  ] as const)('reads %s %s %s as %s', (amount, unit, side, minutes) => {
    expect(reminderOffsetMinutes(amount, unit, side)).toBe(minutes)
  })
})

describe('the reminders at set times', () => {
  it('lists the time itself, then each offset before it, then each one after it, then the clock reminders', () => {
    const { ids, list } = openList({ offsets: [45, 0, -90], clocks: [clock('20:00'), clock('08:00', 'day_before')] })
    expect(ids()).toEqual(['0', '5', '10', '15', '30', '45', '60', '120', '360', '720', '1440', '-5', '-15', '-30', '-60', '-90', 'day_before@08:00', 'same_day@20:00'])
    expect(list().on).toEqual(['45', '0', '-90', 'same_day@20:00', 'day_before@08:00'])
  })

  it('turns an offset on and off and keeps the form in its order', () => {
    const { held, list } = openList()
    list().toggle('30')
    expect(held.offsets).toEqual([30, 15, 0])
    list().toggle('15')
    expect(held.offsets).toEqual([30, 0])
  })

  it('keeps a reminder that goes off in the list, so the next tap turns it on again', () => {
    const { held, list, ids } = openList({ offsets: [45, 0], clocks: [clock('20:00')] })
    list().toggle('45')
    list().toggle('same_day@20:00')
    expect([held.offsets, held.clocks]).toEqual([[0], []])
    expect(ids()).toEqual(expect.arrayContaining(['45', 'same_day@20:00']))
    list().toggle('45')
    list().toggle('same_day@20:00')
    expect([held.offsets, held.clocks]).toEqual([[45, 0], [clock('20:00')]])
  })

  it.each([
    ['offset', { offsets: [15] }, '15'], ['clock reminder', { offsets: [], clocks: [clock('20:00')] }, 'same_day@20:00'],
  ] as const)('keeps the last %s on and says why', (_, start, id) => {
    const { held, list } = openList(start)
    const before = [held.offsets, held.clocks]
    list().toggle(id)
    expect([held.offsets, held.clocks]).toEqual(before)
    expect(list().notice?.key).toBe('habits.form.reminderLastRequired')
  })

  it('takes no more reminders at the limit of a habit, and still turns one off', () => {
    const { held, list } = openList({ offsets: FULL_OFFSETS })
    expect(list()).toMatchObject({ canAddOffset: false, canAddClock: false, notice: { key: 'habits.form.relativeReminderMax', count: MAX_REMINDERS_PER_HABIT } })
    expect(new Set(list().reminders.filter((reminder) => !reminder.disabled).map((reminder) => reminder.id))).toEqual(new Set(FULL_OFFSETS.map(String)))
    list().toggle('0')
    expect(held.offsets).toHaveLength(MAX_REMINDERS_PER_HABIT)
    list().toggle(String(FULL_OFFSETS[0]))
    expect(held.offsets).toHaveLength(MAX_REMINDERS_PER_HABIT - 1)
    expect(list()).toMatchObject({ canAddOffset: true, canAddClock: true, notice: null })
  })

  it('takes no sixth clock reminder and still takes an offset', () => {
    const { list } = openList({ clocks: FULL_CLOCKS })
    expect(list()).toMatchObject({ canAddOffset: true, canAddClock: false, notice: { key: 'habits.form.scheduledReminderMax' } })
  })
})

describe('the two tools', () => {
  it('opens one tool at a time and closes it with a second tap', () => {
    const { list } = openList()
    expect(list().tool).toBeNull()
    list().pressTool('offset')
    list().pressTool('clock')
    expect(list().tool).toBe('clock')
    list().pressTool('clock')
    expect(list().tool).toBeNull()
  })

  it('adds an offset and closes', () => {
    const { held, list } = openList()
    list().pressTool('offset')
    expect(list().addOffset(3, 'hours', 'after')).toBe(true)
    expect(held.offsets).toEqual([15, 0, -180])
    expect(list().tool).toBeNull()
  })

  it('closes with no change when the offset is on already', () => {
    const { held, list, onRefuse } = openList()
    list().pressTool('offset')
    expect(list().addOffset(15, 'min', 'before')).toBe(true)
    expect(held.offsets).toEqual([15, 0])
    expect(list().tool).toBeNull()
    expect(onRefuse).not.toHaveBeenCalled()
  })

  it('refuses an offset out of the range and stays open', () => {
    const { held, list, onRefuse } = openList()
    list().pressTool('offset')
    expect(list().addOffset(8, 'days', 'before')).toBe(false)
    expect(onRefuse).toHaveBeenCalledExactlyOnceWith('habits.form.invalidRelativeReminder', { count: MAX_REMINDERS_PER_HABIT })
    expect(held.offsets).toEqual([15, 0])
    expect(list().tool).toBe('offset')
  })

  it.each([['20:00', 'habits.form.duplicateScheduledReminder'], ['25:00', 'habits.form.invalidScheduledReminderTime']])('refuses the clock time %s and stays open', (time, key) => {
    const { held, list, onRefuse } = openList({ clocks: [clock('20:00')] })
    list().pressTool('clock')
    expect(list().addClock('same_day', time)).toBe(false)
    expect(onRefuse.mock.calls.map(([refused]) => refused)).toEqual([key])
    expect(held.clocks).toEqual([clock('20:00')])
    expect(list().tool).toBe('clock')
  })
})

describe('the rules of the habit', () => {
  it('gives a habit with no time clock reminders only, and opens the clock tool while it has none', () => {
    const { held, list, ids } = openList({ hasTime: false })
    expect(ids()).toEqual([])
    expect(list()).toMatchObject({ on: [], tool: 'clock', notice: null })
    list().addClock('day_before', '20:00')
    expect(held).toMatchObject({ offsets: [15, 0], clocks: [clock('20:00', 'day_before')] })
    expect(ids()).toEqual(['day_before@20:00'])
    expect(list()).toMatchObject({ tool: null, notice: { key: 'habits.form.reminderLastRequired' } })
  })

  it('opens on the list when a habit with no time has a clock reminder', () => {
    expect(openList({ hasTime: false, clocks: [clock('20:00')] }).list().tool).toBeNull()
  })

  it('adds no day-before reminder to a task that is due today, and keeps the one that it holds until it goes off', () => {
    const { held, list, ids } = openList({ hideDayBefore: true, clocks: [clock('20:00', 'day_before')] })
    expect(ids()).toContain('day_before@20:00')
    list().addClock('day_before', '09:00')
    expect(held.clocks).toEqual([clock('20:00', 'day_before'), clock('09:00')])
    list().toggle('day_before@20:00')
    expect(ids()).not.toContain('day_before@20:00')
  })
})
