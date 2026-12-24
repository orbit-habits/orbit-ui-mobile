import { describe, expect, it } from 'vitest'
import type { HabitDetail, HabitScheduleChild, HabitScheduleItem } from '../types/habit'
import { habitDetailSchema, habitDetailChildSchema, habitFullDetailSchema, habitScheduleChildSchema, habitScheduleItemSchema, normalizedHabitSchema } from '../types/habit'
import { normalizeHabitDetailForDrill } from '../utils/drill-navigation'
import { makeHabitDetail, makeHabitDetailChild, makeHabitScheduleItem } from '../test-support/habit-detail-fixtures'
import type { Goal } from '../types/goal'
import {
  applyLinkedGoalUpdates,
  normalizeHabitQueryData,
  normalizeHabits,
  sortNormalizedHabits,
} from '../utils/habit-normalization'
import { computeParentPromptProgress } from '../utils/habit-list-progress'
import { createMockHabit } from './factories'

function makeScheduleItem(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  return {
    id: overrides.id ?? 'h-1',
    title: overrides.title ?? 'Exercise',
    description: overrides.description ?? null,
    frequencyUnit: overrides.frequencyUnit ?? 'Day',
    frequencyQuantity: overrides.frequencyQuantity ?? 1,
    isBadHabit: overrides.isBadHabit ?? false,
    isCompleted: overrides.isCompleted ?? false,
    isGeneral: overrides.isGeneral ?? false,
    isFlexible: overrides.isFlexible ?? false,
    days: overrides.days ?? [],
    dueDate: overrides.dueDate ?? '2025-01-01',
    dueTime: overrides.dueTime ?? null,
    dueEndTime: overrides.dueEndTime ?? null,
    endDate: overrides.endDate ?? null,
    position: overrides.position ?? 0,
    checklistItems: overrides.checklistItems ?? [],
    createdAtUtc: overrides.createdAtUtc ?? '2025-01-01T00:00:00Z',
    scheduledDates: overrides.scheduledDates ?? ['2025-01-01'],
    isOverdue: overrides.isOverdue ?? false,
    reminderEnabled: overrides.reminderEnabled ?? false,
    reminderTimes: overrides.reminderTimes ?? [],
    scheduledReminders: overrides.scheduledReminders ?? [],
    slipAlertEnabled: overrides.slipAlertEnabled ?? false,
    tags: overrides.tags ?? [],
    children: overrides.children ?? [],
    hasSubHabits: overrides.hasSubHabits ?? false,
    flexibleTarget: overrides.flexibleTarget ?? null,
    flexibleCompleted: overrides.flexibleCompleted ?? null,
    isLoggedInRange: overrides.isLoggedInRange,
    linkedGoals: overrides.linkedGoals ?? [],
    instances: overrides.instances ?? [],
    searchMatches: overrides.searchMatches,
  }
}

describe('child creation dates', () => {
  it('parses the optional field in detail and schedule children', () => {
    const detailChild = makeHabitDetailChild()
    const scheduleChild = makeHabitScheduleItem().children[0]!
    expect(habitDetailChildSchema.parse(detailChild).createdAtUtc).toBeUndefined()
    expect(habitDetailChildSchema.parse({ ...detailChild, createdAtUtc: '2026-08-27T08:00:00Z' }).createdAtUtc).toBe('2026-08-27T08:00:00Z')
    expect(habitScheduleChildSchema.parse(scheduleChild).createdAtUtc).toBeUndefined()
    expect(habitScheduleChildSchema.parse({ ...scheduleChild, createdAtUtc: '2026-08-27T08:00:00Z' }).createdAtUtc).toBe('2026-08-27T08:00:00Z')
  })

  it('keeps each nested child creation date and marks an older response as inherited', () => {
    const schedule = makeHabitScheduleItem()
    const child = schedule.children[0]!
    schedule.children = [{ ...child, createdAtUtc: '2026-08-27T08:00:00Z', children: [{ ...child, id: 'grandchild-1', children: [] }] }]
    const habits = normalizeHabitQueryData([schedule]).habitsById
    expect(habits.get('child-1')).toMatchObject({ createdAtUtc: '2026-08-27T08:00:00Z', createdAtUtcIsInherited: false })
    expect(habits.get('grandchild-1')).toMatchObject({ createdAtUtc: schedule.createdAtUtc, createdAtUtcIsInherited: true })
  })
})

