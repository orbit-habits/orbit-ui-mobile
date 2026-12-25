import { getDateTimeFormat } from './intl-format-cache'
import { formatConjunctionList } from './conjunction-list'
import {
  format,
  isValid,
  parseISO,
  startOfDay,
} from 'date-fns'
import type { Achievement, StreakInfo } from '../types/gamification'
import type { Goal, GoalPositionItem, GoalStatus } from '../types/goal'
import { formatAPIDateInTimeZone, nowDate } from './dates'
import { getGoalMetricsStatusPresentation } from './goal-metrics'
import { formatLocaleDate } from './locale-format'

export const PROGRESS_GOAL_FILTERS = ['all', 'active', 'completed', 'abandoned'] as const
export type ProgressGoalFilter = (typeof PROGRESS_GOAL_FILTERS)[number]

export function getProgressGoalLabelKey(goal: Goal): string | null {
  if (goal.status === 'Abandoned') return 'goals.status.abandoned'
  if (goal.status === 'Completed') return 'goals.status.completed'
  if (goal.progressPercentage >= 100) return 'progressScreen.goals.targetReached'
  return getGoalMetricsStatusPresentation(goal.trackingStatus)?.labelKey ?? null
}
const HIDDEN_ACHIEVEMENT_CATEGORIES = new Set(['Social', 'Sharing', 'Together'])
const GAMIFICATION_LEVEL_TITLE_KEYS = [
  'starter',
  'explorer',
  'orbiter',
  'navigator',
  'pilot',
  'captain',
  'commander',
  'admiral',
  'elite',
  'legend',
] as const

/** The icon and the ink of each achievement, as the drawing of the page has them. The key is the `iconKey` of the API. */
export const ACHIEVEMENT_ART = {
  first_orbit: { glyph: 'rocket', ink: 'blue' },
  liftoff: { glyph: 'planeDeparture', ink: 'orange' },
  mission_control: { glyph: 'flag', ink: 'purple' },
  onboarding_complete: { glyph: 'listChecks', ink: 'green' },
  week_warrior: { glyph: 'calendarWeek', ink: 'yellow' },
  fortnight_focus: { glyph: 'calendarCheck', ink: 'orange' },
  monthly_master: { glyph: 'calendarMonth', ink: 'blue' },
  quarter_champion: { glyph: 'award', ink: 'green' },
  centurion: { glyph: 'medal', ink: 'purple' },
  half_year_hero: { glyph: 'mountain', ink: 'blue' },
  year_of_discipline: { glyph: 'planet', ink: 'orange' },
  streak_titan: { glyph: 'diamond', ink: 'purple' },
  streak_immortal: { glyph: 'infinity', ink: 'yellow' },
  getting_momentum: { glyph: 'zap', ink: 'yellow' },
  building_habits: { glyph: 'trendingUp', ink: 'green' },
  dedicated: { glyph: 'heart', ink: 'orange' },
  relentless: { glyph: 'flame', ink: 'orange' },
  legendary: { glyph: 'crown', ink: 'yellow' },
  unstoppable: { glyph: 'comet', ink: 'purple' },
  goal_setter: { glyph: 'target', ink: 'blue' },
  goal_crusher: { glyph: 'trophy', ink: 'green' },
  overachiever: { glyph: 'telescope', ink: 'purple' },
  dream_maker: { glyph: 'moonStars', ink: 'yellow' },
  perfect_day: { glyph: 'sun', ink: 'green' },
  perfect_week: { glyph: 'stars', ink: 'purple' },
  perfect_month: { glyph: 'checks', ink: 'blue' },
  early_bird: { glyph: 'sunrise', ink: 'purple' },
  night_owl: { glyph: 'moon', ink: 'blue' },
  comeback: { glyph: 'arrowBackUp', ink: 'green' },
  bad_habit_breaker: { glyph: 'shieldCheck', ink: 'orange' },
} as const satisfies Record<string, { glyph: string; ink: string }>

type KnownArt = (typeof ACHIEVEMENT_ART)[keyof typeof ACHIEVEMENT_ART]
export type AchievementGlyphKey = KnownArt['glyph'] | 'star'
export type AchievementInk = KnownArt['ink']

/** An achievement that this version of the app does not know shows a star. */
export function achievementArt(iconKey: string): { glyph: AchievementGlyphKey; ink: AchievementInk } {
  return Object.hasOwn(ACHIEVEMENT_ART, iconKey) ? ACHIEVEMENT_ART[iconKey as keyof typeof ACHIEVEMENT_ART] : { glyph: 'star', ink: 'blue' }
}

export function filterProgressGoals(
  goals: readonly Goal[],
  filter: ProgressGoalFilter,
): Goal[] {
  if (filter === 'all') return [...goals]
  const status: GoalStatus =
    filter === 'active' ? 'Active' : filter === 'completed' ? 'Completed' : 'Abandoned'
  return goals.filter((goal) => goal.status === status)
}

