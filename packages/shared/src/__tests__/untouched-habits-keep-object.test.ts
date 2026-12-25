import { describe, expect, it } from 'vitest'
import type { HabitScheduleChild, HabitScheduleItem } from '../types/habit'
import { optimisticPatchHabit, optimisticRemoveHabits } from '../utils/habit-optimistic'
import { optimisticMoveHabitParent } from '../utils/habit-parent-optimistic'
import { mapHabitTagReferences, setHabitTags } from '../utils/tag-cache'

const TAG = { id: 'tag-1', name: 'Health', color: '#00ff00' }

function makeChild(id: string, position: number): HabitScheduleChild {
  return {
    id, title: id, description: null, frequencyUnit: 'Day', frequencyQuantity: 1, isBadHabit: false, isCompleted: false,
    isGeneral: false, isFlexible: false, days: [], dueDate: '2026-12-24', dueTime: null, dueEndTime: null, endDate: null,
    position, checklistItems: [], tags: [], children: [], hasSubHabits: false, isLoggedInRange: false, instances: [],
  }
}

function makeItem(index: number): HabitScheduleItem {
  const children = index % 10 === 0 ? [makeChild(`child-${index}-0`, 0), makeChild(`child-${index}-1`, 1)] : []
  return {
    ...makeChild(`habit-${index}`, index), children, hasSubHabits: children.length > 0, tags: index === 7 ? [TAG] : [],
    createdAtUtc: '2026-01-01T00:00:00Z', scheduledDates: [], isOverdue: false, reminderEnabled: false, reminderTimes: [],
    scheduledReminders: [], slipAlertEnabled: false, flexibleTarget: null, flexibleCompleted: null, linkedGoals: [],
  }
}

const habits = Array.from({ length: 1000 }, (_, index) => makeItem(index))

function changedIds(next: HabitScheduleItem[] | undefined): string[] {
  const before = new Map(habits.map((habit) => [habit.id, habit]))
  return (next ?? []).filter((habit) => habit !== before.get(habit.id)).map((habit) => habit.id)
}

describe('a write on one habit of 1,000 keeps the object of every other habit', () => {
  it('patches one top-level habit', () => {
    const next = optimisticPatchHabit(habits, 'habit-3', { isCompleted: true })
    expect(changedIds(next)).toEqual(['habit-3'])
    expect(next[3]?.isCompleted).toBe(true)
  })

  it('patches one sub-habit, and only its parent changes with it', () => {
    const next = optimisticPatchHabit(habits, 'child-20-1', { isCompleted: true })
    expect(changedIds(next)).toEqual(['habit-20'])
    expect(next[20]?.children[0]).toBe(habits[20]?.children[0])
    expect(next[20]?.children[1]?.isCompleted).toBe(true)
  })

  it('returns the same list when the habit is not in it', () => {
    expect(optimisticPatchHabit(habits, 'missing', { isCompleted: true })).toBe(habits)
  })

  it('removes a habit and leaves the others alone', () => {
    expect(changedIds(optimisticRemoveHabits(habits, ['habit-3']))).toEqual([])
  })

  it('renames a tag, or sets the tags of one habit', () => {
    const renamed = mapHabitTagReferences(habits, (tags) => tags.map((tag) => tag.id === TAG.id ? { ...tag, name: 'Body' } : tag))
    expect(changedIds(renamed)).toEqual(['habit-7'])
    expect(changedIds(setHabitTags(habits, 'habit-9', [TAG]))).toEqual(['habit-9'])
  })

  it('moves the last habit under another parent', () => {
    const next = optimisticMoveHabitParent(habits, 'habit-999', 'habit-5')
    expect(changedIds(next)).toEqual(['habit-5'])
    expect(next[5]?.children.map((child) => child.id)).toEqual(['habit-999'])
  })
})
