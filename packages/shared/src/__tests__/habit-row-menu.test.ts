import { describe, expect, it, vi } from 'vitest'
import { buildHabitRowMenuItems, runHabitRowMenuAction, type HabitRowMenuInput } from '../utils/habit-row-menu'

const noop = () => undefined
const actions = { onEdit: noop, onSkip: noop, onReschedule: noop, onAddSubHabit: noop, onMoveParent: noop, onDuplicate: noop, onEnterSelectMode: noop, onDrillInto: noop, onDelete: noop }
const ids = (input: Partial<HabitRowMenuInput>) => buildHabitRowMenuItems((key) => key, { actions, completionReadOnly: false, isGeneral: false, isDone: false, canDrillInto: true, ...input }).map((item) => item.id)

describe('the menu of a habit row', () => {
  it('keeps one order for all the actions', () => {
    expect(ids({})).toEqual(['edit', 'skip', 'reschedule', 'add', 'move', 'duplicate', 'select', 'drill', 'delete'])
  })

  it('leaves out what the row cannot do now', () => {
    expect(ids({ isGeneral: true })).not.toContain('skip')
    expect(ids({ isDone: true })).not.toContain('reschedule')
    expect(ids({ completionReadOnly: true })).toEqual(['edit', 'add', 'move', 'duplicate', 'select', 'drill', 'delete'])
    expect(ids({ canDrillInto: false })).not.toContain('drill')
    expect(ids({ actions: {}, canDrillInto: false })).toEqual([])
  })

  it('runs the action of the item, and nothing for an unknown item', () => {
    const onMoveParent = vi.fn()
    runHabitRowMenuAction({ onMoveParent }, 'move')
    runHabitRowMenuAction({ onMoveParent }, 'earlier')
    expect(onMoveParent).toHaveBeenCalledTimes(1)
  })
})
