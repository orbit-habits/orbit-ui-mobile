import { describe, expect, it } from 'vitest'
import {
  buildCreateHabitRequest,
  buildRescheduleUpdateRequest,
  buildSubHabitRequest,
  buildUpdateHabitRequest,
  type HabitFormData,
} from '../utils/habit-request-builders'
import { buildEditHabitFormState } from '../utils/habit-form-state'
import { createMockHabit, createMockRescheduleSuggestion } from './factories'

function makeFormData(overrides: Partial<HabitFormData> = {}): HabitFormData {
  return {
    title: 'Read',
    description: '',
    emoji: '',
    isGeneral: false,
    isFlexible: false,
    frequencyUnit: null,
    frequencyQuantity: null,
    days: [],
    monthDays: [],
    dueDate: '2026-04-08',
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

describe('habit-request-builders', () => {
  it('explicitly clears a removed description on full Save', () => {
    const request = buildUpdateHabitRequest(makeFormData({ description: '' }), true, '', [], [])
    expect(request.description).toBe('')
  })

  it('sends an empty checklist after removing every item in edit mode', () => {
    const habit = createMockHabit({
      checklistItems: [{ text: 'Pick a book', isChecked: false }],
    })
    const editor = buildEditHabitFormState(habit)
    expect(editor.formValues.checklistItems).toEqual(habit.checklistItems)

    const request = buildUpdateHabitRequest(
      { ...editor.formValues, checklistItems: [] },
      editor.mode === 'oneTime',
      editor.originalEndDate,
      editor.reminderTimes,
      editor.selectedGoalIds,
    )

    expect(request.checklistItems).toEqual([])
  })

  it('clears removed timed offsets when saving selected untimed reminders', () => {
    const habit = createMockHabit({
      dueTime: '09:00',
      reminderEnabled: true,
      reminderTimes: [15],
      relativeReminders: [{ minutesBefore: 15 }],
    })
    const editor = buildEditHabitFormState(habit)
    const form = {
      ...editor.formValues,
      dueTime: '',
      scheduledReminders: [{ when: 'same_day' as const, time: '08:00' }],
    }
    const expectedReminders = [{ when: 'same_day', time: '08:00' }]

    for (const request of [
      buildCreateHabitRequest(form, [], [], [], []),
      buildUpdateHabitRequest(form, false, editor.originalEndDate, [], []),
      buildSubHabitRequest(form, [], []),
    ]) {
      expect(request.relativeReminders).toEqual([])
      expect(request.scheduledReminders).toEqual(expectedReminders)
    }
  })

  it('keeps fractional-second API times and their reminders through a title-only edit', () => {
    const habit = createMockHabit({
      dueTime: '21:00:00.1230000',
      dueEndTime: '22:00:00.1230000',
      reminderEnabled: true,
      reminderTimes: [15],
      relativeReminders: [{ minutesBefore: 15 }],
    })
    const editor = buildEditHabitFormState(habit)
    const form = { ...editor.formValues, title: 'Read before bed' }
    const request = buildUpdateHabitRequest(form, false, editor.originalEndDate, editor.reminderTimes, [])

    expect(request).toMatchObject({
      title: 'Read before bed',
      dueTime: '21:00',
      dueEndTime: '22:00',
      reminderEnabled: true,
      relativeReminders: [{ minutesBefore: 15 }],
    })
  })

  it('round-trips before, at, after, and day-before reminders in one request field', () => {
    const form = makeFormData({
      dueTime: '09:00',
      reminderEnabled: true,
      scheduledReminders: [{ when: 'day_before', time: '18:00' }],
    })
    const expected = [
      { minutesBefore: 15 },
      { minutesBefore: 0 },
      { minutesBefore: -30 },
      { when: 'day_before', time: '18:00' },
    ]
    const create = buildCreateHabitRequest(form, [15, 0, -30], [], [], [])
    const update = buildUpdateHabitRequest(form, true, '', [15, 0, -30], [])
    const subHabit = buildSubHabitRequest(form, [15, 0, -30], [])
    for (const request of [create, update, subHabit]) {
      expect(request.relativeReminders).toEqual(expected)
      expect(request).not.toHaveProperty('scheduledReminders')
      expect(request.reminderTimes).toEqual([])
    }
  })

  it('builds a flexible create request with due-time reminders', () => {
    const request = buildCreateHabitRequest(
      makeFormData({
        description: 'Daily reading',
        isFlexible: true,
        endDate: '2026-12-31',
        frequencyUnit: 'Week',
        frequencyQuantity: 3,
        intervalWeeks: 3,
        dueTime: '08:30',
        dueEndTime: '09:00',
        reminderEnabled: true,
        checklistItems: [{ text: 'Pick a book', isChecked: false }],
      }),
      [15, 30],
      ['tag-1'],
      ['goal-1'],
      ['Chapter 1', '', 'Chapter 2'],
    )

    expect(request).toEqual({
      title: 'Read',
      isBadHabit: false,
      description: 'Daily reading',
      endDate: '2026-12-31',
      startDate: '2026-04-08',
      isFlexible: true,
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      intervalWeeks: 3,
      dueTime: '08:30',
      dueEndTime: '09:00',
      reminderEnabled: true,
      reminderTimes: [],
      relativeReminders: [{ minutesBefore: 15 }, { minutesBefore: 30 }],
      checklistItems: [{ text: 'Pick a book', isChecked: false }],
      tagIds: ['tag-1'],
      goalIds: ['goal-1'],
      subHabits: ['Chapter 1', 'Chapter 2'],
    })
  })

  it('normalizes emoji fields in create, sub-habit, and update requests', () => {
    const data = makeFormData({ emoji: ' 🌱 ' })

    expect(buildCreateHabitRequest(data, [], [], [], [])).toMatchObject({
      emoji: '🌱',
    })
    expect(buildSubHabitRequest(data, [], [])).toMatchObject({
      emoji: '🌱',
    })
    expect(buildUpdateHabitRequest(data, true, '', [], [])).toMatchObject({
      emoji: '🌱',
    })
    expect(buildUpdateHabitRequest(makeFormData(), true, '', [], [])).toMatchObject({
      emoji: null,
    })
  })

  it('builds a recurring create request with scheduled reminders and weekly days', () => {
    const request = buildCreateHabitRequest(
      makeFormData({
        frequencyUnit: 'Week',
        frequencyQuantity: 2,
        days: ['Monday', 'Wednesday'],
        endDate: '2026-12-31',
        reminderEnabled: true,
        scheduledReminders: [{ when: 'same_day', time: '07:00' }],
      }),
      [],
      [],
      [],
      [],
    )

    expect(request).toEqual({
      title: 'Read',
      isBadHabit: false,
      startDate: '2026-04-08',
      frequencyUnit: 'Week',
      frequencyQuantity: 2,
      intervalWeeks: 1,
      days: ['Monday', 'Wednesday'],
      endDate: '2026-12-31',
      reminderEnabled: true,
      scheduledReminders: [{ when: 'same_day', time: '07:00' }],
      relativeReminders: [],
    })
  })

  it('preserves the default timed reminder pair for create requests', () => {
    const request = buildCreateHabitRequest(
      makeFormData({
        dueTime: '10:00',
        dueEndTime: '10:30',
        reminderEnabled: true,
      }),
      [0, 15],
      [],
      [],
      [],
    )

    expect(request).toEqual({
      title: 'Read',
      isBadHabit: false,
      dueDate: '2026-04-08',
      dueTime: '10:00',
      dueEndTime: '10:30',
      reminderEnabled: true,
      reminderTimes: [],
      relativeReminders: [{ minutesBefore: 0 }, { minutesBefore: 15 }],
    })
  })

  it('builds a general bad-habit create request without schedule fields', () => {
    const request = buildCreateHabitRequest(
      makeFormData({
        isGeneral: true,
        isBadHabit: true,
        slipAlertEnabled: true,
      }),
      [],
      [],
      [],
      [],
    )

    expect(request).toEqual({
      title: 'Read',
      isBadHabit: true,
      isGeneral: true,
      slipAlertEnabled: true,
    })
  })

  it('builds sub-habit requests for general and scheduled variants', () => {
    expect(buildSubHabitRequest(makeFormData({ isGeneral: true }), [], [])).toEqual({
      title: 'Read',
    })

    expect(
      buildSubHabitRequest(
        makeFormData({
          description: 'Warm up',
          frequencyUnit: 'Day',
          frequencyQuantity: 1,
          dueTime: '06:30',
          dueEndTime: '06:45',
          reminderEnabled: true,
          isBadHabit: true,
          slipAlertEnabled: true,
          checklistItems: [{ text: 'Stretch', isChecked: false }],
        }),
        [10],
        ['tag-2'],
      ),
    ).toEqual({
      title: 'Read',
      description: 'Warm up',
      dueDate: '2026-04-08',
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      intervalWeeks: 1,
      dueTime: '06:30',
      dueEndTime: '06:45',
      reminderEnabled: true,
      reminderTimes: [],
      relativeReminders: [{ minutesBefore: 10 }],
      isBadHabit: true,
      slipAlertEnabled: true,
      checklistItems: [{ text: 'Stretch', isChecked: false }],
      tagIds: ['tag-2'],
    })
  })

  it('builds update requests for cleared end dates and scheduled reminders', () => {
    const request = buildUpdateHabitRequest(
      makeFormData({
        description: 'Keep the streak alive',
        frequencyUnit: 'Day',
        frequencyQuantity: 1,
        reminderEnabled: true,
        scheduledReminders: [{ when: 'same_day', time: '21:00' }],
        slipAlertEnabled: true,
        checklistItems: [{ text: 'Reflect', isChecked: true }],
      }),
      false,
      '2026-05-01',
      [],
      ['goal-1', 'goal-2'],
    )

    expect(request).toEqual({
      title: 'Read',
      isBadHabit: false,
      isGeneral: false,
      isFlexible: false,
      emoji: null,
      description: 'Keep the streak alive',
      startDate: '2026-04-08',
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      intervalWeeks: 1,
      reminderEnabled: true,
      reminderTimes: [],
      scheduledReminders: [{ when: 'same_day', time: '21:00' }],
      relativeReminders: [],
      slipAlertEnabled: false,
      checklistItems: [{ text: 'Reflect', isChecked: true }],
      goalIds: ['goal-1', 'goal-2'],
      clearEndDate: true,
    })
  })

  it('sends a preserved biweekly detail interval on save', () => {
    const request = buildUpdateHabitRequest(
      makeFormData({ frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 2 }),
      false,
      '',
      [],
      [],
    )

    expect(request.intervalWeeks).toBe(2)
  })

  it('builds update requests with due-time reminders and leaves the scheduled store untouched', () => {
    const timedRequest = buildUpdateHabitRequest(
      makeFormData({
        dueTime: '10:00',
        dueEndTime: '10:30',
        reminderEnabled: true,
      }),
      true,
      '',
      [0],
      [],
    )

    expect(timedRequest).toEqual({
      description: '',
      title: 'Read',
      isBadHabit: false,
      isGeneral: false,
      isFlexible: false,
      emoji: null,
      dueDate: '2026-04-08',
      dueTime: '10:00',
      dueEndTime: '10:30',
      reminderEnabled: true,
      reminderTimes: [],
      relativeReminders: [{ minutesBefore: 0 }],
      slipAlertEnabled: false,
      checklistItems: [],
      goalIds: [],
    })
    expect(timedRequest).not.toHaveProperty('scheduledReminders')

    const disabledReminderRequest = buildUpdateHabitRequest(
      makeFormData({
        reminderEnabled: false,
      }),
      true,
      '',
      [],
      [],
    )

    expect(disabledReminderRequest).toEqual({
      description: '',
      title: 'Read',
      isBadHabit: false,
      isGeneral: false,
      isFlexible: false,
      emoji: null,
      dueDate: '2026-04-08',
      reminderEnabled: false,
      reminderTimes: [],
      scheduledReminders: [],
      relativeReminders: [],
      slipAlertEnabled: false,
      checklistItems: [],
      goalIds: [],
    })
  })

  it('clears due-time reminders when saving scheduled reminders in edit mode', () => {
    const request = buildUpdateHabitRequest(
      makeFormData({
        reminderEnabled: true,
        scheduledReminders: [{ when: 'day_before', time: '21:00' }],
      }),
      false,
      '',
      [0, 15],
      [],
    )

    expect(request).toEqual({
      title: 'Read',
      description: '',
      isBadHabit: false,
      isGeneral: false,
      isFlexible: false,
      emoji: null,
      startDate: '2026-04-08',
      frequencyUnit: undefined,
      frequencyQuantity: undefined,
      reminderEnabled: true,
      reminderTimes: [],
      scheduledReminders: [{ when: 'day_before', time: '21:00' }],
      relativeReminders: [],
      slipAlertEnabled: false,
      checklistItems: [],
      goalIds: [],
    })
  })

  it('preserves a due-timed habit\'s clock reminders in the relative request', () => {
    const request = buildUpdateHabitRequest(
      makeFormData({
        dueTime: '09:00',
        reminderEnabled: true,
        scheduledReminders: [{ when: 'same_day', time: '08:00' }],
      }),
      true,
      '',
      [15],
      [],
    )

    expect(request.dueTime).toBe('09:00')
    expect(request.relativeReminders).toEqual([
      { minutesBefore: 15 },
      { when: 'same_day', time: '08:00' },
    ])
    expect(request).not.toHaveProperty('scheduledReminders')
  })

  it('clears a due-timed habit\'s relative reminders when reminders are turned off', () => {
    const request = buildUpdateHabitRequest(
      makeFormData({
        dueTime: '09:00',
        reminderEnabled: false,
        scheduledReminders: [{ when: 'same_day', time: '08:00' }],
      }),
      true,
      '',
      [15],
      [],
    )

    expect(request.reminderEnabled).toBe(false)
    expect(request.relativeReminders).toEqual([])
    expect(request).not.toHaveProperty('scheduledReminders')
  })

  it('omits the scheduled store for a plain due-timed habit', () => {
    const request = buildUpdateHabitRequest(
      makeFormData({
        dueTime: '09:00',
        reminderEnabled: true,
      }),
      true,
      '',
      [15],
      [],
    )

    expect(request).not.toHaveProperty('scheduledReminders')
    expect(request.relativeReminders).toEqual([{ minutesBefore: 15 }])
  })
})

describe('buildRescheduleUpdateRequest', () => {
  it('overrides the schedule from a recurring suggestion and preserves identity fields', () => {
    const habit = createMockHabit({
      id: 'h1',
      title: 'Evening run',
      description: 'A jog',
      emoji: '🏃',
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      dueDate: '2026-01-01',
    })
    const suggestion = createMockRescheduleSuggestion({
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
      dueDate: '2026-02-10',
      dueTime: null,
      days: [],
    })

    const request = buildRescheduleUpdateRequest(habit, suggestion)

    expect(request).toEqual({
      title: 'Evening run',
      isBadHabit: false,
      emoji: '🏃',
      description: 'A jog',
      dueDate: '2026-02-10',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
    })
  })

  it.each([
    ['18:00', '19:00'],
    ['07:15', '08:15'],
    ['23:30', undefined],
  ])('keeps the duration of a habit of 08:00 to 09:00 that moves to %s', (dueTime, dueEndTime) => {
    const habit = createMockHabit({ dueTime: '08:00', dueEndTime: '09:00' })
    const request = buildRescheduleUpdateRequest(habit, createMockRescheduleSuggestion({ dueTime }))
    expect(request.dueTime).toBe(dueTime)
    expect(request.dueEndTime).toBe(dueEndTime)
  })

  it('keeps a one-time suggestion one-time (no cadence fields)', () => {
    const habit = createMockHabit({ title: 'Renew passport', frequencyUnit: null, frequencyQuantity: null })
    const suggestion = createMockRescheduleSuggestion({
      frequencyUnit: null,
      frequencyQuantity: null,
      dueDate: '2026-03-01',
    })

    const request = buildRescheduleUpdateRequest(habit, suggestion)

    expect(request.dueDate).toBe('2026-03-01')
    expect(request.frequencyUnit).toBeUndefined()
    expect(request.frequencyQuantity).toBeUndefined()
    expect(request.days).toBeUndefined()
  })

  it('applies suggested days only for a daily-one cadence', () => {
    const habit = createMockHabit({ title: 'Stretch' })
    const suggestion = createMockRescheduleSuggestion({
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      days: ['Monday', 'Thursday'],
      dueDate: '2026-02-02',
    })

    const request = buildRescheduleUpdateRequest(habit, suggestion)

    expect(request.days).toEqual(['Monday', 'Thursday'])
  })

  it('overrides the due time when the suggestion provides one and moves the end time with it', () => {
    const habit = createMockHabit({ dueTime: '06:00:00', dueEndTime: '07:00:00' })
    const suggestion = createMockRescheduleSuggestion({ dueTime: '18:00:00' })

    const request = buildRescheduleUpdateRequest(habit, suggestion)

    expect(request.dueTime).toBe('18:00:00')
    expect(request.dueEndTime).toBe('19:00')
  })

  it('preserves the habit due time and end time when the suggestion has none', () => {
    const habit = createMockHabit({ dueTime: '06:00:00', dueEndTime: '07:00:00' })
    const suggestion = createMockRescheduleSuggestion({ dueTime: null })

    const request = buildRescheduleUpdateRequest(habit, suggestion)

    expect(request.dueTime).toBe('06:00:00')
    expect(request.dueEndTime).toBe('07:00:00')
  })
})


describe('repeat reminder requests', () => {
  const repeatReminder = { intervalMinutes: 480, activeStart: '20:00', activeEnd: '06:00', startAtUtc: '2026-10-28T20:00:00Z' }
  it.each([false, true])('replaces other reminder stores, including General=%s', (isGeneral) => {
    const form = { ...makeFormData({ isGeneral, frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '09:00', reminderEnabled: true, scheduledReminders: [{ when: 'same_day', time: '10:00' }] }), repeatReminder }
    for (const request of [buildCreateHabitRequest(form, [15], [], [], []), buildUpdateHabitRequest(form, false, '', [15], [])]) {
      expect(request).toMatchObject({ repeatReminder, reminderEnabled: true, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
    }
  })
  it('explicitly clears repeat when switching back to other reminders', () => {
    expect(buildUpdateHabitRequest({ ...makeFormData(), repeatReminder: null }, true, '', [], [])).toMatchObject({ clearRepeatReminder: true })
  })
})


it.each(['create', 'sub-habit', 'update'] as const)('preserves the daily time window when %s replaces the reminder stores', (operation) => {
  const repeatReminder = { intervalMinutes: 30 }
  const form = makeFormData({ frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '09:00', dueEndTime: '10:00', reminderEnabled: true, repeatReminder, scheduledReminders: [{ when: 'same_day', time: '08:00' }] })
  const request = operation === 'create' ? buildCreateHabitRequest(form, [15], [], [], []) : operation === 'sub-habit' ? buildSubHabitRequest(form, [15], []) : buildUpdateHabitRequest(form, false, '', [15], [])
  expect(request).toMatchObject({ dueTime: '09:00', dueEndTime: '10:00', repeatReminder, reminderEnabled: true, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
})
