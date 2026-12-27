import { describe, expect, it } from 'vitest'
import { createMockGoal, createMockHabitScheduleChild, createMockHabitScheduleItem } from './factories'
import {
  appendTag,
  mapHabitTagReferences,
  removeTagFromList,
  resolveHabitTags,
  setHabitTags,
  updateTagInList,
} from '../utils/tag-cache'
import type { HabitScheduleChild, HabitScheduleItem } from '../types/habit'

function makeHabit(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  const goal = createMockGoal({ id: 'goal-1' })
  return createMockHabitScheduleItem({
    position: 0,
    scheduledDates: ['2025-01-01'],
    tags: [{ id: 'tag-1', name: 'Health', color: '#00ff00' }],
    linkedGoals: [{ id: goal.id, title: goal.title }],
    ...overrides,
  })
}

function makeChild(overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild {
  return createMockHabitScheduleChild({
    title: 'Child',
    position: 0,
    tags: [{ id: 'tag-1', name: 'Health', color: '#00ff00' }],
    ...overrides,
  })
}

describe('tag-cache utils', () => {
  it('appends, updates, and removes tag entries', () => {
    const initial = [{ id: 'tag-1', name: 'Health', color: '#00ff00' }]

    expect(appendTag(initial, { id: 'tag-2', name: 'Focus', color: '#0000ff' })).toEqual([
      { id: 'tag-1', name: 'Health', color: '#00ff00' },
      { id: 'tag-2', name: 'Focus', color: '#0000ff' },
    ])
    expect(updateTagInList(initial, 'tag-1', { name: 'Fitness' })).toEqual([
      { id: 'tag-1', name: 'Fitness', color: '#00ff00' },
    ])
    expect(removeTagFromList(initial, 'tag-1')).toEqual([])
  })

  it('maps tag references across nested habits', () => {
    const habits = [
      makeHabit({
        id: 'parent',
        children: [makeChild({ id: 'child' })],
      }),
    ]

    const next = mapHabitTagReferences(habits, (tags) =>
      tags.map((tag) => (tag.id === 'tag-1' ? { ...tag, name: 'Fitness' } : tag)),
    )

    expect(next?.[0]?.tags[0]?.name).toBe('Fitness')
    expect(next?.[0]?.children[0]?.tags[0]?.name).toBe('Fitness')
  })

  it('sets habit tags on both parent and nested child nodes', () => {
    const habits = [
      makeHabit({
        id: 'parent',
        children: [makeChild({ id: 'child' })],
      }),
    ]
    const nextTags = [{ id: 'tag-2', name: 'Focus', color: '#0000ff' }]

    expect(setHabitTags(habits, 'parent', nextTags)?.[0]?.tags).toEqual(nextTags)
    expect(setHabitTags(habits, 'child', nextTags)?.[0]?.children[0]?.tags).toEqual(nextTags)
  })

  it('resolves selected tag ids into habit tag objects', () => {
    expect(
      resolveHabitTags(
        [
          { id: 'tag-1', name: 'Health', color: '#00ff00' },
          { id: 'tag-2', name: 'Focus', color: '#0000ff' },
        ],
        ['tag-2', 'missing', 'tag-1'],
      ),
    ).toEqual([
      { id: 'tag-2', name: 'Focus', color: '#0000ff' },
      { id: 'tag-1', name: 'Health', color: '#00ff00' },
    ])
  })
})
