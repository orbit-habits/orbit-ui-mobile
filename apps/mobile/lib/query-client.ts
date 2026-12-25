import { captureException } from '@sentry/react-native'
import { extractBackendStatus, getAccountDay, getTodayBoundary, isNetworkUnavailableError } from '@orbit/shared/utils'
import { configKeys, configureAccountQueryDefaults, habitKeys, profileKeys, shouldRetryQuery, queryRetryDelay } from '@orbit/shared/query'
import type { HabitsFilter } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { QueryClient, QueryCache, focusManager, onlineManager } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import Storage from 'expo-sqlite/kv-store'
import { AppState, type AppStateStatus } from 'react-native'
import NetInfo from '@react-native-community/netinfo'

focusManager.setEventListener((handleFocus) => {
  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
    handleFocus(status === 'active')
  })
  return () => subscription.remove()
})

onlineManager.setEventListener((setOnline) => {
  return NetInfo.addEventListener((state) => {
    setOnline(!!state.isConnected)
  })
})

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.queryKey[0] === configKeys.all[0] && extractBackendStatus(error) !== 401 && !isNetworkUnavailableError(error)) captureException(error)
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 60 * 24,
      // WHY: The default mode pauses a query while the device reports no network, so a page with no saved data shows neither data nor an error. The read runs, fails at once and the page shows its error state. https://tanstack.com/query/v5/docs/framework/react/guides/network-mode
      networkMode: 'always',
      retry: (failureCount, error) => onlineManager.isOnline() && shouldRetryQuery(failureCount, error),
      retryDelay: queryRetryDelay,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    mutations: {
      retry: false,
      // WHY: The default mode pauses an offline mutation in memory, so queueOrExecute never writes it to SQLite. https://tanstack.com/query/v5/docs/framework/react/guides/network-mode
      networkMode: 'always',
    },
  },
})

configureAccountQueryDefaults(queryClient)

const CACHE_KEY_PREFIX = '@orbit/query-cache'
const LEGACY_CACHE_KEY = '@orbit/query-cache'

/**
 * Restored entries bypass hook validation. Bump this version when a persisted
 * response schema changes shape or adds validation so restore discards older
 * caches containing responses the current UI cannot trust.
 */
export const QUERY_CACHE_VERSION = 5

const MAX_AGE_BEHIND_NEWEST_MS = 1000 * 60 * 60 * 24 * 30

let cacheScopeUserId: string | null = null
let cacheDeletionCount = 0

function getCacheKey(): string | null {
  return cacheScopeUserId ? `${CACHE_KEY_PREFIX}:${cacheScopeUserId}` : null
}

async function deletePersistedCache(key: string | null): Promise<void> {
  cacheDeletionCount += 1
  const deletions = [AsyncStorage.removeItem(LEGACY_CACHE_KEY)]
  if (key) deletions.push(Storage.removeItem(key), AsyncStorage.removeItem(key))
  for (const deletion of await Promise.allSettled(deletions)) {
    if (deletion.status === 'rejected') captureException(deletion.reason)
  }
}

/**
 * Scopes the persisted query cache to a user so an account never restores
 * another account's cached data. Pass the userId on login, or null on logout.
 * Switching scope clears the previous account's persisted cache.
 */
export async function setQueryCacheScope(userId: string | null): Promise<void> {
  if (cacheScopeUserId === userId) return
  const previousKey = getCacheKey()
  cacheScopeUserId = userId
  await deletePersistedCache(previousKey)
}

interface SavedEntry {
  queryKey: readonly unknown[]
  state: { data: unknown; dataUpdatedAt: number }
}

function getSingleListDay(queryKey: readonly unknown[]): string | null {
  if (queryKey[0] !== habitKeys.all[0] || queryKey[1] !== habitKeys.lists()[1]) return null
  const { dateFrom, dateTo } = (queryKey[2] ?? {}) as HabitsFilter
  return dateFrom && dateFrom === dateTo ? dateFrom : null
}

function keepLoggableDays(entries: SavedEntry[], newestUpdate: number): SavedEntry[] {
  const newestListDay = entries.reduce((latest, { queryKey }) => {
    const day = getSingleListDay(queryKey)
    return day !== null && day > latest ? day : latest
  }, '')
  const updateDay = getAccountDay(new Date(newestUpdate), queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone)
  // WHY: An offline log is newer than every loaded day, so the days count from the last day that the phone loaded: https://github.com/thomasluizon/orbit-tickets/issues/2910
  const lastDay = newestListDay < updateDay ? newestListDay : updateDay
  return entries.filter(({ queryKey }) => {
    const day = getSingleListDay(queryKey)
    return day === null || getTodayBoundary(day, lastDay) !== 'read-only'
  })
}

