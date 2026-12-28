import { nextInDial, type DialItem } from './day-dial'

/** One place of the day: a habit, how deep it stands, and whether it has sub-habits to open. */
export interface DialRow<Habit> {
  habit: Habit
  depth: number
  hasChildren: boolean
}

/**
 * The habits of the day in the order of the dial. A habit with sub-habits shows them right after it only when its id
 * is in `open`. Each depth stands on its own orbit.
 */
export function flattenDialRows<Habit extends { id: string }>(
  roots: readonly Habit[],
  childrenOf: (id: string) => readonly Habit[],
  open: ReadonlySet<string>,
): DialRow<Habit>[] {
  const rows: DialRow<Habit>[] = []
  const seen = new Set<string>()
  const add = (habit: Habit, depth: number) => {
    if (seen.has(habit.id)) return
    seen.add(habit.id)
    const children = childrenOf(habit.id)
    rows.push({ habit, depth, hasChildren: children.length > 0 })
    if (children.length > 0 && open.has(habit.id)) for (const child of children) add(child, depth + 1)
  }
  for (const root of roots) add(root, 0)
  return rows
}

/** The habit in front when the day opens: the first one that waits, or the first one of a day that is done. */
export function firstOpenInDial(items: readonly DialItem[]): string | null {
  return (items.find((item) => !item.done && !item.depth) ?? items.find((item) => !item.done) ?? items[0])?.id ?? null
}

/** The habit in front after the list changed: the same one when it is still there, else the first that waits. */
export function keepDialFront(items: readonly DialItem[], front: string | null): string | null {
  return front !== null && items.some((item) => item.id === front) ? front : firstOpenInDial(items)
}

/**
 * The habit in front after a check. A habit that was just done moves the day to the next open one. A habit that was
 * undone stays in front. The day stays where it is when nothing waits.
 */
export function dialFrontAfterCheck(items: readonly DialItem[], checkedId: string, nowDone: boolean): string {
  if (!nowDone) return checkedId
  const index = items.findIndex((item) => item.id === checkedId)
  if (index < 0) return checkedId
  const marked = items.map((item, place) => (place === index ? { ...item, done: true } : item))
  return nextInDial(marked, index) ?? checkedId
}

/** The habit in front after a skip: the same one when only its sub-habits left, or else the next open one that the skip did not take. */
export function dialFrontAfterSkip(items: readonly DialItem[], askedId: string, skippedIds: readonly string[]): string {
  if (!skippedIds.includes(askedId)) return askedId
  const marked = items.map((item) => (skippedIds.includes(item.id) ? { ...item, done: true } : item))
  return nextInDial(marked, items.findIndex((item) => item.id === askedId)) ?? askedId
}

/** Builds the value of an id on the first ask and gives the same one after that, so that a habit that did not change does not render again. */
export function keepById<Value>(build: (id: string) => Value): (id: string) => Value {
  const kept = new Map<string, Value>()
  return (id) => {
    if (!kept.has(id)) kept.set(id, build(id))
    return kept.get(id)!
  }
}
