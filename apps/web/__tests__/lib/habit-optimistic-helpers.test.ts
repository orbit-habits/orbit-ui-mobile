import { describe, it, expect } from 'vitest'
import { optimisticPatchHabit } from '@/lib/habit-optimistic-helpers'
import type { HabitScheduleItem, HabitScheduleChild, ChecklistItem } from '@orbit/shared/types/habit'

function makeHabit(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  return {
    id: 'h1',
    title: 'Test Habit',
    description: '',
    frequencyUnit: null,
    frequencyQuantity: null,
    isBadHabit: false,
    isCompleted: false,
    isGeneral: false,
    isFlexible: false,
    days: [],
    dueDate: '2025-01-15',
    dueTime: '',
    dueEndTime: '',
    endDate: '',
    position: 0,
    checklistItems: [],
    createdAtUtc: '2025-01-01T00:00:00Z',
    parentId: null,
    scheduledDates: [],
    isOverdue: false,
    reminderEnabled: false,
    reminderTimes: [],
    scheduledReminders: [],
    slipAlertEnabled: false,
    tags: [],
    hasSubHabits: false,
    flexibleTarget: null,
    flexibleCompleted: 0,
    isLoggedInRange: false,
    linkedGoals: [],
    instances: [],
    children: [],
    searchMatches: null,
    ...overrides,
  } as unknown as HabitScheduleItem
}

describe('optimisticPatchHabit with a checklist', () => {
  it('updates checklist items on a top-level habit', () => {
    const items = [makeHabit({ id: 'h1', checklistItems: [] })]
    const newItems: ChecklistItem[] = [
      { text: 'New item', isChecked: true },
    ]
    const result = optimisticPatchHabit(items, 'h1', { checklistItems: newItems })
    expect(result[0]!.checklistItems).toEqual(newItems)
  })

  it('updates checklist items on a child habit', () => {
    const child = makeHabit({ id: 'child1', checklistItems: [] })
    const parent = makeHabit({
      id: 'parent1',
      children: [child] as unknown as HabitScheduleChild[],
    })
    const newItems: ChecklistItem[] = [{ text: 'Done', isChecked: true }]
    const result = optimisticPatchHabit([parent], 'child1', { checklistItems: newItems })
    expect(result[0]!.children[0]!.checklistItems).toEqual(newItems)
  })

  it('updates checklist items on a grandchild habit', () => {
    const grandchild = makeHabit({ id: 'grandchild1', checklistItems: [] })
    const child = makeHabit({ id: 'child1', children: [grandchild] as unknown as HabitScheduleChild[] })
    const parent = makeHabit({ id: 'parent1', children: [child] as unknown as HabitScheduleChild[] })
    const newItems: ChecklistItem[] = [{ text: 'Deep', isChecked: true }]
    const result = optimisticPatchHabit([parent], 'grandchild1', { checklistItems: newItems })
    expect(result[0]!.children[0]!.children[0]!.checklistItems).toEqual(newItems)
  })

  it('does not modify unrelated items', () => {
    const items = [
      makeHabit({ id: 'h1', checklistItems: [{ text: 'A', isChecked: false }] }),
      makeHabit({ id: 'h2', checklistItems: [{ text: 'B', isChecked: false }] }),
    ]
    const result = optimisticPatchHabit(items, 'h1', { checklistItems: [{ text: 'Updated', isChecked: true }] })
    expect(result[1]!.checklistItems[0]!.text).toBe('B')
  })
})

describe('optimisticPatchHabit', () => {
  it('patches nested child habits recursively', () => {
    const grandchild = makeHabit({ id: 'grandchild-1', title: 'Old title' })
    const child = makeHabit({
      id: 'child-1',
      children: [grandchild] as unknown as HabitScheduleChild[],
      hasSubHabits: true,
    })
    const parent = makeHabit({
      id: 'parent-1',
      children: [child] as unknown as HabitScheduleChild[],
      hasSubHabits: true,
    })

    const result = optimisticPatchHabit([parent], 'grandchild-1', {
      title: 'New title',
      isOverdue: true,
    })

    expect(result[0]?.children[0]?.children[0]).toMatchObject({
      id: 'grandchild-1',
      title: 'New title',
      isOverdue: true,
    })
  })
})
