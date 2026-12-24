import type { HabitDetail, NormalizedHabit } from '../types/habit'
import type { Profile } from '../types/profile'
import { isHabitDoneForRange } from '../utils/habit-visibility'
import { getReturningInterval } from '../utils/returning-interval'


export type ComposerChipSurface = 'today' | 'calendar' | 'progress' | 'profile' | 'habitDetail'
export type ComposerChipStatus = 'loading' | 'error' | 'success'
export type ComposerChip = {
  id: string
  key: string
  params?: { title: string }
  promptKey?: string
  label?: string
  prompt?: string
}

type ChipHabit = Pick<NormalizedHabit, 'title' | 'isCompleted' | 'isLoggedInRange' | 'isOverdue' | 'hasSubHabits' | 'isBadHabit' | 'linkedGoals'>
type ChipProfile = Pick<Profile, 'aiSummaryEnabled' | 'hasGoogleConnection' | 'currentStreak' | 'longestStreak' | 'lastCompletionDate' | 'timeZone'>
type DetailHabit = Pick<HabitDetail, 'title' | 'checklistItems'>

export type ComposerChipState = {
  surface: ComposerChipSurface
  status: ComposerChipStatus
  habits: readonly ChipHabit[]
  totalHabitCount: number | null
  selectedDateIsToday?: boolean
  profile: ChipProfile | null
  detailHabit?: DetailHabit | null
  contextualSuggestion?: { id: string; label: string; prompt: string } | null
  now?: Date
}

const chip = (id: string, params?: { title: string }): ComposerChip => ({
  id,
  key: `shell.composer.chips.${id}`,
  ...(params ? { params, promptKey: `shell.composer.prompts.${id}` } : {}),
})

export function resolveComposerChipStatus(surface: ComposerChipSurface, state: {
  habitsError: boolean
  habitsReady: boolean
  detailError: boolean
  detailReady: boolean
  calendarError: boolean
}): ComposerChipStatus {
  if (surface === 'calendar') return state.calendarError ? 'error' : 'success'
  if (surface === 'habitDetail') {
    if (state.detailError) return 'error'
    return state.detailReady ? 'success' : 'loading'
  }
  if (state.habitsError) return 'error'
  return state.habitsReady ? 'success' : 'loading'
}

function todayChips(state: ComposerChipState): ComposerChip[] {
  if (state.status !== 'success' || !state.profile || state.totalHabitCount === null) return []
  const { habits, profile } = state
  if (state.totalHabitCount === 0) {
    return [
      { ...chip('today.buildMorningRoutine'), promptKey: 'shell.composer.prompts.today.buildMorningRoutine' },
      chip('today.startOneHabit'), chip('today.suggestThreeHabits'), chip('today.createEveningHabit'),
    ]
  }
  const returning = (state.selectedDateIsToday ?? true)
    ? getReturningInterval(profile.lastCompletionDate, profile.timeZone, state.now)
    : null
  if (returning) {
    const firstHabit = habits.find((habit) => !habit.isBadHabit)
    return [
      chip('today.logLastDays'), chip('today.resumeHabits'), chip('today.cutToTwo'),
      chip('today.changeTimes'), chip('today.pauseWhatDoesNotFit'),
      ...(firstHabit ? [chip('today.keepOnlyHabit', { title: firstHabit.title })] : []),
    ]
  }
  const isOpen = (habit: ChipHabit) => !habit.isBadHabit && !isHabitDoneForRange(habit)
  const pending = habits.find((habit) => isOpen(habit) && !habit.isOverdue) ?? habits.find(isOpen)
  if (!pending) {
    const parent = habits.find((habit) => habit.hasSubHabits)
    return [chip('today.logYesterday'), chip('today.createEveningHabit'), chip('today.changeTimes'), ...(parent ? [chip('today.reviewHabit', { title: parent.title })] : [])]
  }
  const overdue = habits.find((habit) => habit.isOverdue && isOpen(habit))
  const parent = habits.find((habit) => habit.hasSubHabits && isOpen(habit))
  const log = chip('today.logHabit', { title: pending.title })
  const streakAtRisk = (state.selectedDateIsToday ?? true) && profile.currentStreak > 0 && !habits.some((habit) => !habit.isBadHabit && isHabitDoneForRange(habit))
  const candidates = [
    ...(streakAtRisk ? [log] : []),
    ...(overdue ? [chip('today.moveOverdue', { title: overdue.title })] : []),
    ...(streakAtRisk ? [] : [log]),
    chip('today.logYesterday'),
    chip('today.pushTomorrow'),
    ...(parent ? [chip('today.trimHabit', { title: parent.title })] : []),
    chip('today.createMorningHabit'),
  ]
  return candidates
}

