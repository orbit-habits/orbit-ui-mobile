import { expect, it } from 'vitest'
import { buildMoveParentOptions } from '../utils/move-parent'
import type { NormalizedHabit } from '../types/habit'
import { createMockHabit } from './factories'

it('reads the parents of the chosen habits once, for any number of places to move to', () => {
  const chosen = Array.from({ length: 20 }, (_, index) => `h-${index}`)
  const readsFor = (count: number) => {
    const habits = Array.from({ length: count }, (_, index) => createMockHabit({ id: `h-${index}`, title: `Habit ${index}`, position: index }))
    const habitsById = new Map(habits.map((habit) => [habit.id, habit]))
    let reads = 0
    const watched = { get: (id: string) => { if (chosen.includes(id)) reads++; return habitsById.get(id) }, values: () => habitsById.values(), has: (id: string) => habitsById.has(id) } as unknown as ReadonlyMap<string, NormalizedHabit>
    const options = buildMoveParentOptions({ habitsById: watched, maxHabitDepth: 5, topLevelHabits: [...habitsById.values()], getChildren: () => [], validateMoveTarget: () => ({ valid: true, reason: null }), t: (key) => key }, chosen)
    expect(options).toHaveLength(count + 1)
    return reads
  }
  expect(readsFor(400)).toBe(readsFor(40))
})
