import type { NormalizedHabit } from '../types/habit'
import { computeHabitDayProgress } from '../utils/habit-list-progress'
import type { HabitVisibilityView } from '../utils/habit-visibility'
import { addRecentCompletions,removeRecentCompletions } from '../utils/drill-navigation'
import type { StateSetter } from './state-adapter'



/** Reads the progress of the sub-habits of one habit. It counts a habit when a row asks for it, one time, so a new list costs nothing for the habits that no row shows. */
export function createHabitProgressReader(getChildren: (id: string) => NormalizedHabit[], visibility: { isDueOnSelectedDate: (habit: NormalizedHabit) => boolean }, view: HabitVisibilityView) {
  const known = new Map<string, { done: number; total: number }>()
  return function read(habitId: string): { done: number; total: number } {
    const counted = known.get(habitId)
    if (counted) return counted
    const children = getChildren(habitId)
    const progress = computeHabitDayProgress(children, visibility.isDueOnSelectedDate, view)
    for (const child of children) {
      const nested = read(child.id)
      progress.done += nested.done
      progress.total += nested.total
    }
    known.set(habitId, progress)
    return progress
  }
}

interface RecentCompletionAdapters {
  useRef: <Value>(value: Value) => { current: Value }
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useCallback: <Callback extends (...args: never[]) => unknown>(callback: Callback, dependencies: readonly unknown[]) => Callback
}

export function createUseHabitRecentCompletions({ useRef, useEffect, useCallback }: RecentCompletionAdapters, duration: number) {
return function useHabitRecentCompletions({ selectedDateStr, setRecentlyCompletedDates }: { selectedDateStr: string; setRecentlyCompletedDates: StateSetter<Map<string, Set<string>>> }) {
  const recentlyCompletedTimersRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  )

  useEffect(() => {
    const timers = recentlyCompletedTimersRef.current
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer)
      }
      timers.clear()
    }
  }, [])

  const markRecentlyCompleted = useCallback((marked: string | readonly string[], date = selectedDateStr) => {
    const habitIds = typeof marked === 'string' ? [marked] : marked
    setRecentlyCompletedDates((prev) => addRecentCompletions(prev, habitIds, date))
    const timers = recentlyCompletedTimersRef.current
    const timer = setTimeout(() => {
      const expired = habitIds.filter((habitId) => timers.get(`${habitId}:${date}`) === timer)
      if (expired.length === 0) return
      for (const habitId of expired) timers.delete(`${habitId}:${date}`)
      setRecentlyCompletedDates((prev) => removeRecentCompletions(prev, expired, date))
    }, duration)
    for (const habitId of habitIds) timers.set(`${habitId}:${date}`, timer)
  }, [selectedDateStr, setRecentlyCompletedDates])

  const clearRecentlyCompleted = useCallback((habitId: string, date = selectedDateStr) => {
    recentlyCompletedTimersRef.current.delete(`${habitId}:${date}`)
    setRecentlyCompletedDates((prev) => removeRecentCompletions(prev, [habitId], date))
  }, [selectedDateStr, setRecentlyCompletedDates])
  const resetRecentlyCompleted = useCallback(() => {
    for (const timer of recentlyCompletedTimersRef.current.values()) clearTimeout(timer)
    recentlyCompletedTimersRef.current.clear()
    setRecentlyCompletedDates((previous) => previous.size === 0 ? previous : new Map())
  }, [setRecentlyCompletedDates])
  return { recentlyCompletedTimersRef, markRecentlyCompleted, clearRecentlyCompleted, resetRecentlyCompleted }
}

}
