import type { ChatResponse } from '../types/chat'
import type { Profile } from '../types/profile'
import { isCancelledError, type QueryClient } from '@tanstack/query-core'
import {
  apiKeyKeys,
  calendarKeys,
  gamificationKeys,
  goalKeys,
  habitKeys,
  notificationKeys,
  profileKeys,
  referralKeys,
  subscriptionKeys,
  tagKeys,
} from '../query/keys'
import { refetchHabitLists, waitForHabitListWrites } from '../query/habit-cache'
import type {
  ActionResult,
} from '../types/index'
import { extractBackendStatus } from '../utils/error-utils'
import {
  resolveUpgradeEntitlementDenial,
  type UpgradeEntitlementResolution,
} from '../utils/upgrade'

const CHAT_HABIT_ACTION_TYPES: ReadonlySet<string> = new Set([
  'CreateHabit',
  'LogHabit',
  'UpdateHabit',
  'DeleteHabit',
  'SkipHabit',
  'BulkLogHabits',
  'BulkSkipHabits',
  'CreateSubHabit',
  'AssignTags',
  'DuplicateHabit',
  'MoveHabit',
  'SuggestBreakdown',
  'ReorderHabits',
  'UnlogHabit',
])

export const CHAT_GOAL_ACTION_TYPES: ReadonlySet<string> = new Set([
  'CreateGoal',
  'UpdateGoal',
  'DeleteGoal',
  'UpdateGoalProgress',
  'UpdateGoalStatus',
  'LinkHabitsToGoal',
  'ReorderGoals',
])

const CHAT_TAG_ACTION_TYPES: ReadonlySet<string> = new Set([
  'CreateTag',
  'UpdateTag',
  'DeleteTag',
])

export const CHAT_DRAFT_STORAGE_KEY = 'orbit-chat-draft'

export function sendInConversation(
  conversation: { astraConversationOpen: boolean; setAstraConversationOpen: (open: boolean) => void },
  send: () => Promise<boolean>,
): Promise<boolean> {
  if (!conversation.astraConversationOpen) conversation.setAstraConversationOpen(true)
  return send()
}

const AGENT_INVALIDATION_KEY_FAMILIES: readonly (readonly unknown[])[] = [
  habitKeys.all,
  goalKeys.all,
  profileKeys.all,
  tagKeys.all,
  notificationKeys.all,
  calendarKeys.all,
  gamificationKeys.all,
  subscriptionKeys.all,
  referralKeys.all,
  apiKeyKeys.all,
]

export async function invalidateAgentQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all(
    AGENT_INVALIDATION_KEY_FAMILIES.map((queryKey) =>
      queryKey === habitKeys.all ? refetchHabitLists(queryClient, { queryKey: habitKeys.all }) : queryClient.invalidateQueries({ queryKey }),
    ),
  )
}

/**
 * A cached detail, metrics or logs query of an entity that is gone answers 404 for good. It is not a failure of the refresh:
 * it would hold the reconciliation pending, and every next send with it, for as long as the query stays cached.
 */
export async function reconcileAgentQueries(queryClient: QueryClient): Promise<void> {
  reconcilingAgentQueries += 1
  try {
    await refetchAgentQueries(queryClient)
  } finally {
    reconcilingAgentQueries -= 1
  }
}

let reconcilingAgentQueries = 0

/** True while the chat refresh refetches cached queries, so a read of an entity that is gone does not toast over the conversation. */
export function isReconcilingAgentQueries(): boolean {
  return reconcilingAgentQueries > 0
}

