import { createGoalRequestSchema } from '../types/goal'
import { describe, expect, it } from 'vitest'
import {
  MAX_GOAL_TITLE_LENGTH,
  MAX_GOAL_UNIT_LENGTH,
} from '../validation/constants'
import {
  goalFormSchema,
  validateGoalForm,
  validateGoalProgressValue,
} from '../validation/goal-form'
import {
  buildGoalTitle,
  getFirstGoalDraftFieldError,
  getGoalDraftFieldErrorKeys,
  isGoalDeadlinePast,
  isStreakGoal,
  parseGoalTargetValue,
  validateGoalProgressInput,
} from '../utils/goal-form'

describe('goal form utils', () => {
  it('parses goal target values', () => {
    expect(parseGoalTargetValue('')).toBeNull()
    expect(parseGoalTargetValue(' 12.5 ')).toBe(12.5)
    expect(parseGoalTargetValue('abc')).toBeNull()
  })

  it('builds a goal title from description or fallback fields', () => {
    expect(buildGoalTitle('Read daily', 10, 'pages')).toBe('Read daily')
    expect(buildGoalTitle('  ', '10', 'pages')).toBe('10 pages')
  })

  it('detects deadline ordering using ISO dates', () => {
    expect(isGoalDeadlinePast('2025-01-01', '2025-01-02')).toBe(true)
    expect(isGoalDeadlinePast('2025-01-02', '2025-01-02')).toBe(false)
  })

  it('tells a streak goal from a standard one', () => {
    expect(isStreakGoal('Streak')).toBe(true)
    expect(isStreakGoal('Standard')).toBe(false)
  })

  it('returns every invalid draft field without making a usable fallback description required', () => {
    expect(getGoalDraftFieldErrorKeys('', '', '')).toEqual({
      targetValue: 'goals.form.targetValueRequired',
      unit: 'goals.form.unitRequired',
    })
    expect(getGoalDraftFieldErrorKeys('', '5', 'days')).toEqual({})
    expect(getGoalDraftFieldErrorKeys('x'.repeat(MAX_GOAL_TITLE_LENGTH + 1), '5', 'days')).toEqual({
      description: 'goals.form.titleTooLong',
    })
    expect(getGoalDraftFieldErrorKeys('', '1'.repeat(MAX_GOAL_TITLE_LENGTH + 1), 'days')).toEqual({
      targetValue: 'goals.form.titleTooLong',
    })
  })

  it('returns the first draft error in field order', () => {
    expect(getFirstGoalDraftFieldError({
      targetValue: 'goals.form.targetValueRequired',
      unit: 'goals.form.unitRequired',
    })).toEqual({
      field: 'targetValue',
      key: 'goals.form.targetValueRequired',
    })
    expect(getFirstGoalDraftFieldError({})).toBeNull()
  })
})

describe('goal form validation', () => {
  it('applies defaults and trims schema input', () => {
    expect(
      goalFormSchema.parse({
        title: '  Read daily  ',
      }),
    ).toMatchObject({
      title: 'Read daily',
      description: '',
      unit: '',
      deadline: '',
      habitIds: [],
      type: 'Standard',
    })
  })

  it('returns specific validation keys for goal form errors', () => {
    expect(validateGoalForm('', 1, 'pages')).toBe('goals.form.titleRequired')
    expect(validateGoalForm('x'.repeat(MAX_GOAL_TITLE_LENGTH + 1), 1, 'pages')).toBe(
      'goals.form.titleTooLong',
    )
    expect(validateGoalForm('Read daily', 0, 'pages')).toBe('goals.form.targetValueRequired')
    expect(validateGoalForm('Read daily', 2, '')).toBe('goals.form.unitRequired')
    expect(validateGoalForm('Read daily', 2, 'x'.repeat(MAX_GOAL_UNIT_LENGTH + 1))).toBe(
      'goals.form.unitTooLong',
    )
    expect(validateGoalForm('Read daily', 2, 'pages')).toBeNull()
  })

  it('validates progress values from numbers and string input', () => {
    expect(validateGoalProgressValue(undefined)).toBe('goals.form.progressValueInvalid')
    expect(validateGoalProgressValue(Number.NaN)).toBe('goals.form.progressValueInvalid')
    expect(validateGoalProgressValue(-1)).toBe('goals.form.progressValueInvalid')
    expect(validateGoalProgressValue(0)).toBeNull()

    expect(validateGoalProgressInput('')).toBe('goals.form.progressValueInvalid')
    expect(validateGoalProgressInput('abc')).toBe('goals.form.progressValueInvalid')
    expect(validateGoalProgressInput(' 12.5 ')).toBeNull()
    expect(validateGoalProgressInput(3)).toBeNull()
    expect(validateGoalProgressInput(null)).toBe('goals.form.progressValueInvalid')
  })
})


describe('create goal contract', () => {
  it('preserves optional linked habit IDs and accepts clients without them', () => {
    const request = { title: 'Read every day', targetValue: 12, unit: 'books' }
    expect(createGoalRequestSchema.parse(request)).toEqual(request)
    expect(createGoalRequestSchema.parse({ ...request, habitIds: ['11111111-1111-4111-8111-111111111111'] }).habitIds).toEqual(['11111111-1111-4111-8111-111111111111'])
    expect(createGoalRequestSchema.parse({ ...request, habitIds: [] }).habitIds).toEqual([])
    expect(createGoalRequestSchema.safeParse({ ...request, habitIds: 'habit-reading' }).success).toBe(false)
    expect(createGoalRequestSchema.safeParse({ ...request, habitIds: ['habit-reading'] }).success).toBe(false)
    expect(createGoalRequestSchema.safeParse({ ...request, habitIds: [12] }).success).toBe(false)
  })
})
