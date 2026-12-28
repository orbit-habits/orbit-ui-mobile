import { describe, expect, it } from 'vitest'
import {
  buildCreateHabitRequest,
  buildEmptyHabitFormValues,
  clearCreationDraftsOnSignOut,
  clearGoalCreationDraft,
  clearHabitCreationDraft,
  clearOtherAccountCreationDrafts,
  CREATION_DRAFT_TTL_MS,
  filledSubHabitTitles,
  readGoalCreationDraft,
  readHabitCreationDraft,
  writeGoalCreationDraft,
  writeHabitCreationDraft,
  type CreationDraftStorage,
  type GoalCreationDraft,
  type HabitCreationDraft,
} from '../utils'

function createMemoryStorage(): CreationDraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
    removeItem: (key) => { map.delete(key) },
    keys: () => [...map.keys()],
  }
}

function sampleHabitDraft(overrides: Partial<HabitCreationDraft> = {}): HabitCreationDraft {
  return {
    formValues: {
      ...buildEmptyHabitFormValues('2026-12-28'),
      title: 'Morning routine',
      dueDate: '2026-12-28',
    },
    subHabits: ['Drink water', ''],
    selectedTagIds: ['tag-1'],
    newTagName: 'Health',
    selectedGoalIds: ['goal-1'],
    reminderTimes: [5, 15],
    pendingChecklistItem: 'Put on shoes',
    answers: { when: true, time: false },
    reminderWasManuallyToggled: true,
    deliberateType: 'task',
    ...overrides,
  }
}

function sampleGoalDraft(overrides: Partial<GoalCreationDraft> = {}): GoalCreationDraft {
  return {
    goalType: 'Standard',
    description: 'Read books',
    targetValue: '12',
    unit: 'books',
    deadline: '2026-12-31',
    habitIds: ['habit-1'],
    ...overrides,
  }
}

describe('creation draft storage', () => {
  const now = 1_700_000_000_000
  const today = '2026-12-27'

  it('saves and reads habit and goal drafts for the owning account, and hides them from another account', () => {
    const storage = createMemoryStorage()
    const habit = sampleHabitDraft()
    const goal = sampleGoalDraft()

    writeHabitCreationDraft(storage, 'account-a', habit, { now })
    writeGoalCreationDraft(storage, 'account-a', goal, { now })

    expect(readHabitCreationDraft(storage, 'account-a', { today, now: now + 1_000 })).toEqual(habit)
    expect(readGoalCreationDraft(storage, 'account-a', { today, now: now + 1_000 })).toEqual(goal)

    expect(readHabitCreationDraft(storage, 'account-b', { today, now: now + 1_000 })).toBeNull()
    expect(readGoalCreationDraft(storage, 'account-b', { today, now: now + 1_000 })).toBeNull()
  })

  it('expires drafts 24 hours after the last change and removes the expired keys', () => {
    const storage = createMemoryStorage()
    writeHabitCreationDraft(storage, 'account-a', sampleHabitDraft(), { now })
    writeGoalCreationDraft(storage, 'account-a', sampleGoalDraft(), { now })

    expect(readHabitCreationDraft(storage, 'account-a', { today, now: now + CREATION_DRAFT_TTL_MS - 1 })).not.toBeNull()
    expect(readGoalCreationDraft(storage, 'account-a', { today, now: now + CREATION_DRAFT_TTL_MS - 1 })).not.toBeNull()

    expect(readHabitCreationDraft(storage, 'account-a', { today, now: now + CREATION_DRAFT_TTL_MS })).toBeNull()
    expect(readGoalCreationDraft(storage, 'account-a', { today, now: now + CREATION_DRAFT_TTL_MS })).toBeNull()
    expect(storage.map.size).toBe(0)
  })

  it('resets past dates back to no answer on habit and goal drafts', () => {
    const storage = createMemoryStorage()
    writeHabitCreationDraft(
      storage,
      'account-a',
      sampleHabitDraft({
        formValues: {
          ...buildEmptyHabitFormValues('2026-12-25'),
          title: 'Pay rent',
          dueDate: '2026-12-25',
          endDate: '2026-12-26',
        },
        answers: { when: true, time: true },
      }),
      { now },
    )
    writeGoalCreationDraft(storage, 'account-a', sampleGoalDraft({ deadline: '2026-12-20' }), { now })

    const restoredHabit = readHabitCreationDraft(storage, 'account-a', { today: '2026-12-27', now: now + 60_000 })
    expect(restoredHabit?.formValues.dueDate).toBe('')
    expect(restoredHabit?.formValues.endDate).toBe('')
    expect(restoredHabit?.answers.when).toBe(false)
    expect(restoredHabit?.answers.time).toBe(true)

    const restoredGoal = readGoalCreationDraft(storage, 'account-a', { today: '2026-12-27', now: now + 60_000 })
    expect(restoredGoal?.deadline).toBe('')
  })

  it('clears drafts on create, discard, sign-out, and when another account signs in', () => {
    const storage = createMemoryStorage()
    writeHabitCreationDraft(storage, 'account-a', sampleHabitDraft(), { now })
    writeGoalCreationDraft(storage, 'account-a', sampleGoalDraft(), { now })

    clearHabitCreationDraft(storage, 'account-a')
    expect(readHabitCreationDraft(storage, 'account-a', { today, now })).toBeNull()
    expect(readGoalCreationDraft(storage, 'account-a', { today, now })).not.toBeNull()

    clearGoalCreationDraft(storage, 'account-a')
    expect(readGoalCreationDraft(storage, 'account-a', { today, now })).toBeNull()

    writeHabitCreationDraft(storage, 'account-a', sampleHabitDraft(), { now })
    writeGoalCreationDraft(storage, 'account-b', sampleGoalDraft(), { now })
    clearOtherAccountCreationDrafts(storage, 'account-b')
    expect(readHabitCreationDraft(storage, 'account-a', { today, now })).toBeNull()
    expect(readGoalCreationDraft(storage, 'account-b', { today, now })).not.toBeNull()

    clearCreationDraftsOnSignOut(storage, 'account-b')
    expect(readGoalCreationDraft(storage, 'account-b', { today, now })).toBeNull()
    expect(storage.map.size).toBe(0)
  })
})

describe('create habit request with empty sub-habit rows', () => {
  it('omits empty and whitespace-only sub-habit rows from validation input and create request', () => {
    const rows = ['Drink water', '', '   ', 'Stretch']
    const filled = filledSubHabitTitles(rows)
    expect(filled).toEqual(['Drink water', 'Stretch'])

    const request = buildCreateHabitRequest(
      { ...buildEmptyHabitFormValues('2026-12-27'), title: 'Morning routine', frequencyUnit: 'Day', frequencyQuantity: 1 },
      [0, 15],
      [],
      [],
      rows,
    )
    expect(request.subHabits).toEqual(['Drink water', 'Stretch'])

    const requestWithOnlyBlanks = buildCreateHabitRequest(
      { ...buildEmptyHabitFormValues('2026-12-27'), title: 'Morning routine', frequencyUnit: 'Day', frequencyQuantity: 1 },
      [0, 15],
      [],
      [],
      ['', '  '],
    )
    expect(requestWithOnlyBlanks.subHabits).toBeUndefined()
  })
})