async function refetchAgentQueries(queryClient: QueryClient): Promise<void> {
  await waitForHabitListWrites(queryClient)
  const queries = AGENT_INVALIDATION_KEY_FAMILIES.flatMap((queryKey) => {
    void queryClient.invalidateQueries({ queryKey, refetchType: 'none' })
    return queryClient.getQueryCache().findAll({ queryKey, predicate: (query) => query.options.queryFn !== undefined || query.getObserversCount() > 0 })
  })
  const results = await Promise.allSettled(
    queries.map((query) => queryClient.refetchQueries({ queryKey: query.queryKey, exact: true }, { throwOnError: true })),
  )
  const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected' && !isCancelledError(result.reason) && extractBackendStatus(result.reason) !== 404)
  if (failed) throw failed.reason instanceof Error ? failed.reason : new Error(String(failed.reason))
}

type SendFailureKind = 'upgrade' | 'timeout' | 'limit' | 'dailyBudget' | 'generic'

interface SendFailureInput {
  status?: number | null
  code?: string | null
  reason?: string | null
}

interface SendFailureClassification {
  kind: SendFailureKind
  reason: string
  upgrade: UpgradeEntitlementResolution
}

/**
 * Folds a normalized send failure (`{ status, code, reason }`) into the action
 * the composer should take. Web passes the Server Action's discriminated-union
 * status; mobile maps its thrown `apiClient` error into the same shape first.
 */
export function classifySendFailure(input: SendFailureInput): SendFailureClassification {
  const upgrade = resolveUpgradeEntitlementDenial(input)
  const reason = input.reason?.trim() ?? ''

  if (input.code === 'AI_DAILY_BUDGET_EXCEEDED') return { kind: 'dailyBudget', reason, upgrade }

  if (input.status === 403 && input.code === 'PAY_GATE' && /(?:daily|weekly) ai message limit|limite (?:diário|semanal) de mensagens de ia/i.test(reason)) {
    return { kind: 'limit', reason, upgrade }
  }
  if (upgrade.shouldUpgrade) {
    return { kind: 'upgrade', reason, upgrade }
  }
  if (input.status === 408) {
    return { kind: 'timeout', reason, upgrade }
  }
  if (input.status === 403) {
    return { kind: 'limit', reason, upgrade }
  }
  return { kind: 'generic', reason, upgrade }
}

interface ActionInvalidations {
  habits: boolean
  goals: boolean
  tags: boolean
}

/**
 * Determines which list caches to invalidate from a chat turn's successful
 * actions. Returns `false` for all when there were no successful actions. Tag
 * mutations also flag `habits` because habit rows render tag chips.
 */
export function selectActionInvalidations(
  actions: readonly ActionResult[] | undefined,
): ActionInvalidations {
  const hasSuccess = actions?.some((action) => action.status === 'Success') ?? false
  if (!hasSuccess) {
    return { habits: false, goals: false, tags: false }
  }
  const tags = actions?.some((action) => CHAT_TAG_ACTION_TYPES.has(action.type)) ?? false
  return {
    habits:
      tags || (actions?.some((action) => CHAT_HABIT_ACTION_TYPES.has(action.type)) ?? false),
    goals: actions?.some((action) => CHAT_GOAL_ACTION_TYPES.has(action.type)) ?? false,
    tags,
  }
}

export async function settleChatResponse(queryClient: QueryClient, response: ChatResponse, messageCost: 0 | 1): Promise<void> {
  if (messageCost && response.messageAllowanceConsumed !== false) queryClient.setQueryData<Profile>(profileKeys.detail(), current =>
    current ? { ...current, aiMessagesUsed: current.aiMessagesUsed + messageCost } : current,
  )
  const invalidations = selectActionInvalidations(response.actions)
  if (invalidations.habits || invalidations.tags) void queryClient.invalidateQueries({ queryKey: habitKeys.searches() })
  if (invalidations.habits) {
    void refetchHabitLists(queryClient)
    void queryClient.invalidateQueries({ queryKey: profileKeys.all })
  }
  if (invalidations.goals) void queryClient.invalidateQueries({ queryKey: goalKeys.lists() })
  if (invalidations.tags) void queryClient.invalidateQueries({ queryKey: tagKeys.lists() })
  if (response.operations?.some(operation => operation.status === 'Succeeded')) await invalidateAgentQueries(queryClient)
}
