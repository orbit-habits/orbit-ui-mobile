import { describe, expect, it } from 'vitest'
import { createMockHabit } from '../__tests__/factories'
import type { NormalizedHabit } from '../types/habit'
import type {
  buildMoveParentOptions as BuildMoveParentOptionsFn,
  validateMoveTarget as ValidateMoveTargetFn,
} from '../utils/move-parent'

export function buildMoveParentTestTree(habits: NormalizedHabit[]) {
  const habitsById = new Map(habits.map((habit) => [habit.id, habit]))
  const getChildren = (habitId: string) =>
    habits.filter((habit) => habit.parentId === habitId)
  const topLevelHabits = habits.filter((habit) => habit.parentId === null)
  return { habitsById, getChildren, topLevelHabits }
}

export function createMoveParentOptionsBuilder({
  buildMoveParentOptions,
  validateMoveTarget,
}: {
  buildMoveParentOptions: typeof BuildMoveParentOptionsFn
  validateMoveTarget: typeof ValidateMoveTargetFn
}) {
  return function buildOptions(
    habits: NormalizedHabit[],
    movingHabitId: string | readonly string[],
    maxHabitDepth = 9,
  ) {
    const { habitsById, getChildren, topLevelHabits } = buildMoveParentTestTree(habits)
    const t = (key: string) => key
    return buildMoveParentOptions(
      {
        topLevelHabits,
        habitsById,
        maxHabitDepth,
        getChildren,
        validateMoveTarget: (target, dragged) =>
          validateMoveTarget({ habitsById, getChildren, maxHabitDepth, t }, target, dragged),
        t,
      },
      movingHabitId,
    )
  }
}

