import { describe, expect, it, vi } from 'vitest'
import {
  applySuggestionChecklist,
  applySuggestionSchedule,
  selectSuggestedSubHabitTitles,
  type SuggestionForm,
  type SuggestionScheduleTarget,
} from '../utils/apply-suggestion'
import type { HabitFormSuggestionPatch } from '../utils/habit-form-helpers'
import { MAX_CHECKLIST_ITEMS } from '../validation'

function patchWith(overrides: Partial<HabitFormSuggestionPatch>): HabitFormSuggestionPatch {
  return {
    mode: 'recurring',
    frequencyUnit: 'Week',
    frequencyQuantity: 1,
    days: ['Monday'],
    dueTime: null,
    emoji: null,
    subHabitTitles: [],
    checklistItems: [],
    ...overrides,
  }
}

function targetWith(
  values: Record<string, unknown>,
  mode: 'oneTime' | 'recurring' | 'flexible',
) {
  const target = {
    form: {
      getValues: (field: string) => values[field],
      setValue: vi.fn((field: string, value: unknown) => { values[field] = value }),
    },
    isOneTime: mode === 'oneTime',
    isRecurring: mode === 'recurring',
    isFlexible: mode === 'flexible',
    setFlexible: vi.fn(),
    setRecurring: vi.fn(),
    setOneTime: vi.fn(),
  }
  return { ...target, asTarget: target as unknown as SuggestionScheduleTarget }
}

describe('applySuggestionChecklist', () => {
  it('proposes only sub-habit titles that fit after existing user values', () => {
    const existingValues = Array.from({ length: 19 }, (_, index) => `Existing ${index}`)

    expect(selectSuggestedSubHabitTitles(existingValues, ['First', 'Second'])).toEqual(['First'])
    expect(selectSuggestedSubHabitTitles([...existingValues, 'Existing 19'], ['First'])).toEqual([])
  })

  it('caps an Astra checklist proposal at the shared limit', () => {
    const existing = Array.from({ length: 49 }, (_, index) => ({ text: `Item ${index}`, isChecked: false }))
    const setValue = vi.fn()
    const form = { getValues: () => existing, setValue } as unknown as SuggestionForm

    expect(applySuggestionChecklist({ mode: 'oneTime', frequencyUnit: null, frequencyQuantity: null, days: [], dueTime: null, emoji: null, subHabitTitles: [], checklistItems: [{ text: 'One', isChecked: false }, { text: 'Two', isChecked: false }] }, form)).toBe(1)
    expect(setValue.mock.calls[0]?.[1]).toHaveLength(50)
  })

  it('reports a setup proposal only when Astra changes a form value', () => {
    const setValue = vi.fn()
    const target = {
      form: {
        getValues: (field: string) => ({
          emoji: '🏊',
          frequencyUnit: 'Week',
          frequencyQuantity: 3,
          days: [],
          dueTime: '07:00',
        })[field],
        setValue,
      },
      isOneTime: false,
      isRecurring: false,
      isFlexible: true,
      isGeneral: false,
      setFlexible: vi.fn(),
      setRecurring: vi.fn(),
      setOneTime: vi.fn(),
    } as unknown as SuggestionScheduleTarget
    const patch = {
      mode: 'flexible' as const,
      frequencyUnit: 'Week' as const,
      frequencyQuantity: 3,
      days: [],
      dueTime: '07:00',
      emoji: '🏊',
      subHabitTitles: [],
      checklistItems: [],
    }

    expect(applySuggestionSchedule(patch, target)).toBe(false)
    expect(applySuggestionSchedule({ ...patch, dueTime: '08:00' }, target)).toBe(true)
  })

  it('clears a prefilled end time when Astra replaces the exact time', () => {
    const values: Record<string, unknown> = {
      emoji: '',
      days: [],
      dueTime: '08:00',
      dueEndTime: '09:00',
    }
    const target = {
      form: {
        getValues: (field: string) => values[field],
        setValue: vi.fn((field: string, value: unknown) => { values[field] = value }),
      },
      isOneTime: true,
      isRecurring: false,
      isFlexible: false,
      setFlexible: vi.fn(),
      setRecurring: vi.fn(),
      setOneTime: vi.fn(),
    } as unknown as SuggestionScheduleTarget

    expect(applySuggestionSchedule({
      mode: 'oneTime',
      frequencyUnit: null,
      frequencyQuantity: null,
      days: [],
      dueTime: '10:00',
      emoji: null,
      subHabitTitles: [],
      checklistItems: [],
    }, target)).toBe(true)
    expect(values).toMatchObject({ dueTime: '10:00', dueEndTime: '' })
  })

  it('moves a recurring form to one-time only when Astra changes its mode', () => {
    const setOneTime = vi.fn()
    const target = {
      form: { getValues: () => null, setValue: vi.fn() },
      isOneTime: false,
      isRecurring: true,
      isFlexible: false,
      setFlexible: vi.fn(),
      setRecurring: vi.fn(),
      setOneTime,
    } as unknown as SuggestionScheduleTarget
    const patch = {
      mode: 'oneTime' as const,
      frequencyUnit: null,
      frequencyQuantity: null,
      days: [],
      dueTime: null,
      emoji: null,
      subHabitTitles: [],
      checklistItems: [],
    }

    expect(applySuggestionSchedule(patch, target)).toBe(true)
    expect(setOneTime).toHaveBeenCalledOnce()

    const alreadyOneTime = { ...target, isOneTime: true, isRecurring: false, setOneTime: vi.fn() }
    expect(applySuggestionSchedule(patch, alreadyOneTime)).toBe(false)
    expect(alreadyOneTime.setOneTime).not.toHaveBeenCalled()
  })
})

