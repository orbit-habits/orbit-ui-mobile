import { describe, expect, it } from 'vitest'
import { keepOnboardingChoices, markHabitChoice, type HabitChosenField } from '../utils/suggestion-ownership'
import type { OnboardingSchedule } from '../utils/onboarding'

const held: OnboardingSchedule = { frequencyUnit: 'Week', frequencyQuantity: 2, intervalWeeks: 1, days: [], isGeneral: false, isFlexible: true, dueTime: '09:00' }
const proposed: OnboardingSchedule = { frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 1, days: ['Friday'], isGeneral: false, isFlexible: false, dueTime: '07:00' }
const untouched = { cadence: false, dueTime: false }

describe('keepOnboardingChoices', () => {
  it.each<[string, HabitChosenField[], OnboardingSchedule]>([
    ['nothing', [], proposed],
    ['the repeat', ['cadence'], { ...held, dueTime: '07:00' }],
    ['the time', ['dueTime'], { ...proposed, dueTime: '09:00' }],
    ['the repeat and the time', ['cadence', 'dueTime'], held],
    ['the emoji', ['emoji'], proposed],
  ])('keeps what the person chose: %s', (_name, fields, expected) => {
    expect(keepOnboardingChoices(proposed, held, fields.reduce(markHabitChoice, untouched))).toEqual(expected)
  })
})
