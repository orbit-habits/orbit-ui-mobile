import React from 'react'
import { expect, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockProfile, createMockRescheduleSuggestion } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { AppToast } from '@/components/ui/app-toast'
import { clear as clearOfflineQueue } from '@/lib/offline-queue'
import { queryClient as appQueryClient } from '@/lib/query-client'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

const extraReads = new Map<string, (url: URL) => Response | Promise<Response>>()

/** Answers one more read path of the test server, or answers a known path in another way. */
export function stubRead(pathname: string, answer: (url: URL) => Response | Promise<Response>) {
  extraReads.set(pathname, answer)
}

const device = vi.hoisted(() => ({ online: true, storage: new Map<string, string>(), queue: new Map<string, unknown[]>() }))

vi.mock('expo-sqlite', () => {
  const columns = ['id', 'timestamp', 'type', 'endpoint', 'method', 'payload', 'retries', 'max_retries', 'meta']
  const rows = () => Array.from(device.queue.values(), (values) => Object.fromEntries(columns.map((column, index) => [column, values[index]])))
  return {
    openDatabaseSync: () => ({
      execSync: () => {},
      getAllSync: (sql: string) => sql.startsWith('PRAGMA') ? [{ name: 'meta' }] : rows().sort((first, second) => Number(first.timestamp) - Number(second.timestamp)),
      getFirstSync: () => ({ cnt: device.queue.size }),
      runSync: (sql: string, params: unknown[] = []) => {
        if (sql.startsWith('INSERT OR REPLACE INTO mutation_queue')) device.queue.set(String(params[0]), params)
        else if (sql.startsWith('DELETE FROM mutation_queue WHERE id')) device.queue.delete(String(params[0]))
        else if (sql === 'DELETE FROM mutation_queue') device.queue.clear()
      },
      withTransactionSync: (task: () => void) => task(),
    }),
  }
})

// WHY: the shared theme double has no surfaces, which FlowShell reads, so load the real hook https://vitest.dev/api/vi.html#vi-importactual
vi.mock('@/lib/use-app-theme', () => vi.importActual('../../lib/use-app-theme'))
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))

vi.mock('@react-native-community/netinfo', () => ({
  default: { addEventListener: () => () => {}, fetch: () => Promise.resolve({ isConnected: device.online }) },
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => Promise.resolve(device.storage.get(key) ?? null),
    setItem: (key: string, value: string) => { device.storage.set(key, value); return Promise.resolve() },
    removeItem: (key: string) => { device.storage.delete(key); return Promise.resolve() },
  },
}))

export const requests: { method: string; path: string; body: unknown }[] = []
export const unexpectedRequests: string[] = []
/** Answers of a screen that reads more than the habit pages: a path and a way to answer it. A test adds them and `startHabitDetailApi` clears them. */
export let server: ReturnType<typeof initialServer>

export function setOnline(online: boolean): void {
  device.online = online
  onlineManager.setOnline(online)
}

export const writeRequests = () => requests.filter((request) => request.method !== 'GET')

function initialServer() {
  return {
    detail: makeHabitDetail() as ReturnType<typeof makeHabitDetail> & Partial<HabitDetail>,
    logs: [] as HabitLog[],
    metrics: { currentStreak: 2, longestStreak: 4, weeklyCompletionRate: 80, monthlyCompletionRate: 75, totalCompletions: 2, lastCompletedDate: '2026-08-27' },
    dated: [makeHabitScheduleItem()],
    profile: createMockProfile({ timeZone: 'UTC', hasProAccess: true, weekStartDay: 1 }),
    logStatus: 200,
    failing: new Set<string>(),
  }
}

const page = (items: HabitScheduleItem[]) => ({ items, page: 1, pageSize: 100, totalCount: items.length, totalPages: 1 })

