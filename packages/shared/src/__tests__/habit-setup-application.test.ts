import { describe, expect, it, vi } from 'vitest'
import type { HabitSetupSuggestion } from '../types/habit'
import type { SuggestionForm } from '../utils/apply-suggestion'
import { createHabitSetupApplication, type HabitPhraseFormOwnership } from '../utils/habit-form-helpers'
import { markHabitChoice } from '../utils/suggestion-ownership'

const schedule: HabitSetupSuggestion = {
  emoji: null, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false,
  flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [], isComplete: false,
}
const lists = { ...schedule, subHabits: ['Open the book'], checklistItems: ['Bookmark'] }

function setup() {
  const values: Record<string, unknown> = { itemType: 'habit', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], checklistItems: [] }
  const person = { current: true, ownership: { cadence: false, dueTime: false } as HabitPhraseFormOwnership, subHabits: [] as { value: string }[] }
  const opened: { dueTime?: string } = { dueTime: '' }
  const notices = { showError: vi.fn(), showSuccess: vi.fn(), showInfo: vi.fn() }
  const create = () => createHabitSetupApplication({
    isCurrent: () => person.current,
    schedule: {
      form: { getValues: (field: string) => values[field], setValue: (field: string, value: unknown) => { values[field] = value }, formState: { defaultValues: opened } } as unknown as SuggestionForm & { formState: { defaultValues: typeof opened } },
      isFlexible: false, isRecurring: true, isOneTime: false, setFlexible: vi.fn(), setRecurring: vi.fn(), setOneTime: vi.fn(),
    },
    getOwnership: () => person.ownership,
    subHabits: { read: () => person.subHabits, replace: (entries) => { person.subHabits = entries }, create: (value) => ({ value }) },
    translate: (key) => key,
    ...notices,
  })
  return { application: create(), create, values, opened, person, ...notices }
}

describe('createHabitSetupApplication', () => {
  it('writes the schedule with the first answer and the lists with the second', () => {
    const { application, values, person, showSuccess } = setup()
    application.applySchedule(schedule)
    expect([values.dueTime, values.checklistItems, person.subHabits]).toEqual(['07:00', [], []])

    expect(application.finish(lists)).toEqual({ setup: true, checklist: true, subHabits: true, checklistItems: 1, subHabitItems: 1 })
    expect(person.subHabits).toEqual([{ value: 'Open the book' }])
    expect(showSuccess).toHaveBeenCalledWith('habits.form.aiSuggestApplied')
  })

  it.each([
    ['applied a schedule', schedule],
    ['changed nothing', { ...schedule, dueTime: null }],
  ])('reports failed lists after a first answer that %s', (_case, first) => {
    const { application, showError, showSuccess, showInfo } = setup()
    application.applySchedule(first)
    application.finish({ ...first, detailsFailed: true })
    expect(showError).toHaveBeenCalledWith('habits.form.aiSuggestError')
    expect([showSuccess.mock.calls, showInfo.mock.calls]).toEqual([[], []])
  })

  it('reports a whole answer that changes nothing', () => {
    const { application, showInfo } = setup()
    application.finish({ ...schedule, dueTime: null })
    expect(showInfo).toHaveBeenCalledWith('habits.form.aiSuggestEmpty')
  })

  it('replaces a time that an earlier answer wrote', () => {
    const { application, create, values } = setup()
    application.finish(schedule)
    create().finish({ ...schedule, dueTime: '21:00' })
    expect(values.dueTime).toBe('21:00')
  })

  it('keeps a time read from the typed phrase', () => {
    const { application, values, person } = setup()
    values.dueTime = '09:00'
    person.ownership = { cadence: false, dueTime: true }
    application.finish(schedule)
    expect(values.dueTime).toBe('09:00')
  })

  it('keeps the time the form opened with and proposes the rest', () => {
    const { application, values, opened } = setup()
    values.dueTime = opened.dueTime = '08:00'
    application.applySchedule({ ...schedule, emoji: '📚' })

    expect(application.finish({ ...schedule, emoji: '📚' })?.setup).toBe(true)
    expect([values.dueTime, values.emoji]).toEqual(['08:00', '📚'])
  })

  it('writes nothing over a repeat, time and emoji the person chose before the first answer', () => {
    const { application, values, person } = setup()
    Object.assign(values, { frequencyUnit: 'Week', frequencyQuantity: 2, dueTime: '09:00', emoji: '🏃' })
    person.ownership = (['cadence', 'dueTime', 'emoji'] as const).reduce(markHabitChoice, person.ownership)
    application.applySchedule({ ...schedule, emoji: '📚' })
    expect(values).toMatchObject({ frequencyUnit: 'Week', frequencyQuantity: 2, dueTime: '09:00', emoji: '🏃' })
  })

  it('keeps every field the person changed between the two answers', () => {
    const { application, values, person } = setup()
    application.applySchedule(schedule)
    values.dueTime = '09:00'
    values.checklistItems = [{ text: 'Mine', isChecked: false }]
    person.subHabits = [{ value: 'Mine' }]
    person.ownership = markHabitChoice(person.ownership, 'dueTime')

    expect(application.finish(lists)).toEqual({ setup: false, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 })
    expect([values.dueTime, values.checklistItems, person.subHabits]).toEqual(['09:00', [{ text: 'Mine', isChecked: false }], [{ value: 'Mine' }]])
  })

  it.each(['first', 'second'])('drops the %s answer of a stale title and all after it', (stale) => {
    const { application, values, person, showSuccess } = setup()
    person.current = stale !== 'first'
    application.applySchedule(schedule)
    person.current = false
    expect(application.finish(lists)).toBeNull()
    expect(values.dueTime).toBe(stale === 'first' ? undefined : '07:00')
    expect([values.checklistItems, person.subHabits, showSuccess.mock.calls]).toEqual([[], [], []])
  })
})
