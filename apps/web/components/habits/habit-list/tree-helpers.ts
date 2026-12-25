import { SPACING } from '@orbit/shared/theme'
import type { NormalizedHabit } from '@orbit/shared/types/habit'

export type HabitView = 'today' | 'all' | 'general'

export interface DragItem {
  id: string
  habit: NormalizedHabit
  depth: number
  parentId: string | null
  hasChildren: boolean
  hasSubHabits: boolean
}

/** One row of the list: a habit, or the heading of a group of dates. `gap` is the space above it. */
export interface HabitListRow {
  key: string
  gap: number
  heading?: string
  item?: DragItem
}

/** The rows in their order, with the space above each one. `headings` holds the heading that stands above a top-level habit. */
export function buildHabitListRows(items: readonly DragItem[], headings: ReadonlyMap<string, string>): HabitListRow[] {
  const rows: HabitListRow[] = []
  for (const item of items) {
    const heading = item.depth === 0 ? headings.get(item.id) : undefined
    if (heading !== undefined) rows.push({ key: `heading:${item.id}`, heading, gap: rows.length === 0 ? SPACING.s24 : SPACING.s48 })
    rows.push({ key: item.id, item, gap: item.depth > 0 ? SPACING.s8 : rows.length === 0 ? SPACING.s0 : SPACING.s12 })
  }
  return rows
}

/** Flattens the visible habit forest into draggable rows in render order,
 *  descending into a habit's children only when it is not collapsed. */
export function buildDragItemsFlat(
  habits: NormalizedHabit[],
  collapsedIds: Set<string>,
  getVisibleChildrenForView: (
    habitId: string,
    view: HabitView,
  ) => NormalizedHabit[],
  view: HabitView,
  maxInlineDepth = Infinity,
): DragItem[] {
  const items: DragItem[] = []

  function addHabitTree(
    habit: NormalizedHabit,
    depth: number,
    parentId: string | null,
  ) {
    const visChildren = getVisibleChildrenForView(habit.id, view)
    items.push({
      id: habit.id,
      habit,
      depth,
      parentId,
      hasChildren: visChildren.length > 0,
      hasSubHabits: habit.hasSubHabits,
    })
    if (depth < maxInlineDepth && !collapsedIds.has(habit.id)) {
      for (const child of visChildren) {
        addHabitTree(child, depth + 1, habit.id)
      }
    }
  }

  for (const h of habits) {
    addHabitTree(h, 0, null)
  }

  return items
}