export function buildGoalMovePositions(
  goals: readonly Goal[],
  goalId: string,
  targetIndex: number,
): GoalPositionItem[] | null {
  const fromIndex = goals.findIndex((goal) => goal.id === goalId)
  const boundedTarget = Math.max(0, Math.min(goals.length - 1, targetIndex))
  if (fromIndex < 0 || fromIndex === boundedTarget) return null

  const reordered = [...goals]
  const [moved] = reordered.splice(fromIndex, 1)
  if (!moved) return null
  reordered.splice(boundedTarget, 0, moved)
  return reordered.map((goal, position) => ({ id: goal.id, position }))
}

export interface ProgressAchievements {
  earned: Achievement[]
  /** Not earned, with a count to show. */
  near: Achievement[]
  rest: Achievement[]
  /** The number of achievements in the three groups. */
  total: number
}

/** The achievements that the progress screen shows, in its three groups. */
export function splitProgressAchievements(achievements: readonly Achievement[]): ProgressAchievements {
  const groups: ProgressAchievements = { earned: [], near: [], rest: [], total: 0 }
  for (const achievement of achievements) {
    if (HIDDEN_ACHIEVEMENT_CATEGORIES.has(achievement.category)) continue
    groups.total += 1
    if (achievement.isEarned) groups.earned.push(achievement)
    else if (achievement.progressCurrent != null && achievement.progressTarget != null) groups.near.push(achievement)
    else groups.rest.push(achievement)
  }
  return groups
}

export function getGamificationLevelTitleKey(level: number): string {
  const index = Math.max(0, Math.min(GAMIFICATION_LEVEL_TITLE_KEYS.length - 1, level - 1))
  return `progressScreen.achievements.levelTitles.${GAMIFICATION_LEVEL_TITLE_KEYS[index]}`
}

type StreakRepairSource = Pick<
  StreakInfo,
  | 'currentStreak'
  | 'isRepairAvailable'
  | 'lastActiveDate'
  | 'longestStreak'
  | 'repairDate'
  | 'repairableGapDates'
>

export type StreakRepairState = {
  dates: string[]
  count: number
  banked: number
  canRepair: boolean
  showGap: boolean
  gapUnavailable: boolean
  bankFull: boolean
}

export function getStreakRepairErrorMessageKey(status: number | undefined):
  'progressScreen.streak.repairError' | 'progressScreen.streak.repairRateLimited' {
  return status === 429
    ? 'progressScreen.streak.repairRateLimited'
    : 'progressScreen.streak.repairError'
}

export function formatStreakDate(date: string, locale: string): string {
  return formatLocaleDate(date, locale, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  })
}

export function formatStreakRepairDates(dates: readonly string[], locale: string): string {
  return formatConjunctionList(dates.map((date) => formatStreakDate(date, locale)), locale)
}

function isApiDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = startOfDay(parseISO(value))
  return isValid(parsed) && format(parsed, 'yyyy-MM-dd') === value
}

export function deriveStreakRepairState({
  streak,
  freezesAvailable,
  banked,
  ceiling,
  now = nowDate(),
  accountTimeZone,
}: {
  streak: StreakRepairSource | null | undefined
  freezesAvailable: number
  banked: number
  ceiling: number
  now?: Date
  accountTimeZone?: string | null
}): StreakRepairState {
  const dates = streak?.repairableGapDates != null
    ? streak.repairableGapDates.filter(isApiDate)
    : streak?.isRepairAvailable === true && isApiDate(streak.repairDate)
      ? [streak.repairDate]
      : []
  const count = dates.length
  const canRepair = count > 0 && freezesAvailable >= count
  const gapUnavailable = count === 0
    && streak?.currentStreak === 1
    && streak.longestStreak > 1
    && streak.lastActiveDate === getAccountToday(accountTimeZone, now)
  return {
    dates,
    count,
    banked,
    canRepair,
    showGap: gapUnavailable || count > 0,
    gapUnavailable,
    bankFull: banked >= ceiling,
  }
}

function getAccountToday(timeZone?: string | null, now = nowDate()): string {
  return formatAPIDateInTimeZone(now, timeZone)
}

export function buildProtectedDayLabels(
  dates: readonly string[],
  locale?: string,
  isFrozenToday = false,
  accountTimeZone?: string | null,
): { id: string; dateLabel: string; isToday: boolean }[] {
  const accountToday = isFrozenToday ? getAccountToday(accountTimeZone) : null
  const protectedDays = [...new Set(dates)].sort((leftDate, rightDate) => {
    if (leftDate === rightDate) return 0
    return leftDate < rightDate ? 1 : -1
  }).flatMap((date) => {
    const parsed = startOfDay(parseISO(date))
    if (!isValid(parsed)) return []
    return [{
      id: date,
      dateLabel: locale ? getDateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(parsed) : format(parsed, 'yyyy-MM-dd'),
    }]
  })
  return protectedDays.map((day) => ({ ...day, isToday: isFrozenToday && day.id === accountToday }))
}

/** The full order of the goals after a person moved the goals of one view: the other goals keep their places. */
export function mergeViewGoalOrder(goals: readonly Goal[], view: readonly Goal[], moved: readonly Goal[]): Goal[] {
  const queue = [...moved]
  return goals.map((goal) => (view.some((item) => item.id === goal.id) ? (queue.shift() ?? goal) : goal))
}