describe('applySuggestionSchedule', () => {
  it('moves a one-time form to a recurring schedule with its weekdays', () => {
    const values: Record<string, unknown> = {}
    const target = targetWith(values, 'oneTime')

    expect(applySuggestionSchedule(patchWith({}), target.asTarget)).toBe(true)
    expect(target.setRecurring).toHaveBeenCalledOnce()
    expect(values).toEqual({ frequencyUnit: 'Week', frequencyQuantity: 1, days: ['Monday'] })
  })

  it('moves a one-time form to a flexible schedule with no weekdays', () => {
    const values: Record<string, unknown> = {}
    const target = targetWith(values, 'oneTime')

    expect(applySuggestionSchedule(patchWith({ mode: 'flexible', frequencyQuantity: 2 }), target.asTarget)).toBe(true)
    expect(target.setFlexible).toHaveBeenCalledOnce()
    expect(values).toEqual({ frequencyUnit: 'Week', frequencyQuantity: 2 })
  })

  it('reports no change when the recurring form already holds the proposal', () => {
    const target = targetWith({ frequencyUnit: 'Week', frequencyQuantity: 1, days: ['Monday'] }, 'recurring')

    expect(applySuggestionSchedule(patchWith({}), target.asTarget)).toBe(false)
    expect(target.form.setValue).not.toHaveBeenCalled()
  })

  it.each([
    ['a task', { itemType: 'task' }, patchWith({})],
    ['a habit against a one-time proposal', { itemType: 'habit' }, patchWith({ mode: 'oneTime' })],
    ['a general habit', { isGeneral: true }, patchWith({})],
  ])('keeps the schedule of %s', (_name, values, patch) => {
    const target = targetWith({ ...values }, 'recurring')

    expect(applySuggestionSchedule(patch, target.asTarget)).toBe(false)
    expect(target.form.setValue).not.toHaveBeenCalled()
    expect(target.setOneTime).not.toHaveBeenCalled()
  })
})

describe('applySuggestionSchedule against a choice of the person', () => {
  const held = { emoji: '🏃', frequencyUnit: 'Week', frequencyQuantity: 2, days: [], dueTime: '07:00', dueEndTime: '08:00' }
  const patch = patchWith({ frequencyUnit: 'Day', days: ['Monday'], emoji: '📚', dueTime: '09:00' })
  const proposed = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: ['Monday'], dueTime: '09:00', dueEndTime: '' }

  it.each([
    ['nothing', undefined, proposed],
    ['the schedule', { cadence: true }, { ...proposed, frequencyUnit: 'Week', frequencyQuantity: 2, days: [] }],
    ['the time', { dueTime: true }, { ...proposed, dueTime: '07:00', dueEndTime: '08:00' }],
    ['the emoji', { emoji: true }, { ...proposed, emoji: '🏃' }],
    ['every field', { cadence: true, dueTime: true, emoji: true }, held],
  ] as const)('keeps the held value when the person chose %s', (_name, chose, expected) => {
    const values: Record<string, unknown> = { ...held }
    const target = targetWith(values, 'flexible')

    expect(applySuggestionSchedule(patch, target.asTarget, { cadence: false, dueTime: false, chose })).toBe(expected !== held)
    expect(values).toEqual(expected)
    expect(target.setRecurring).toHaveBeenCalledTimes(chose && 'cadence' in chose ? 0 : 1)
  })
})

describe('applySuggestionChecklist limits', () => {
  const item = { text: 'One', isChecked: false }

  it.each([
    ['the proposal holds no item', [], [], 0],
    ['the checklist is full', Array.from({ length: MAX_CHECKLIST_ITEMS }, () => item), [item], 0],
    ['the form holds no checklist', undefined, [item], 1],
  ])('counts the added items when %s', (_name, existing, proposed, added) => {
    const values: Record<string, unknown> = { checklistItems: existing }
    const target = targetWith(values, 'oneTime')

    expect(applySuggestionChecklist(patchWith({ checklistItems: proposed }), target.asTarget.form)).toBe(added)
    expect(target.form.setValue).toHaveBeenCalledTimes(added)
  })
})
