import { expect, it } from 'vitest'
import { createMockHabit } from '../__tests__/factories'
import { buildEditHabitFormState, buildUpdateHabitRequest, type HabitFormData } from '../utils'

export function makeHabitFormDataFixture(overrides: Partial<HabitFormData> = {}): HabitFormData {
  return {
    title: 'Test Habit',
    description: '',
    emoji: '',
    isGeneral: false,
    isFlexible: false,
    frequencyUnit: null,
    frequencyQuantity: null,
    days: [],
    monthDays: [],
    dueDate: '2025-06-15',
    dueTime: '',
    dueEndTime: '',
    endDate: '',
    isBadHabit: false,
    slipAlertEnabled: false,
    reminderEnabled: false,
    scheduledReminders: [],
    checklistItems: [],
    ...overrides,
  }
}

export function describeSharedUpdateReminderRequestTests(): void {
  it('clears removed timed offsets when saving selected untimed reminders', () => {
    const habit = createMockHabit({
      dueTime: '09:00',
      reminderEnabled: true,
      reminderTimes: [15],
      relativeReminders: [{ minutesBefore: 15 }],
    })
    const editor = buildEditHabitFormState(habit)
    const selectedReminders = [{ when: 'same_day' as const, time: '08:00' }]
    const request = buildUpdateHabitRequest(
      { ...editor.formValues, dueTime: '', scheduledReminders: selectedReminders },
      false,
      editor.originalEndDate,
      [],
      [],
    )

    expect(request.relativeReminders).toEqual([])
    expect(request.scheduledReminders).toEqual(selectedReminders)
  })

  it('clears a removed legacy offset while retaining the edited timed reminders', () => {
    const habit = createMockHabit({
      dueTime: '09:00',
      reminderEnabled: true,
      reminderTimes: [15],
      relativeReminders: [{ when: 'day_before', time: '18:00' }],
    })
    const editor = buildEditHabitFormState(habit)
    expect(editor.reminderTimes).toEqual([15])

    const remainingOffsets = editor.reminderTimes.filter((offset) => offset !== 15)
    const request = buildUpdateHabitRequest(editor.formValues, false, editor.originalEndDate, remainingOffsets, [])

    expect(request.reminderTimes).toEqual([])
    expect(request.relativeReminders).toEqual([{ when: 'day_before', time: '18:00' }])
    expect(request).not.toHaveProperty('scheduledReminders')
  })
}
