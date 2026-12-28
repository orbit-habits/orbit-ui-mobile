import type { NormalizedHabit } from '../types/habit'
import { isHabitSkippedOnDate } from './all-done'
import { canSkipHabitOnDate } from './habit-row-status'
import { isHabitDoneForRange } from './habit-visibility'
import { hasHabitScheduleOnDate } from './habits'

/** One line of the question "What do you want to skip?". The habit comes first at depth 0, and each sub-habit follows the habit that holds it. */
export interface SkipQuestionItem {
  id: string
  title: string
  emoji: string | null
  depth: number
  /** False for a habit that is already done or skipped and only holds open sub-habits. */
  skips: boolean
}

interface SkipDay {
  date: string
  today: string
  isSettled?: (id: string) => boolean
}

function isOpenOnDay(habit: NormalizedHabit, { date, today, isSettled }: Readonly<SkipDay>): boolean {
  return !isSettled?.(habit.id) && !habit.isGeneral && !isHabitDoneForRange(habit) && !isHabitSkippedOnDate(habit, date)
    && (hasHabitScheduleOnDate(habit, date) || habit.isOverdue) && canSkipHabitOnDate(habit, date, today)
}

function openInside(parentId: string, getChildren: (id: string) => readonly NormalizedHabit[], day: Readonly<SkipDay>, depth: number): SkipQuestionItem[] {
  return getChildren(parentId).flatMap((child) => {
    const inside = openInside(child.id, getChildren, day, depth + 1)
    const skips = isOpenOnDay(child, day)
    return skips || inside.length > 0 ? [{ id: child.id, title: child.title, emoji: child.emoji ?? null, depth, skips }, ...inside] : []
  })
}

/** The habit and its open sub-habits of all levels on one day. A habit with no open sub-habit gives only itself, and its skip needs no question. */
export function skipQuestionItems(habit: NormalizedHabit, getChildren: (id: string) => readonly NormalizedHabit[], day: Readonly<SkipDay>): SkipQuestionItem[] {
  return [{ id: habit.id, title: habit.title, emoji: habit.emoji ?? null, depth: 0, skips: true }, ...openInside(habit.id, getChildren, day, 1)]
}

function itemsInside(items: readonly SkipQuestionItem[], index: number): SkipQuestionItem[] {
  const depth = items[index]?.depth ?? 0
  const end = items.findIndex((item, place) => place > index && item.depth <= depth)
  return items.slice(index + 1, end < 0 ? undefined : end)
}

/** A habit that is already done shows as chosen when all its open sub-habits are. */
export function isSkipItemChosen(items: readonly SkipQuestionItem[], chosen: ReadonlySet<string>, index: number): boolean {
  const item = items[index]
  if (!item) return false
  return item.skips ? chosen.has(item.id) : itemsInside(items, index).every(({ id, skips }) => !skips || chosen.has(id))
}

/** Changes one line and all the lines inside it, so one press takes a whole group. */
export function chooseSkipItem(items: readonly SkipQuestionItem[], chosen: ReadonlySet<string>, index: number, checked: boolean): ReadonlySet<string> {
  const next = new Set(chosen)
  for (const { id, skips } of [...items.slice(index, index + 1), ...itemsInside(items, index)]) {
    if (!skips) continue
    if (checked) next.add(id)
    else next.delete(id)
  }
  return next
}

/** The chosen habits that leave the day. A habit with an open sub-habit that stays keeps its place, because it holds that sub-habit. */
export function habitsThatLeave(items: readonly SkipQuestionItem[], chosen: ReadonlySet<string>): string[] {
  return items.flatMap(({ id }, index) => chosen.has(id) && itemsInside(items, index).every((inside) => !inside.skips || chosen.has(inside.id)) ? [id] : [])
}
