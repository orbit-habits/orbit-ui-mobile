import type { ProactiveItem } from '../types/proactive'
import { shouldShowTodayAiSurface } from './notification-actions'
import type { ReturningInterval } from './returning-interval'

type TodayAiLine = { text: string; destination: string } & ({ item: ProactiveItem } | { item: null })
type ProactiveActionLabelKey = `proactive.actions.${'morningPlan' | 'eveningCheckin' | 'restartAfterMiss' | 'busyCalendarDay' | 'goalBehind' | 'weeklyReview'}` | 'shell.composer.send'

interface TodayAiState {
  isTodaySelected: boolean
  inDrillOrSurface: boolean
  item: ProactiveItem | null
  returning: ReturningInterval | null
}

type TodayAiTranslate = (key: 'todayAi.openConversation' | 'todayAi.viewProgress' | 'todayAi.guided.returning') => string

export function getTodayAiSlot(state: TodayAiState, translate: TodayAiTranslate): TodayAiLine | 'summary' | null {
  return getTodayAiLine(state, translate) ?? (shouldShowTodayAiSurface(state) ? 'summary' : null)
}

/** The line after a gap never counts days: a gap beyond the window shows the same sentence as a gap inside it. */
export function getTodayAiLine(state: TodayAiState, translate: TodayAiTranslate): TodayAiLine | null {
  if (!shouldShowTodayAiSurface(state)) return null
  if (state.item) return { text: state.item.text, destination: translate('todayAi.openConversation'), item: state.item }
  if (!state.returning) return null
  return {
    text: translate('todayAi.guided.returning'),
    destination: translate('todayAi.viewProgress'),
    item: null,
  }
}

export function proactiveActionLabelKey(trigger: string): ProactiveActionLabelKey {
  switch (trigger) {
    case 'MorningPlan': return 'proactive.actions.morningPlan'
    case 'EveningCheckin': return 'proactive.actions.eveningCheckin'
    case 'RestartAfterMiss': return 'proactive.actions.restartAfterMiss'
    case 'BusyCalendarDay': return 'proactive.actions.busyCalendarDay'
    case 'GoalBehind': return 'proactive.actions.goalBehind'
    case 'WeeklyReview': return 'proactive.actions.weeklyReview'
    default: return 'shell.composer.send'
  }
}

export function getProactiveActionReason(state: {
  ended: boolean
  online: boolean
  atLimit: boolean
  busy: boolean
  failed: boolean
}): 'proactive.ended' | 'shell.composer.offline.reason' | 'shell.composer.limit.reason' | 'shell.composer.busy.reason' | 'chat.sendError' | null {
  if (state.ended) return 'proactive.ended'
  if (!state.online) return 'shell.composer.offline.reason'
  if (state.atLimit) return 'shell.composer.limit.reason'
  if (state.busy) return 'shell.composer.busy.reason'
  return state.failed ? 'chat.sendError' : null
}