function requestedGoalChips(contextual: ComposerChipState['contextualSuggestion']): ComposerChip[] {
  const isGoalDetailRequest = contextual?.id.startsWith('goal-detail:')
  return contextual && (contextual.id === 'progress-create-goal' || isGoalDetailRequest) ? [{
    id: contextual.id, key: isGoalDetailRequest ? 'goals.detail.askAstraEyebrow' : 'progressScreen.goals.createAction',
    label: contextual.label, prompt: contextual.prompt,
  }] : []
}

function progressChips(state: ComposerChipState): ComposerChip[] {
  if (!state.profile) return []
  const requested = requestedGoalChips(state.contextualSuggestion)
  if (state.status !== 'success' && !requested.length) return []
  const noGoal = state.status === 'success' ? state.habits.find((habit) => !habit.linkedGoals?.length) : undefined
  const withGoal = state.status === 'success' && state.habits.some((habit) => Boolean(habit.linkedGoals?.length))
  const candidates = [
    ...(noGoal ? [chip('progress.createGoal', { title: noGoal.title })] : []),
    ...(state.profile.currentStreak === 0 && state.profile.longestStreak > 0 ? [chip('progress.brokenStreak')] : []),
    ...(withGoal ? [chip('progress.trimGoals')] : []),
    chip('progress.stuckThisWeek'),
  ]
  if (candidates.length < 3) candidates.push(chip('today.logYesterday'))
  if (candidates.length < 3) candidates.push(chip('today.createMorningHabit'))
  return requested.length ? [...requested, ...candidates.slice(0, 3)] : candidates
}

export function buildComposerChips(state: ComposerChipState): ComposerChip[] {
  if (!state.profile) return []
  if (state.contextualSuggestion?.id.startsWith('goal-detail:')) return progressChips(state)
  switch (state.surface) {
    case 'today': return todayChips(state)
    case 'calendar': return state.status === 'error' ? [] : [
      chip('today.logYesterday'), chip('calendar.slippedThisWeek'), chip('today.changeTimes'),
      ...(state.profile.hasGoogleConnection ? [chip('calendar.syncCalendar')] : []),
    ]
    case 'progress': return progressChips(state)
    case 'profile': return [
      chip('profile.changeTimezone'),
      ...(state.profile.aiSummaryEnabled ? [chip('profile.turnOffSummary')] : []),
      chip('profile.seePlan'), chip('profile.exportData'),
    ]
    case 'habitDetail': {
      if (state.status !== 'success' || !state.detailHabit) return []
      return [
        chip('habitDetail.pauseThisWeek', { title: state.detailHabit.title }), chip('habitDetail.rename', { title: state.detailHabit.title }),
      ]
    }
  }
}

export function resolveComposerChipSurface(pathname: string): ComposerChipSurface {
  if (pathname.startsWith('/habits/') && pathname !== '/habits/new') return 'habitDetail'
  if (pathname === '/calendar') return 'calendar'
  if (pathname === '/progress') return 'progress'
  if (pathname === '/profile') return 'profile'
  return 'today'
}