export async function persistQueryCache({ discardHabitSearches = false } = {}): Promise<void> {
  if (discardHabitSearches) {
    const filters = { queryKey: habitKeys.searches() }
    for (const query of queryClient.getQueryCache().findAll(filters)) query.reset()
    queryClient.removeQueries(filters)
  }
  const key = getCacheKey()
  if (!key) return
  try {
    const cache = queryClient.getQueryCache().getAll()
    const serializable: SavedEntry[] = []
    for (const query of cache) {
      if (query.state.data === undefined) continue
      if (query.queryKey[0] === configKeys.all[0]) continue
      serializable.push({
        queryKey: query.queryKey,
        state: {
          data: query.state.data,
          dataUpdatedAt: query.state.dataUpdatedAt,
        },
      })
    }
    // WHY: The age counts from the newest entry and not from today, so a device that stays offline keeps its last data: https://github.com/thomasluizon/orbit-tickets/issues/2910
    const newest = serializable.reduce((latest, entry) => Math.max(latest, entry.state.dataUpdatedAt), 0)
    const entries = keepLoggableDays(serializable.filter((entry) => newest - entry.state.dataUpdatedAt <= MAX_AGE_BEHIND_NEWEST_MS), newest)
    await Storage.setItem(key, JSON.stringify({ version: QUERY_CACHE_VERSION, entries }))
  } catch (error) {
    captureException(error)
  }
}

export async function clearPersistedQueryCache(): Promise<void> {
  await deletePersistedCache(getCacheKey())
}

/** Tells whether a start of this account has saved content to show. */
export async function hasPersistedQueryCache(userId: string): Promise<boolean> {
  try {
    return (await Storage.getAllKeys()).includes(`${CACHE_KEY_PREFIX}:${userId}`)
  } catch (error) {
    captureException(error)
    return false
  }
}

function liveQueryIsAsNew(queryKey: readonly unknown[], persistedUpdatedAt: number): boolean {
  return (queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0) >= persistedUpdatedAt
}

async function readPersistedCache(key: string): Promise<string | null> {
  const deletionsAtStart = cacheDeletionCount
  const stored = await Storage.getItem(key)
  let previous: string | null = null
  if (stored === null) {
    try {
      previous = await AsyncStorage.getItem(key)
    } catch {
      // WHY: Android cannot read a row over its 2 MB CursorWindow, so this value is lost and each start would fail on it again: https://github.com/thomasluizon/orbit-tickets/issues/2910
    }
  }
  // WHY: A logout during the reads already deleted the cache, so a write here would bring it back: https://github.com/thomasluizon/orbit-tickets/issues/2910
  if (deletionsAtStart !== cacheDeletionCount) return null
  try {
    if (previous !== null) await Storage.setItem(key, previous)
    await AsyncStorage.removeItem(key)
  } catch (error) {
    captureException(error)
  }
  return stored ?? previous
}

export async function restoreQueryCache(): Promise<void> {
  const key = getCacheKey()
  if (!key) return
  const deletionsAtStart = cacheDeletionCount
  try {
    const raw = await readPersistedCache(key)
    // WHY: A refused token refresh can end the session during the read, and its saved data must not come back: https://datatracker.ietf.org/doc/html/rfc6749#section-5.2
    if (!raw || deletionsAtStart !== cacheDeletionCount) return
    const parsed = JSON.parse(raw) as {
      version?: number
      entries?: { queryKey: unknown[]; state: { data: unknown; dataUpdatedAt: number } }[]
    }
    if (parsed.version !== QUERY_CACHE_VERSION || !Array.isArray(parsed.entries)) {
      await Storage.removeItem(key)
      return
    }
    for (const entry of parsed.entries) {
      if (entry.queryKey[0] === configKeys.all[0]) continue
      if (liveQueryIsAsNew(entry.queryKey, entry.state.dataUpdatedAt)) continue
      queryClient.setQueryData(entry.queryKey, entry.state.data, {
        updatedAt: entry.state.dataUpdatedAt,
      })
    }
  } catch (error) {
    captureException(error)
  }
}
