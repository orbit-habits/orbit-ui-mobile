import { describe, expect, it } from 'vitest'
import { endDateAfterMonths, endDateBase, endTimeAfter, habitEndDateChoice, habitLengthChoice, habitReminderChange, invalidHabitText } from '../utils/habit-flow-choices'
import { MAX_HABIT_DESCRIPTION_LENGTH } from '../validation/constants'

describe('the length of a habit', () => {
  it('gives no end for a length that passes midnight', () => {
    expect(endTimeAfter('23:30', 15)).toBe('23:45')
    expect(endTimeAfter('23:30', 30)).toBeNull()
    expect(endTimeAfter('23:59', 30)).toBeNull()
    expect(endTimeAfter('', 30)).toBeNull()
  })

  it('names the length only when the end is exactly that length away', () => {
    expect(habitLengthChoice('18:00', '18:30', false)).toBe('30')
    expect(habitLengthChoice('23:30', '23:59', false)).toBe('time')
    expect(habitLengthChoice('18:00', '', false)).toBe('none')
    expect(habitLengthChoice('18:00', '18:30', true)).toBe('time')
  })
})

describe('the end date of a habit', () => {
  it('counts the months from the start when the start is later than today', () => {
    expect(endDateBase('2026-12-24', '2027-02-28')).toBe('2027-02-28')
    expect(endDateBase('2026-12-24', '2026-01-01')).toBe('2026-12-24')
    expect(endDateBase('2026-12-24', '')).toBe('2026-12-24')
    expect(endDateBase(null, '2027-02-28')).toBeNull()
  })

  it('keeps the last day of a short month', () => {
    expect(endDateAfterMonths('2026-12-31', 1)).toBe('2027-01-31')
    expect(endDateAfterMonths('2027-01-31', 1)).toBe('2027-02-28')
  })

  it('names the answer that the end date holds', () => {
    expect(habitEndDateChoice('', '2026-12-24', false)).toBe('none')
    expect(habitEndDateChoice('', '2026-12-24', true)).toBe('day')
    expect(habitEndDateChoice('2027-01-24', '2026-12-24', false)).toBe('1')
    expect(habitEndDateChoice('2027-03-24', '2026-12-24', false)).toBe('3')
    expect(habitEndDateChoice('2027-03-25', '2026-12-24', false)).toBe('day')
  })
})

describe('a press on a quick reminder', () => {
  it('replaces a repeat', () => {
    expect(habitReminderChange([], 5, { repeatReminder: { intervalMinutes: 30 }, scheduledReminders: [] })).toEqual({ times: [5], enabled: true, dropsRepeat: true })
  })

  it('keeps the reminder on while a clock reminder remains', () => {
    expect(habitReminderChange([5], 5, { scheduledReminders: [{ when: 'same_day', time: '09:00' }] })).toEqual({ times: [], enabled: true, dropsRepeat: false })
    expect(habitReminderChange([5], 5, { scheduledReminders: [] })).toEqual({ times: [], enabled: false, dropsRepeat: false })
  })

  it('adds a time in the order of the clock', () => {
    expect(habitReminderChange([15], 0, {})).toEqual({ times: [0, 15], enabled: true, dropsRepeat: false })
  })
})

describe('the first text that a save refuses', () => {
  it('names an empty title, then a description that is too long', () => {
    expect(invalidHabitText({ itemType: 'habit', title: '  ' })).toEqual({ field: 'title', key: 'habits.form.titleRequired' })
    expect(invalidHabitText({ itemType: 'habit', title: 'Read', description: 'a'.repeat(MAX_HABIT_DESCRIPTION_LENGTH + 1) })?.field).toBe('description')
    expect(invalidHabitText({ itemType: 'habit', title: 'Read' })).toBeNull()
  })
})
