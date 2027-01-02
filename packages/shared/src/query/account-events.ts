import type { Query, QueryClient } from '@tanstack/query-core'
import type { AccountChange, AccountEventPayload } from '../types/account-event'
import type { Profile } from '../types/profile'
import {
  checklistTemplateKeys, gamificationKeys, goalKeys, habitKeys,
  notificationKeys, profileKeys, tagKeys,
} from './keys'
import { QUERY_STALE_TIMES } from './options'
import { refetchHabitLists, type HabitListClient } from './habit-cache'
import type { ParsedAccountEvent } from './account-event-stream'

type QueryKey = readonly unknown[]
type AccountEventClient = HabitListClient & Partial<Pick<QueryClient, 'setQueryData'>>

const TODAY_KEYS: QueryKey[] = [
  habitKeys.all, goalKeys.all, tagKeys.all, checklistTemplateKeys.all,
  profileKeys.all, gamificationKeys.all, notificationKeys.all,
]

export function configureAccountQueryDefaults(queryClient: Pick<QueryClient, 'setQueryDefaults'>): void {
  for (const queryKey of TODAY_KEYS) {
    queryClient.setQueryDefaults(queryKey, { refetchOnWindowFocus: false })
  }
}

export function accountChangeQueryKeys(change: AccountChange): QueryKey[] {
  switch (change.kind) {
    case 'habit':
    case 'habitLog':
      return [habitKeys.all, goalKeys.all, gamificationKeys.all]
    case 'goal':
    case 'goalProgress':
      return [goalKeys.all, habitKeys.all, gamificationKeys.all]
    case 'tag':
      return [tagKeys.all, habitKeys.all]
    case 'checklistTemplate':
      return [checklistTemplateKeys.all]
    case 'notification':
      return [notificationKeys.all]
    case 'profile':
      return [profileKeys.all, habitKeys.all, gamificationKeys.all]
    default:
      return TODAY_KEYS
  }
}

export function invalidateAccountEvent(
  queryClient: AccountEventClient,
  event: { type: 'changes' | 'resync'; payload: AccountEventPayload },
  connectionId: string | null,
): void {
  if (event.type === 'changes' && event.payload.origin === connectionId && connectionId) return
  if (event.type === 'changes') {
    for (const change of event.payload.changes) {
      const { showGeneralOnToday } = change
      if (change.kind === 'profile' && showGeneralOnToday !== undefined) {
        queryClient.setQueryData?.<Profile>(profileKeys.detail(), (profile) =>
          profile ? { ...profile, showGeneralOnToday } : profile)
      }
    }
  }
  const keys = event.type === 'resync'
    ? TODAY_KEYS
    : event.payload.changes.flatMap(accountChangeQueryKeys)
  const unique = new Map(keys.map((key) => [JSON.stringify(key), key]))
  for (const queryKey of unique.values()) {
    if (queryKey === habitKeys.all) void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
    else void queryClient.invalidateQueries({ queryKey })
  }
}

/**
 * Sends an event of the account stream where it belongs. A `conversation` event of another device, a `resync` and a new
 * connection read the newest turns of the open conversation; the account data reads only what a `changes` event names.
 */
export function applyAccountEvent(
  queryClient: AccountEventClient,
  event: ParsedAccountEvent,
  connectionId: string | null,
  syncConversation: () => void,
): void {
  if (event.type === 'ready') {
    syncConversation()
    return
  }
  if (event.type !== 'conversation') invalidateAccountEvent(queryClient, { type: event.type, payload: event.payload }, connectionId)
  if (event.type === 'resync' || (event.type === 'conversation' && !(connectionId && event.payload.origin === connectionId))) syncConversation()
}

/**
 * Reads the account data from before `coveredSince` again. A replay cursor covers each change, so then only the
 * profile past its stale time is read again: its AI usage starts over at midnight, and no change event tells that.
 */
export function invalidateAccountQueriesBefore(
  queryClient: Pick<QueryClient, 'getQueryCache' | 'invalidateQueries'>,
  coveredSince: number,
  hasReplayCursor = false,
): void {
  const isStaleProfile = (query: Query) =>
    query.queryKey[0] === profileKeys.all[0] && query.isStaleByTime(QUERY_STALE_TIMES.profile)
  const predicate = (query: Query) =>
    query.state.dataUpdatedAt > 0
      && query.state.fetchStatus === 'idle'
      && ((!hasReplayCursor && query.state.dataUpdatedAt < coveredSince) || isStaleProfile(query))
  const queryKeys = hasReplayCursor ? [profileKeys.all] : TODAY_KEYS
  for (const queryKey of queryKeys) {
    if (queryClient.getQueryCache().findAll({ queryKey, predicate }).length > 0) {
      void queryClient.invalidateQueries({ queryKey, predicate })
    }
  }
}

export function invalidateAccountQueriesAtFailure(
  queryClient: Pick<QueryClient, 'getQueryCache' | 'invalidateQueries'>,
  failedAt: number,
  signal: AbortSignal,
): void {
  const queryCache = queryClient.getQueryCache()
  const inFlight = new Map(TODAY_KEYS
    .flatMap((queryKey) => queryCache.findAll({ queryKey, fetchStatus: 'fetching' }))
    .map((query) => [query.queryHash, query]))
  invalidateAccountQueriesBefore(queryClient, failedAt)
  if (inFlight.size === 0 || signal.aborted) return
  const unsubscribe = queryCache.subscribe((event) => {
    const query = inFlight.get(event.query.queryHash)
    if (query !== event.query) return
    if (event.type === 'removed') inFlight.delete(query.queryHash)
    if (event.type === 'updated' && query.state.fetchStatus === 'idle') {
      inFlight.delete(query.queryHash)
      if (event.action.type !== 'setState') void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true })
    }
    if (inFlight.size > 0) return
    unsubscribe()
    signal.removeEventListener('abort', unsubscribe)
  })
  signal.addEventListener('abort', unsubscribe, { once: true })
}
