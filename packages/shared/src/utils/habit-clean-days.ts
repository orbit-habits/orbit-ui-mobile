import type { HabitStatus } from '../contracts/lists'
import type { NormalizedHabit } from '../types/habit'
import { resolveHabitAccessibleStatus } from './habit-row-status'

type CleanDayHabit = Pick<NormalizedHabit, 'isBadHabit' | 'cleanDays' | 'isCompleted' | 'isLoggedInRange'>

/** The clean days a habit row shows. A row that holds a slip shows the slip instead. */
export function getHabitRowCleanDays(habit: CleanDayHabit): number | null {
  if (!habit.isBadHabit || habit.isCompleted || habit.isLoggedInRange) return null
  return habit.cleanDays ?? null
}

/** The clean days at the top of the detail. A slip logged today ends the run before the next read. */
export function resolveDetailCleanDays(
  habit: Pick<NormalizedHabit, 'isBadHabit' | 'cleanDays'> | null,
  todayHabit: Pick<NormalizedHabit, 'cleanDays'> | undefined,
  logs: ReadonlyArray<{ date: string; value: number }>,
  today: string,
): number | null {
  const cleanDays = todayHabit?.cleanDays ?? habit?.cleanDays
  if (!habit?.isBadHabit || cleanDays == null) return null
  return logs.some((log) => log.date === today && log.value > 0) ? 0 : cleanDays
}

/** The running habits to avoid, in list order. The API sends no count for a completed or one-time habit. */
export function getHabitsToAvoid(
  habitsById: ReadonlyMap<string, Pick<NormalizedHabit, 'id' | 'title' | 'isBadHabit' | 'cleanDays'>>,
): Array<{ id: string; title: string; cleanDays: number }> {
  return Array.from(habitsById.values()).flatMap(({ id, title, isBadHabit, cleanDays }) =>
    isBadHabit && cleanDays != null ? [{ id, title, cleanDays }] : [])
}

/** The words of a row check. A habit to avoid with no slip has no status, because nothing is left to do. */
export function getHabitCheckLabelKeys(isBadHabit: boolean, status: HabitStatus, isDone: boolean): { statusKey: `habits.statusDot.${HabitStatus}` | undefined; actionKey: 'habits.actions.undoSlip' | 'habits.actions.logSlip' | 'habits.actions.unlog' | 'habits.logHabit' } {
  if (isBadHabit) {
    return isDone
      ? { statusKey: 'habits.statusDot.bad', actionKey: 'habits.actions.undoSlip' }
      : { statusKey: undefined, actionKey: 'habits.actions.logSlip' }
  }
  return {
    statusKey: `habits.statusDot.${resolveHabitAccessibleStatus(status, isDone)}`,
    actionKey: isDone ? 'habits.actions.unlog' : 'habits.logHabit',
  }
}
