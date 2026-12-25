import type { Goal, GoalDetailWithMetrics, GoalMetrics } from '../types/goal'
import { formatLocaleDateTime } from './locale-format'
import { formatGoalHistoryDelta, formatGoalHistoryNumber, getGoalMetricsStatusPresentation } from './goal-metrics'
import { getGoalDeadlineFact } from './goal-detail-line'
import { getProgressGoalLabelKey } from './progress'

type Translate = (key: string, values?: Record<string, string | number>) => string

const MOST_STEPS = 12

/** The steps of the staircase of a goal: one for each part of its target, and the steps that are done. */
export function goalClimb(goal: Pick<Goal, 'targetValue' | 'progressPercentage'>): { count: number; on: number } {
  const count = Math.max(1, Math.min(MOST_STEPS, Math.round(goal.targetValue)))
  return { count, on: Math.floor((Math.min(100, goal.progressPercentage) / 100) * count) }
}

/** What a goal has, its target and its unit, with the numbers as the language writes them. */
export function goalAmounts(goal: Pick<Goal, 'currentValue' | 'targetValue' | 'unit'>, locale: string): { current: string; target: string; unit: string } {
  return { current: formatGoalHistoryNumber(goal.currentValue, locale), target: formatGoalHistoryNumber(goal.targetValue, locale), unit: goal.unit }
}

/** The days to the deadline in words. Null with no deadline. */
export function goalDeadlineWords(metrics: Pick<GoalMetrics, 'daysToDeadline'> | undefined, t: Translate): string | null {
  const days = metrics?.daysToDeadline
  if (days === null || days === undefined) return null
  if (days > 0) return t('progressScreen.goals.daysLeft', { count: days })
  return days === 0 ? t('progressScreen.goals.dueToday') : t('progressScreen.goals.daysOverdue', { count: -days })
}

/** The line under the title of a goal page: its state, or the days left of a goal that still runs. And the speed of its figures. No speed before the numbers arrive. */
export function goalFigures(goal: Goal, metrics: GoalMetrics | undefined, t: Translate, locale: string): { lead: string; speed: string | null } {
  const status = getProgressGoalLabelKey(goal)
  const parts = goal.status === 'Active' ? [goalDeadlineWords(metrics, t)] : [status ? t(status) : null]
  return { lead: parts.filter(Boolean).join('. '), speed: metrics ? formatGoalHistoryNumber(Math.max(0, metrics.velocityPerDay), locale) : null }
}

/** An amount of a goal as a person reads it, with the marks of the language. */
export const goalNumber = formatGoalHistoryNumber

/** The name of the percent of a goal: on pace, at risk or behind, and only "Progress" when the goal is closed or has no deadline to measure against. */
export function goalPaceKey(goalStatus: Goal['status'], metrics: Pick<GoalMetrics, 'trackingStatus'> | undefined): string {
  if (goalStatus !== 'Active') return 'goals.progress'
  const status = getGoalMetricsStatusPresentation(metrics?.trackingStatus)
  return status && status.tone !== 'muted' ? status.labelKey : 'goals.progress'
}

/** What a goal says about one of its habits: the share of the week that is done, and the days in a row. */
export function goalHabitWords(habitId: string, metrics: Pick<GoalMetrics, 'habitAdherence'> | undefined, t: Translate, locale: string): { description: string; value?: string } {
  const adherence = metrics?.habitAdherence.find((item) => item.habitId === habitId)
  if (!adherence) return { description: t('goals.linkedHabits') }
  const streak = t('goals.detail.linkedHabitStreak', { count: adherence.currentStreak })
  if (adherence.hasRate === false) return { description: t('goals.linkedHabits'), value: streak }
  return { description: t('goals.metrics.weeklyAdherence', { percent: formatGoalHistoryNumber(Math.round(adherence.weeklyCompletionRate), locale) }), value: streak }
}

/** The number of changes of a goal that show before "See all". */
export const GOAL_HISTORY_PREVIEW = 3

/** Each change of the progress of a goal as one row: how much, when and its note, and where the goal stood after it. */
export function goalHistoryRows(goal: Pick<GoalDetailWithMetrics['goal'], 'progressHistory' | 'targetValue' | 'unit'>, locale: string): { id: string; title: string; description: string; value: string }[] {
  const target = formatGoalHistoryNumber(goal.targetValue, locale)
  return goal.progressHistory.map((entry) => {
    const date = formatLocaleDateTime(entry.createdAtUtc, locale, { month: 'long', day: 'numeric' })
    const delta = formatGoalHistoryDelta(entry.previousValue, entry.value, locale)
    return { id: `${entry.createdAtUtc}-${entry.value}`, title: `${delta} ${goal.unit}`, description: [date, entry.note].filter(Boolean).join(' · '), value: `${formatGoalHistoryNumber(entry.value, locale)} / ${target}` }
  })
}

/** What the list says about the deadline of a goal: the days left, today, or the days past. Nothing without a deadline. */
export function goalListDeadlineWords(goal: Pick<Goal, 'deadline' | 'status'>, today: string | undefined, t: Translate): string {
  if (today === undefined || !goal.deadline) return ''
  const fact = getGoalDeadlineFact(goal, today)
  if (!fact) return ''
  if (fact.kind === 'daysLeft') return t('progressScreen.goals.daysLeft', { count: fact.days })
  if (fact.kind === 'dueToday') return t('progressScreen.goals.dueToday')
  return t('progressScreen.goals.daysOverdue', { count: Math.round((Date.parse(today) - Date.parse(fact.date)) / 86400000) })
}