describe('habit normalization utils', () => {
  it('sorts normalized habits by position then created time', () => {
    const normalized = normalizeHabits([
      makeScheduleItem({ id: 'h-1', position: 1, createdAtUtc: '2025-01-03T00:00:00Z' }),
      makeScheduleItem({ id: 'h-2', position: 0, createdAtUtc: '2025-01-02T00:00:00Z' }),
      makeScheduleItem({ id: 'h-3', position: 1, createdAtUtc: '2025-01-01T00:00:00Z' }),
    ])

    expect(Array.from(normalized.values()).sort(sortNormalizedHabits).map((habit) => habit.id)).toEqual([
      'h-2',
      'h-3',
      'h-1',
    ])
  })

  it('preserves populated child progress and leaves absent progress unresolved', () => {
    const childWithoutFlexibleProgress: HabitScheduleChild = {
      id: 'child-2',
      title: 'Child 2',
      description: null,
      frequencyUnit: 'Week',
      frequencyQuantity: 1,
      isBadHabit: false,
      isCompleted: false,
      isGeneral: false,
      isFlexible: true,
      days: [],
      dueDate: '2025-01-01',
      dueTime: null,
      dueEndTime: null,
      endDate: null,
      scheduledDates: ['2025-01-01'],
      isOverdue: true,
      position: null,
      checklistItems: [],
      tags: [],
      children: [],
      hasSubHabits: false,
      isLoggedInRange: false,
      instances: [],
    }
    const data = normalizeHabitQueryData([
      makeScheduleItem({
        id: 'parent',
        hasSubHabits: true,
        children: [
          {
            ...childWithoutFlexibleProgress,
            id: 'child-1',
            title: 'Child 1',
            flexibleTarget: 0,
            flexibleCompleted: 0,
          },
          childWithoutFlexibleProgress,
        ],
      }),
    ])

    expect(data.habitsById.has('child-1')).toBe(true)
    expect(data.habitsById.get('child-1')).toMatchObject({
      scheduledDates: ['2025-01-01'],
      isOverdue: true,
      flexibleTarget: 0,
      flexibleCompleted: 0,
    })
    expect(data.habitsById.get('child-2')).toMatchObject({
      flexibleTarget: null,
      flexibleCompleted: null,
    })
    expect(data.topLevelHabits.map((habit) => habit.id)).toEqual(['parent'])
    expect(data.childrenByParent.get('parent')).toEqual(['child-1', 'child-2'])

    const progress = computeParentPromptProgress({
      parentId: 'parent',
      getChildren: (parentId) =>
        (data.childrenByParent.get(parentId) ?? [])
          .map((id) => data.habitsById.get(id))
          .filter((habit) => habit !== undefined),
      isRelevantToday: () => true,
      isDueOnSelectedDate: () => true,
      skippedIds: new Set(),
    })

    expect(progress).toEqual({ done: 1, total: 2, loggedDone: 0, slippedDone: 0 })
  })

  it('does not treat a completed skip instance as a positive log', () => {
    const data = normalizeHabitQueryData([
      makeScheduleItem({
        id: 'logged-recurring',
        scheduledDates: [],
        isLoggedInRange: undefined,
        instances: [{ date: '2025-01-01', status: 'Completed', logId: 'log-1' }],
      }),
    ])

    expect(data.habitsById.get('logged-recurring')?.isLoggedInRange).toBe(false)
  })

  it('applies linked goal updates without disturbing unrelated goals', () => {
    const goals: Goal[] = [
      {
        id: 'goal-1',
        title: 'Read',
        description: null,
        targetValue: 10,
        currentValue: 2,
        unit: 'books',
        status: 'Active',
        deadline: null,
        position: 0,
        createdAtUtc: '2025-01-01T00:00:00Z',
        completedAtUtc: null,
        progressPercentage: 20,
        linkedHabits: [],
      },
      {
        id: 'goal-2',
        title: 'Run',
        description: null,
        targetValue: 5,
        currentValue: 1,
        unit: 'km',
        status: 'Active',
        deadline: null,
        position: 1,
        createdAtUtc: '2025-01-01T00:00:00Z',
        completedAtUtc: null,
        progressPercentage: 20,
        linkedHabits: [],
      },
    ]

    const updated = applyLinkedGoalUpdates(goals, [
      {
        goalId: 'goal-1',
        title: 'Read',
        newProgress: 6,
        targetValue: 10,
      },
    ])

    expect(updated[0]).toMatchObject({
      currentValue: 6,
      progressPercentage: 60,
    })
    expect(updated[1]).toMatchObject({
      currentValue: 1,
      progressPercentage: 20,
    })
  })
})

describe('habit creation anchor contract', () => {
  it.each(['OneTime', 'Recurring', 'Flexible', 'General'] as const)('preserves the optional creation fields for %s responses', (schedule) => {
    const fields = { startDate: '2026-08-28', schedule }
    const child = { ...makeHabitDetailChild(), ...fields }
    const detail = { ...makeHabitDetail(), ...fields, children: [child] }
    const item = makeHabitScheduleItem(fields)
    item.children = item.children.map((entry) => ({ ...entry, ...fields, children: [{ ...entry, ...fields, id: 'grandchild', children: [] }] }))
    expect(habitDetailSchema.parse(detail)).toMatchObject({ ...fields, children: [fields] })
    expect(habitDetailChildSchema.parse(child)).toMatchObject(fields)
    expect(habitScheduleItemSchema.parse(item)).toMatchObject({ ...fields, children: [{ ...fields, children: [fields] }] })
    expect(habitScheduleChildSchema.parse(item.children[0])).toMatchObject(fields)
    const normalized = normalizeHabitQueryData([item]).habitsById
    for (const habit of normalized.values()) expect(normalizedHabitSchema.parse(habit)).toMatchObject(fields)
    const drill = normalizeHabitDetailForDrill(detail, '2026-08-29')
    expect(drill.parent).toMatchObject(fields)
    expect(drill.childrenByParent.get(detail.id)?.[0]).toMatchObject(fields)
    expect(habitFullDetailSchema.parse({ habit: detail, metrics: { currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null }, logs: [] }).habit).toMatchObject(fields)
  })

  it('accepts older responses and rejects malformed creation fields', () => {
    const detail = makeHabitDetail()
    expect(habitDetailSchema.parse(detail)).not.toHaveProperty('startDate')
    expect(habitDetailSchema.parse(detail)).not.toHaveProperty('schedule')
    expect(habitDetailSchema.safeParse({ ...detail, startDate: '2026-08-28T00:00:00Z' }).success).toBe(false)
    expect(habitDetailSchema.safeParse({ ...detail, schedule: 'Daily' }).success).toBe(false)
  })
})
