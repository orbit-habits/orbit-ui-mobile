import type { HabitSetupSuggestion, HabitSetupSuggestionRequest } from '../types/habit'

export interface HabitSetupRunInput extends Pick<HabitSetupSuggestionRequest, 'title' | 'language'> {
  /** `schedule-only` needs no lists. `one-call` sends no stage and reads the whole setup at once. */
  plan?: 'both-stages' | 'schedule-only' | 'one-call'
  /** Receives the first answer of a `both-stages` run before the second call starts. */
  onSchedule?: (schedule: HabitSetupSuggestion) => void
}

export interface HabitSetupRun extends HabitSetupSuggestion {
  /** The second call failed, so the lists of this answer are empty. */
  detailsFailed?: true
}

/**
 * Asks for the schedule first, then for the lists, so the person sees the frequency sooner. The two
 * calls count as one message. An answer without `isComplete: false` is the whole setup, which covers
 * a cached title and an API that does not know `stage`. The second answer gives only the lists.
 */
export async function runHabitSetupStages(
  { plan = 'both-stages', onSchedule, ...request }: HabitSetupRunInput,
  ask: (request: HabitSetupSuggestionRequest) => Promise<HabitSetupSuggestion>,
): Promise<HabitSetupRun> {
  if (plan === 'one-call') return ask(request)
  const schedule = await ask({ ...request, stage: 'schedule' })
  if (plan === 'schedule-only') return schedule
  onSchedule?.(schedule)
  if (schedule.isComplete !== false) return schedule
  try {
    const { subHabits, checklistItems } = await ask({ ...request, stage: 'details' })
    return { ...schedule, subHabits, checklistItems, isComplete: true }
  } catch {
    return { ...schedule, detailsFailed: true }
  }
}
