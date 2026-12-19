import { describe, expect, it } from 'vitest'
import * as shared from '../utils'
import { releaseHabitChoice, type HabitChosenField } from '../utils/suggestion-ownership'
import type { OnboardingSchedule } from '../utils/onboarding'

function exported<K extends 'keepOnboardingChoices' | 'markHabitChoice'>(name: K): (typeof shared)[K] {
  expect(shared[name], `the shared barrel exports ${name}`).toBeTypeOf('function')
  return shared[name]
}
const keepOnboardingChoices: typeof shared.keepOnboardingChoices = (proposed, held, ownership) => exported('keepOnboardingChoices')(proposed, held, ownership)
const markHabitChoice: typeof shared.markHabitChoice = (ownership, field) => exported('markHabitChoice')(ownership, field)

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

describe('releaseHabitChoice', () => {
  it('releases the named choice and keeps the others', () => {
    const chosen = markHabitChoice(markHabitChoice(untouched, 'emoji'), 'cadence')

    expect(releaseHabitChoice(chosen, 'emoji')).toEqual({ ...untouched, chose: { cadence: true } })
  })

  it('returns the same record when the field holds no choice', () => {
    expect(releaseHabitChoice(untouched, 'emoji')).toBe(untouched)
  })
})
