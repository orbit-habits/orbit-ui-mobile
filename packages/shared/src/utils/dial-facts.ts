import type { DialFact } from '../contracts/kit'
import type { NormalizedHabit } from '../types/habit'
import { computeHabitRowNextDueHint, isLoggedParentHabitRow, type HabitCardTranslationAdapter } from './habit-card-helpers'
import { getHabitChecklistProgress } from './habit-checklist-progress'
import { getHabitRowCleanDays } from './habit-clean-days'
import { stripInlineMarkdown } from './markdown'

const DESCRIPTION_READ = 240

interface DialFactsContext {
  done: boolean
  hasChildren: boolean
  partsLabel?: string
  selectedDate: string
  today: string
  locale?: string | null
  displayTime: (time: string) => string
  t: HabitCardTranslationAdapter
}

/**
 * The quiet line of a habit on the wheel, the most important fact first: a fact with no room leaves the line whole.
 * `spoken` is the name of the habit for a screen reader, with each fact, also the next date that the line does not show.
 */
export function buildDialFacts(habit: NormalizedHabit, { done, hasChildren, partsLabel, selectedDate, today, locale, displayTime, t }: DialFactsContext): { facts: DialFact[]; spoken: string } {
  const facts: DialFact[] = []
  if (habit.isOverdue && !done) facts.push({ kind: 'late', text: t('habits.overdue') })
  const cleanDays = done ? null : getHabitRowCleanDays(habit)
  if (habit.isBadHabit && done) facts.push({ kind: 'slip', text: t('habits.statusDot.bad') })
  else if (cleanDays !== null) facts.push({ kind: 'clean', text: t('today.dial.cleanDays', { count: cleanDays }) })
  if (habit.dueTime) facts.push({ kind: 'time', text: displayTime(habit.dueTime) })
  const checklist = getHabitChecklistProgress(habit)
  if (checklist) facts.push({ kind: 'checklist', text: `${checklist.done}/${checklist.total}`, spoken: `${t('habits.form.checklist')}, ${t('habits.rowProgress', checklist)}` })
  const next = computeHabitRowNextDueHint(habit, { selectedDate, today, hasChildren }, t, locale)
  const showsNext = next !== null && (habit.isBadHabit || isLoggedParentHabitRow(habit, hasChildren))
  if (showsNext) facts.push({ kind: 'next', text: next })
  const description = stripInlineMarkdown((habit.description ?? '').slice(0, DESCRIPTION_READ))
  if (description) facts.push({ kind: 'description', text: description })
  const spoken = [habit.title, partsLabel, ...facts.map((fact) => fact.spoken ?? fact.text), showsNext ? null : next].filter(Boolean).join(', ')
  return { facts, spoken }
}
