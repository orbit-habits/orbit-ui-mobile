import { useState } from 'react'
import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { installHabitHookHarness, makeHabit } from '@/__tests__/support/habit-hook-harness'
import { useHabitListMoveState, useHabitListRows, useHabitListSelectionState } from '@/components/habits/use-habit-list-state'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { createMoveParentState } from '@orbit/shared/hooks/move-parent-core'
import { habitKeys } from '@orbit/shared/query'

const answered = () => new Promise((resolve) => setTimeout(resolve, 10))

describe('the cost of a press on a list of 1,370 habits', () => {
  const harness = installHabitHookHarness()

  it('does not draw the list again for the closed "move under" form, and gives the form each habit when it opens', async () => {
    const habits = Array.from({ length: 1370 }, (_, index) => makeHabit({ id: `h-${index}`, title: `Habit ${index}` }))
    harness.queryClient.setQueryData(habitKeys.list({}), habits)
    harness.queryClient.setQueryData(habitKeys.list({ isGeneral: true }), [])
    let draws = 0
    const move = await harness.renderHook(() => { draws += 1; return useHabitListMoveState() })
    draws = 0

    await act(async () => {
      harness.queryClient.setQueryData(habitKeys.list({}), habits.map((habit, index) => index === 3 ? { ...habit, isCompleted: true } : habit))
      await answered()
    })
    expect(draws).toBe(0)
    expect(move.current.moveInventory.habitsById.size).toBe(0)

    await act(async () => {
      move.current.setMoveState({ ...createMoveParentState(), open: true, habitId: 'h-3' })
      await answered()
    })
    expect(move.current.moveInventory.state).toBeUndefined()
    expect(move.current.moveInventory.habitsById.size).toBe(1370)
    expect(move.current.moveInventory.habitsById.get('h-3')?.isCompleted).toBe(true)
  })

  it('builds only the row that a select press changes, reads no progress again and sorts no id', async () => {
    const rows = Array.from({ length: 1370 }, (_, index) => ({
      item: { id: `h-${index}`, parentId: null, habit: createMockHabit({ id: `h-${index}` }), depth: 0, hasChildren: true, hasSubHabits: true },
      phase: 'present' as const, deadline: 0, shift: 0, turn: 0,
    }))
    const readProgress = vi.fn(() => ({ done: 1, total: 2 }))
    const progress = { getChildrenProgress: readProgress }
    const motion = { rows }
    const items = { groupHeadings: new Map<string, string>() }
    const queries = { launchFromCache: false }
    const collapse = { collapsedIds: new Set<string>() }
    const recent = { recentlyCompletedIds: new Set<string>() }
    const list = await harness.renderHook(() => {
      const [selectedHabitIds, select] = useState<Set<string>>(() => new Set(['h-0', 'h-1']))
      const selection = useHabitListSelectionState({ selectedHabitIds, isSelectMode: true }, recent)
      return { select, selection, rows: useHabitListRows({ motion, progress, items, queries, selection, collapse }) }
    })
    const before = list.current
    readProgress.mockClear()
    const compare = vi.spyOn(String.prototype, 'localeCompare')

    await act(() => { list.current.select(new Set(['h-0', 'h-1', 'h-7'])) })

    const compared = compare.mock.calls.length
    compare.mockRestore()
    expect(compared).toBe(0)
    expect(readProgress).not.toHaveBeenCalled()
    expect(list.current.rows.filter((row, index) => row !== before.rows[index]).map((row) => [row.id, row.isSelected])).toEqual([['h-7', true]])
    expect(list.current.rows[7]).toMatchObject({ childrenDone: 1, childrenTotal: 2, isCollapsed: false })
    expect(list.current.selection.listExtraData).not.toBe(before.selection.listExtraData)
  })
})