function respond(method: string, url: URL): Response | Promise<Response> | null {
  const id = server.detail.id
  const logged = url.pathname.match(/^\/api\/habits\/([^/]+)\/log$/)?.[1]
  if (method === 'POST' && logged) {
    return server.logStatus === 200
      ? Response.json({ logId: `log-${logged}`, isFirstCompletionToday: false, currentStreak: 3 })
      : Response.json({ error: 'Log failed' }, { status: server.logStatus })
  }
  if (method !== 'GET') return null
  if (server.failing.has(url.pathname)) return Response.json({ error: 'Internal Server Error' }, { status: 500 })
  const extra = extraReads.get(url.pathname)
  if (extra) return extra(url)
  if (url.pathname === API.habits.list) return Response.json(page(url.searchParams.has('dateFrom') ? server.dated : [makeHabitScheduleItem()]))
  const reads: Record<string, () => unknown> = {
    [API.habits.get(id)]: () => server.detail,
    [`${API.habits.get(id)}/logs`]: () => server.logs,
    [API.habits.metrics(id)]: () => server.metrics,
    [API.habits.rescheduleSuggestion(id)]: () => ({ suggestion: createMockRescheduleSuggestion(), fromCache: false }),
    [API.profile.get]: () => server.profile,
    [API.config.get]: () => createMockConfigResponse(),
    [API.tags.list]: () => [],
  }
  const read = reads[url.pathname]
  return read ? Response.json(read()) : null
}

function stubFetch(): void {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const method = (init?.method ?? 'GET').toUpperCase()
    requests.push({ method, path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    if (!device.online) return Promise.reject(new TypeError('Network request failed'))
    const response = respond(method, url)
    if (response) return Promise.resolve(response)
    unexpectedRequests.push(`${method} ${url.pathname}`)
    return Promise.reject(new Error(`Unexpected request: ${method} ${url.pathname}`))
  })
}

/** Call in `beforeEach`. `now` is the only faked part of the clock, so React Query keeps its real timers. */
export async function startHabitDetailApi(now: string): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
  server = initialServer()
  extraReads.clear()
  requests.length = 0
  unexpectedRequests.length = 0
  setOnline(true)
  stubFetch()
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
}

const mounted: ReactTestRenderer[] = []

export async function stopHabitDetailApi(): Promise<void> {
  await act(() => { for (const tree of mounted.splice(0)) tree.unmount() })
  clearOfflineQueue()
  device.storage.clear()
  appQueryClient.clear()
  useAppToastStore.setState(useAppToastStore.getInitialState(), true)
  await clearAllTokens()
  useAuthStore.setState({ user: null, sessionPhase: 'signed-out', isAuthenticated: false, isLoading: false, expiresAt: null })
  vi.unstubAllGlobals()
  vi.useRealTimers()
}

export const newHabitDetailClient = () => new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { networkMode: appQueryClient.getDefaultOptions().mutations?.networkMode } },
})

// WHY: on a loaded machine one screen render passes the 1 s default of vi.waitFor https://vitest.dev/api/vi.html#vi-waitfor
const LOADED_WAIT = { timeout: 10_000 }

/** Lets every started request, mutation and render finish. */
export async function settle(client: QueryClient): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  await vi.waitFor(() => expect(client.isFetching() + client.isMutating()).toBe(0), LOADED_WAIT)
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}

export async function renderHabitDetail({ date, parentId, client = newHabitDetailClient() }: { date?: string; parentId?: string; client?: QueryClient } = {}): Promise<{ tree: ReactTestRenderer; client: QueryClient }> {
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(React.createElement(QueryClientProvider, { client },
      React.createElement(HabitDetailScreen, { habitId: server.detail.id, date, parentId }),
      React.createElement(AppToast)))
    await Promise.resolve()
  })
  mounted.push(tree)
  await vi.waitFor(() => expect(tree.root.findAll((node) => node.props.testID === 'habit-detail-content').length).toBeGreaterThan(0), LOADED_WAIT)
  await settle(client)
  return { tree, client }
}
