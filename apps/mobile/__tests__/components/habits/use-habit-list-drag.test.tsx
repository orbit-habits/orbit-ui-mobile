import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import type { DragItem } from '@/components/habit-list/tree-helpers'
import { useHabitListDrag } from '@/components/habits/use-habit-list-drag'

const habits = ['a', 'b', 'c'].map((id, position) => createMockHabit({ id, title: id, position }))
const flat = habits.map((habit) => ({ id: habit.id, habit, depth: 0, hasChildren: false, parentId: null })) as unknown as DragItem[]
let tree: ReactTestRenderer
let list: ReturnType<typeof useHabitListDrag>
afterEach(() => { void act(() => tree.unmount()) })

function mount(mutateAsync: () => Promise<unknown>) {
  const collapse = { collapsedIds: new Set<string>(), setCollapsedIds: vi.fn() }
  const queries = { habitsById: new Map(habits.map((habit) => [habit.id, habit])), getChildren: () => [], reorderHabitsMutation: { mutateAsync } } as unknown as Parameters<typeof useHabitListDrag>[2]
  function Probe({ items }: Readonly<{ items: DragItem[] }>) {
    list = useHabitListDrag(collapse, { flatItems: items }, queries)
    return null
  }
  void act(() => { tree = create(<Probe items={flat} />) })
  return (items: DragItem[]) => { void act(() => tree.update(<Probe items={items} />)) }
}

const order = () => list.activeDragItems.map((item) => item.id)

it('shows the new order at the drop, before the list has it, and then follows the list', async () => {
  const show = mount(() => new Promise(() => {}))
  await act(async () => { void list.handleDragEnd({ from: 0, to: 2 }); await Promise.resolve() })
  expect(order()).toEqual(['b', 'c', 'a'])
  show([flat[2]!, flat[1]!, flat[0]!])
  expect(order()).toEqual(['c', 'b', 'a'])
})

it('shows the old order again when the new one was not saved', async () => {
  mount(() => Promise.reject(new Error('No')))
  await act(() => list.handleDragEnd({ from: 0, to: 2 }))
  expect(order()).toEqual(['a', 'b', 'c'])
})
