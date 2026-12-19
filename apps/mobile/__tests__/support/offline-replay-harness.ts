import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { vi } from 'vitest'
import { entries as queryCacheEntries } from '@/test-mocks/expo-sqlite-kv-store'

const ACCOUNT_ID = 'test-account'
let database: DatabaseSync | null = null
let online = false
let heldConnectivity: Promise<boolean> | null = null
const storage = new Map<string, string>()

export const sqliteBoundary = {
  openDatabaseSync: () => {
    const open = (database ??= new DatabaseSync(':memory:'))
    return {
      execSync: (sql: string) => open.exec(sql),
      runSync: (sql: string, parameters: SQLInputValue[] = []) => open.prepare(sql).run(...parameters),
      getAllSync: (sql: string, parameters: SQLInputValue[] = []) => open.prepare(sql).all(...parameters),
      getFirstSync: (sql: string, parameters: SQLInputValue[] = []) => open.prepare(sql).get(...parameters) ?? null,
      withTransactionSync: (task: () => void) => {
        open.exec('BEGIN')
        try { task(); open.exec('COMMIT') } catch (error) { open.exec('ROLLBACK'); throw error }
      },
    }
  },
}
export const asyncStorageBoundary = {
  default: {
    getItem: (key: string) => Promise.resolve(storage.get(key) ?? null),
    setItem: (key: string, value: string) => { storage.set(key, value); return Promise.resolve() },
    removeItem: (key: string) => { storage.delete(key); return Promise.resolve() },
  },
}
export const netInfoBoundary = {
  default: {
    fetch: () => {
      const held = heldConnectivity
      heldConnectivity = null
      return (held ?? Promise.resolve(online)).then((value) => ({ isConnected: value, isInternetReachable: value }))
    },
    addEventListener: () => () => {},
  },
}

export interface RecordedRequest { path: string; method: string; body: string | null; idempotencyKey: string | null }

const requests: RecordedRequest[] = []
const scripted: (Response | Error)[] = []
let handler: ((request: RecordedRequest) => Response | Error | undefined) | null = null

function recordingFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const request: RecordedRequest = {
    path: `${url.pathname}${url.search}`,
    method: (init?.method ?? 'GET').toUpperCase(),
    body: typeof init?.body === 'string' ? init.body : null,
    idempotencyKey: new Headers(init?.headers).get('Idempotency-Key'),
  }
  requests.push(request)
  const response = handler?.(request) ?? scripted.shift()
  if (response instanceof Error) return Promise.reject(response)
  if (response) return Promise.resolve(response)
  return Promise.resolve(request.method === 'POST' && request.path === '/api/habits' ? Response.json({ id: 'habit-1' }) : new Response(null, { status: 204 }))
}

/**
 * Runs the real offline queue, offline state, offline runtime, query client and API client. Only what lives outside the
 * JavaScript runtime is replaced: SQLite (`node:sqlite` in memory), AsyncStorage (a Map), the connectivity source
 * (NetInfo), the network (a recording `fetch`) and the clock. The harness holds the clock at one time for each test, so
 * the queue, which sorts by time first, keeps the seed order. A test moves time with `vi.setSystemTime`. A test file registers
 * the three boundaries with `vi.mock('expo-sqlite' | '@react-native-async-storage/async-storage' |
 * '@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).<name>Boundary)`.
 * This module loads no app module at import time, so those factories cannot deadlock on it.
 *
 * Call in `beforeEach`. The returned `dispose` runs in `afterEach`.
 */

export async function startOfflineReplayHarness() {
  storage.clear()
  queryCacheEntries.clear()
  requests.length = 0
  scripted.length = 0
  handler = null
  heldConnectivity = null
  online = false
  vi.setSystemTime(Date.now())
  vi.stubGlobal('fetch', recordingFetch)
  const queue = await import('@/lib/offline-queue')
  const state = await import('@/lib/offline-state')
  const { cancelScheduledFlush } = await import('@/lib/offline-mutations')
  const { queryClient, setQueryCacheScope } = await import('@/lib/query-client')
  const { setAccountId } = await import('@/lib/account-scope')
  const { useAuthStore } = await import('@/stores/auth-store')
  const { useOfflineSyncStore } = await import('@/stores/offline-sync-store')
  await state.clearOfflineState()
  queue.clear()
  queryClient.clear()
  setAccountId(ACCOUNT_ID)
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: ACCOUNT_ID } } as never)
  await setQueryCacheScope(ACCOUNT_ID)
  useOfflineSyncStore.setState({ drops: [] })
  cancelScheduledFlush()

  return {
    queryClient,
    requests: requests as readonly RecordedRequest[],
    paths: () => requests.map((request) => request.path),
    setOnline: (value: boolean) => { online = value },
    respondOnce: (response: Response) => { scripted.push(response) },
    failOnce: (error: Error) => { scripted.push(error) },
    respondWith: (next: (request: RecordedRequest) => Response | Error | undefined) => { handler = next },
    holdConnectivity: () => {
      let finish!: (value: boolean) => void
      heldConnectivity = new Promise<boolean>((resolve) => { finish = resolve })
      return finish
    },
    seed: (...mutations: Parameters<typeof queue.enqueue>[0][]) => { for (const mutation of mutations) queue.enqueue(mutation) },
    queued: () => queue.getAll(),
    queuedTypes: () => queue.getAll().map((mutation) => mutation.type),
    resolveEntity: (entityType: 'habit' | 'tag', tempId: string, serverId: string) => state.resolveOfflineEntity(entityType, tempId, serverId),
    persistedEntities: (): Record<string, { status: string; tombstone: boolean }> => JSON.parse(storage.get('@orbit/offline-state') ?? '{"entities":{}}').entities,
    persistedCacheKeys: (): unknown[] => (JSON.parse(queryCacheEntries.get(`@orbit/query-cache:${ACCOUNT_ID}`) ?? '{"entries":[]}').entries as { queryKey: unknown }[]).map((entry) => entry.queryKey),
    dispose: async () => {
      cancelScheduledFlush()
      queryClient.clear()
      await setQueryCacheScope(null)
      vi.unstubAllGlobals()
      vi.useRealTimers()
    },
  }
}
export type OfflineReplayHarness = Awaited<ReturnType<typeof startOfflineReplayHarness>>