export function describeMoveParentTreeHelpers({
  buildMoveParentOptions,
  validateMoveTarget,
  includeExtraSharedAssertions = false,
  getSharedMoveParentId,
}: {
  buildMoveParentOptions: typeof BuildMoveParentOptionsFn
  validateMoveTarget: typeof ValidateMoveTargetFn
  includeExtraSharedAssertions?: boolean
  getSharedMoveParentId?: (habitsById: ReadonlyMap<string, NormalizedHabit>, ids: readonly string[]) => string | null | undefined
}): void {
  const buildOptions = createMoveParentOptionsBuilder({ buildMoveParentOptions, validateMoveTarget })

  describe('buildMoveParentOptions', () => {
    it('hides completed one-time habits, keeps active ones, and tags emoji and child count', () => {
      const active = createMockHabit({ id: 'active', title: 'Fitness', emoji: '🏃' })
      const activeChild = createMockHabit({ id: 'active-child', parentId: 'active' })
      const done = createMockHabit({
        id: 'done',
        isCompleted: true,
        frequencyUnit: null,
      })

      const options = buildOptions([active, activeChild, done], 'mover')

      expect(options.map((option) => option.id)).toEqual([null, 'active', 'active-child'])
      const activeOption = options.find((option) => option.id === 'active')
      expect(activeOption?.emoji).toBe('🏃')
      expect(activeOption?.childCount).toBe(1)
      expect(activeOption?.depth).toBe(0)
      expect(options.find((option) => option.id === 'active-child')?.depth).toBe(1)
      expect(options.find((option) => option.id === 'active-child')?.childCount).toBe(0)
    })

    it('keeps a finished container so its active descendant is never orphaned', () => {
      const container = createMockHabit({
        id: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const activeChild = createMockHabit({ id: 'loose-end', parentId: 'container' })

      const options = buildOptions([container, activeChild], 'mover')

      expect(options.map((option) => option.id)).toEqual([null, 'container', 'loose-end'])
      expect(options.find((option) => option.id === 'container')?.childCount).toBe(1)
      expect(options.find((option) => option.id === 'loose-end')?.depth).toBe(1)
    })

    it('drops a finished container once its whole subtree is done', () => {
      const container = createMockHabit({
        id: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })
      const doneChild = createMockHabit({
        id: 'done-child',
        parentId: 'container',
        isCompleted: true,
        frequencyUnit: null,
      })

      const options = buildOptions([container, doneChild], 'mover')

      expect(options.map((option) => option.id)).toEqual([null])
    })

    if (includeExtraSharedAssertions) {
      it.each([false, true])('refuses a single source with a differing General destination, source General=%s', (isGeneral) => {
        const options = buildOptions([
          createMockHabit({ id: 'source', isGeneral }),
          createMockHabit({ id: 'compatible', isGeneral }),
          createMockHabit({ id: 'mismatch', isGeneral: !isGeneral }),
        ], 'source')
        expect(options.find((option) => option.id === 'compatible')?.disabled).toBe(false)
        expect(options.find((option) => option.id === 'mismatch')).toMatchObject({
          disabled: true, reason: 'errors.api.generalMismatchWithParent',
        })
      })
    }

    it('still disables self, descendant, and depth-exceeding targets', () => {
      const parent = createMockHabit({ id: 'parent', title: 'Parent' })
      const child = createMockHabit({ id: 'child', parentId: 'parent' })
      const other = createMockHabit({ id: 'other', title: 'Other' })

      const options = buildOptions([parent, child, other], 'parent', 2)

      const optionById = (id: string | null) => options.find((option) => option.id === id)
      expect(optionById(null)?.disabled).toBe(true)
      expect(optionById('parent')?.disabled).toBe(true)
      expect(optionById('parent')?.reason).toBe('habits.moveParent.invalidSelf')
      expect(optionById('child')?.disabled).toBe(true)
      expect(optionById('child')?.reason).toBe('habits.moveParent.invalidDescendant')
      expect(optionById('other')?.disabled).toBe(true)
      expect(optionById('other')?.reason).toBe('habits.moveParent.invalidDepth')
    })
  })

  describe('move selection destinations', () => {
    if (includeExtraSharedAssertions && getSharedMoveParentId) {
      it('has no shared parent for a mixed selection and retains the root for top-level habits', () => {
        const habits = [createMockHabit({ id: 'root' }), createMockHabit({ id: 'nested', parentId: 'root' })]
        const { habitsById } = buildMoveParentTestTree(habits)
        expect(getSharedMoveParentId(habitsById, ['root', 'nested'])).toBeUndefined()
        expect(getSharedMoveParentId(habitsById, ['root'])).toBeNull()
        expect(getSharedMoveParentId(habitsById, [])).toBeUndefined()
      })
    }

    it('disables the current parent with a reason while accepting another destination', () => {
      const parent = createMockHabit({ id: 'parent' })
      const source = createMockHabit({ id: 'source', parentId: parent.id })
      const other = createMockHabit({ id: 'other' })
      const options = buildOptions([parent, source, other], source.id)
      expect(options.find((option) => option.id === parent.id)).toMatchObject({
        disabled: true, reason: 'habits.moveParent.invalidCurrentParent',
      })
      expect(options.find((option) => option.id === other.id)?.disabled).toBe(false)
    })

    it('disables selected targets and destinations invalid for part of the selection', () => {
      const source = createMockHabit({ id: 'source' })
      const child = createMockHabit({ id: 'child', parentId: source.id })
      const other = createMockHabit({ id: 'other' })
      const options = buildOptions([source, child, other], [source.id, other.id])
      for (const id of [source.id, other.id, child.id]) {
        expect(options.find((option) => option.id === id)).toMatchObject({
          disabled: true, reason: 'habits.moveParent.invalidForSome',
        })
      }
    })

    it('validates the resulting tree when moving a parent together with its descendant', () => {
      const source = createMockHabit({ id: 'source' })
      const child = createMockHabit({ id: 'child', parentId: source.id })
      const other = createMockHabit({ id: 'other' })
      const options = buildOptions([source, child, other], [source.id, child.id], 2)
      expect(options.find((option) => option.id === other.id)?.disabled).toBe(false)
    })
  })
}
