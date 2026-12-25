import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { useHabitListKeyboardReorder } from '@/components/habits/use-habit-list-drag'
import { useHabitListCollapse } from '@/components/habits/use-habit-list-state'

const parent = createMockHabit({ id: 'parent', title: 'Parent', position: 0 })
const kids = [0, 1].map((position) => createMockHabit({ id: `kid-${position}`, title: `Kid ${position}`, position, parentId: 'parent' }))
const habitsById = new Map<string, NormalizedHabit>([parent, ...kids].map((habit) => [habit.id, habit]))
const childrenByParent = new Map([['parent', ['kid-0', 'kid-1']]])

const collapse = (options: Parameters<typeof useHabitListCollapse>[1] = {}) => renderHook((props: Parameters<typeof useHabitListCollapse>[1]) => useHabitListCollapse({ habitsById, childrenByParent }, props), { initialProps: { view: 'today', ...options } })

it('closes the sub-habits of the wheel again when Today goes back to its start', () => {
  const { result } = collapse()
  act(() => result.current.expandAll())
  expect(result.current.dialOpen.size).toBe(1)
  act(() => result.current.resetOpen())
  expect(result.current.dialOpen.size).toBe(0)
  expect(result.current.collapsedIds.size).toBe(0)
})

it('tells the state of the list that is on the screen while a search is open', () => {
  const { result, rerender } = collapse()
  expect(result.current.allCollapsed).toBe(true)
  rerender({ view: 'today', searchQuery: 'kid' })
  expect(result.current.allCollapsed).toBe(false)
})

it('moves a sub-habit whose parent is closed, and knows the first and the last place', () => {
  const mutate = vi.fn()
  const queries = { dndContextId: 'list', reorderHabitsMut: { mutate, isPending: false }, t: (key: string) => key, habitsById, getChildren: () => kids } as unknown as Parameters<typeof useHabitListKeyboardReorder>[0]
  const { result } = renderHook(() => useHabitListKeyboardReorder(queries, { isDragging: false }, (habit) => (habit.parentId ? kids : [parent])))
  expect(result.current.canMoveHabit(kids[0]!, -1)).toBe(false)
  expect(result.current.canMoveHabit(kids[0]!, 1)).toBe(true)
  expect(result.current.canMoveHabit(kids[1]!, 1)).toBe(false)
  act(() => result.current.moveHabitByKeyboard(kids[0]!, 1))
  expect(mutate).toHaveBeenCalledOnce()
})
