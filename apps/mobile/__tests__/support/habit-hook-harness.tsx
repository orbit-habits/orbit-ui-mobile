import React from 'react'
import { afterEach, beforeEach, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { SQLInputValue } from 'node:sqlite'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import type { HabitScheduleItem, LogHabitResponse, PaginatedResponse } from '@orbit/shared/types/habit'
import { setAccountId } from '@/lib/account-scope'
import { cancelScheduledFlush } from '@/lib/offline-mutations'
import { clear as clearOfflineQueue } from '@/lib/offline-queue'
import { setCachedConnectivity } from '@/lib/offline-runtime'
import { clearOfflineState } from '@/lib/offline-state'
import { queryClient as appQueryClient } from '@/lib/query-client'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { useReviewReminderStore } from '@/stores/review-reminder-store'
import { useUIStore } from '@/stores/ui-store'

const boundary = await vi.hoisted(async () => {
  const defaultUuid = '11111111-1111-4111-8111-111111111111'
  const { DatabaseSync } = await import('node:sqlite')
  return {
    defaultUuid,
    database: new DatabaseSync(':memory:'),
    storage: new Map<string, string>(),
    netListeners: new Set<(state: { isConnected: boolean | null; isInternetReachable: boolean | null }) => void>(),
    online: true,
    uuid: defaultUuid,
  }
})

vi.mock('expo-crypto', () => ({ randomUUID: () => boundary.uuid }))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => Promise.resolve(boundary.storage.get(key) ?? null),
    setItem: (key: string, value: string) => { boundary.storage.set(key, value); return Promise.resolve() },
    removeItem: (key: string) => { boundary.storage.delete(key); return Promise.resolve() },
    clear: () => { boundary.storage.clear(); return Promise.resolve() },
    multiGet: (keys: string[]) => Promise.resolve(keys.map((key) => [key, boundary.storage.get(key) ?? null] as const)),
    multiSet: (entries: [string, string][]) => { for (const [key, value] of entries) boundary.storage.set(key, value); return Promise.resolve() },
    multiRemove: (keys: string[]) => { for (const key of keys) boundary.storage.delete(key); return Promise.resolve() },
  },
}))

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: (listener: (state: { isConnected: boolean | null; isInternetReachable: boolean | null }) => void) => {
      boundary.netListeners.add(listener)
      return () => { boundary.netListeners.delete(listener) }
    },
    fetch: () => Promise.resolve({ isConnected: boundary.online, isInternetReachable: boundary.online }),
  },
}))

vi.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execSync: (sql: string) => boundary.database.exec(sql),
    runSync: (sql: string, params: SQLInputValue[] = []) => { boundary.database.prepare(sql).run(...params) },
    getAllSync: (sql: string, params: SQLInputValue[] = []) => boundary.database.prepare(sql).all(...params),
    getFirstSync: (sql: string, params: SQLInputValue[] = []) => boundary.database.prepare(sql).get(...params) ?? null,
    withTransactionSync: (task: () => void) => {
      boundary.database.exec('BEGIN')
      try { task(); boundary.database.exec('COMMIT') } catch (error) { boundary.database.exec('ROLLBACK'); throw error }
    },
  }),
}))

export const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
export const asyncStorageMap = boundary.storage

export interface RecordedRequest { method: string; path: string; search: string; body: unknown; headers: Headers }
export type FetchRouteHandler = (request: RecordedRequest) => Response | Promise<Response>

function HookProbe<T>({ useHook, onRender }: Readonly<{ useHook: () => T; onRender: (value: T) => void }>) {
  onRender(useHook())
  return null
}

export function setOnline(online: boolean): void {
  boundary.online = online
  setCachedConnectivity(online)
  onlineManager.setOnline(online)
}

export function makeHabit(overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  const dueDate = overrides.dueDate ?? '2025-01-01'
  return createMockHabitScheduleItem({ position: 0, dueDate, scheduledDates: [dueDate], ...overrides })
}

export const makeHabitPage = (items: HabitScheduleItem[], totalCount = items.length): PaginatedResponse<HabitScheduleItem> =>
  ({ items, page: 1, pageSize: 50, totalCount, totalPages: 1 })

export const makeLogResponse = (logId: string, overrides: Partial<LogHabitResponse> = {}): LogHabitResponse =>
  ({ logId, isFirstCompletionToday: false, currentStreak: 1, ...overrides })

export function createGate() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => { release = resolve })
  return { promise, release }
}

export function installHabitHookHarness() {
  let client = new QueryClient()
  const requests: RecordedRequest[] = []
  const routes = new Map<string, FetchRouteHandler>()
  const mounted: ReactTestRenderer[] = []

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(PINNED_TEST_TIME)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { networkMode } = appQueryClient.getDefaultOptions().mutations ?? {}
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, networkMode } } })
    requests.length = 0
    routes.clear()
    routes.set(`GET ${API.profile.get}`, () => Response.json(createMockProfile({ timeZone: 'UTC' })))
    routes.set(`GET ${API.habits.widget}`, () => Response.json([]))
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = typeof init?.body === 'string' && init.body.length > 0 ? (JSON.parse(init.body) as unknown) : null
      const recorded: RecordedRequest = { method, path: url.pathname, search: url.search, body, headers: new Headers(init?.headers) }
      requests.push(recorded)
      if (!boundary.online) return Promise.reject(new TypeError('Network request failed'))
      const handler = routes.get(`${method} ${url.pathname}`)
      return handler ? Promise.resolve(handler(recorded)) : Promise.reject(new Error(`Unexpected request: ${method} ${url.pathname}`))
    })
    boundary.storage.clear()
    boundary.uuid = boundary.defaultUuid
    setOnline(true)
    advanceAccountGeneration()
    setAccountId('user-1')
    await setToken('access-token')
    useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
    cancelScheduledFlush()
    clearOfflineQueue()
    await clearOfflineState()
    useUIStore.setState(useUIStore.getInitialState(), true)
    useAppToastStore.setState(useAppToastStore.getInitialState(), true)
    useReviewReminderStore.getState().reset()
  })

  afterEach(async () => {
    await act(() => { for (const tree of mounted.splice(0)) tree.unmount() })
    cancelScheduledFlush()
    clearOfflineQueue()
    client.clear()
    await clearAllTokens()
    setOnline(true)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function renderHook<T>(useHook: () => T) {
    const result = { current: undefined as unknown as T }
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(<QueryClientProvider client={client}><HookProbe useHook={useHook} onRender={(value) => { result.current = value }} /></QueryClientProvider>)
      await Promise.resolve()
    })
    mounted.push(tree)
    return result
  }

  return {
    get queryClient() { return client },
    requests,
    setRoute: (route: string, handler: FetchRouteHandler) => { routes.set(route, handler) },
    renderHook,
  }
}
