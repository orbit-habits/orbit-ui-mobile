import { describe, expect, it } from 'vitest'
import {
  describeSharedUpdateReminderRequestTests,
  makeHabitFormDataFixture as makeFormData,
} from '@orbit/shared/test-support/habit-request-builder-fixtures'
import { buildCreateHabitRequest, buildSubHabitRequest, buildUpdateHabitRequest } from '@orbit/shared/utils'

describe('mobile habit request builders', () => {
  describeSharedUpdateReminderRequestTests()

  it('builds create payloads with recurring fields, reminders, tags, goals, and sub-habits', () => {
    const data = makeFormData({
      description: 'Description',
      emoji: '🌱',
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      days: ['Monday', 'Wednesday'],
      dueTime: '09:00',
      dueEndTime: '10:00',
      reminderEnabled: true,
      checklistItems: [{ text: 'Step 1', isChecked: false }],
    })

    const result = buildCreateHabitRequest(data, [15, 30], ['tag-1'], ['goal-1'], ['Sub 1', '', 'Sub 2'])

    expect(result).toMatchObject({
      title: 'Test Habit',
      description: 'Description',
      emoji: '🌱',
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      days: ['Monday', 'Wednesday'],
      dueTime: '09:00',
      dueEndTime: '10:00',
      reminderEnabled: true,
      relativeReminders: [{ minutesBefore: 15 }, { minutesBefore: 30 }],
      tagIds: ['tag-1'],
      goalIds: ['goal-1'],
      subHabits: ['Sub 1', 'Sub 2'],
      checklistItems: [{ text: 'Step 1', isChecked: false }],
    })
  })

  it('builds general create payloads without schedule fields', () => {
    const result = buildCreateHabitRequest(makeFormData({ isGeneral: true }), [], [], [], [])
    expect(result.isGeneral).toBe(true)
    expect(result.frequencyUnit).toBeUndefined()
  })

  it('builds sub-habit payloads with schedule and tags', () => {
    const result = buildSubHabitRequest(
      makeFormData({ frequencyUnit: 'Day', frequencyQuantity: 2 }),
      [10],
      ['tag-1'],
    )

    expect(result).toMatchObject({
      title: 'Test Habit',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
      tagIds: ['tag-1'],
    })
  })

  it('builds emoji fields for sub-habit and update payloads', () => {
    expect(buildSubHabitRequest(makeFormData({ emoji: '💧' }), [], [])).toMatchObject({
      emoji: '💧',
    })
    expect(buildUpdateHabitRequest(makeFormData({ emoji: '📚' }), true, '', [], [])).toMatchObject({
      emoji: '📚',
    })
  })

  it('builds update payloads including clearEndDate and scheduled reminders', () => {
    const result = buildUpdateHabitRequest(
      makeFormData({
        frequencyUnit: 'Day',
        frequencyQuantity: 1,
        reminderEnabled: true,
        scheduledReminders: [{ when: 'same_day', time: '08:00' }],
      }),
      false,
      '2025-06-01',
      [],
      ['goal-1', 'goal-2'],
    )

    expect(result).toMatchObject({
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      clearEndDate: true,
      reminderEnabled: true,
      scheduledReminders: [{ when: 'same_day', time: '08:00' }],
      goalIds: ['goal-1', 'goal-2'],
    })
  })
})
