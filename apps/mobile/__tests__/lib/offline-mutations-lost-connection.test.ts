import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { QueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'

const mocks = vi.hoisted(() => ({ openDatabase: vi.fn(), fetch: vi.fn(), addDrop: vi.fn() }))
vi.mock('expo-sqlite', () => ({ openDatabaseSync: mocks.openDatabase }))
vi.mock('@/lib/secure-store', () => ({ getToken: () => Promise.resolve('token') }))
vi.mock('@/lib/app-version', () => ({ buildAppVersionHeaders: () => ({}) }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: { getState: () => ({ isAuthenticated: true, sessionPhase: 'signed-in', user: { userId: 'account' } }), subscribe: () => () => {} },
  getSessionGeneration: () => ({ epoch: 1, credentialVersion: 0 }),
  isAuthTransitionInFlight: () => false,
  refreshSession: vi.fn(),
}))
vi.mock('@/lib/account-scope', () => ({ getAccountId: () => 'account' }))
vi.mock('@/lib/offline-runtime', () => ({ getCurrentConnectivity: () => Promise.resolve(true) }))
vi.mock('@/lib/offline-state', () => ({
  getResolvedEntityId: (_entity: string, id: string) => Promise.resolve(id),
  upsertOfflineEntity: vi.fn(), setOfflineEntityStatus: vi.fn(), resolveOfflineEntity: vi.fn(),
  clearOfflineEntity: vi.fn(), markOfflineTombstone: () => Promise.resolve(),
}))
vi.mock('@/lib/query-client', () => ({ persistQueryCache: vi.fn(), queryClient: new QueryClient() }))
vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))
vi.mock('@/stores/offline-sync-store', () => ({ useOfflineSyncStore: { getState: () => ({ addDrop: mocks.addDrop }) } }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: () => Promise.resolve(null), setItem: () => Promise.resolve() } }))

type Replay = typeof import('@/lib/offline-mutations')
type Change = Parameters<Replay['buildQueuedMutation']>[0]

const HABIT = '58866a95-7b4c-4300-9c75-abcc8486b3b8'
const DATE = '2026-09-25'
const LONGEST_WAIT_MS = 60_000
const habit = { scope: 'habits', entityType: 'habit', targetEntityId: HABIT } as const
const changes: Change[] = [
  { type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST', payload: { title: 'Read' }, entityType: 'habit', clientEntityId: 'offline-habit-new' },
  { ...habit, type: 'updateHabit', endpoint: API.habits.update(HABIT), method: 'PUT', payload: { title: 'Read more' } },
  { ...habit, type: 'deleteHabit', endpoint: API.habits.delete(HABIT), method: 'DELETE', payload: undefined },
  { ...habit, type: 'logHabit', endpoint: API.habits.log(HABIT), method: 'POST', payload: { date: DATE } },
  { ...habit, type: 'skipHabit', endpoint: API.habits.skip(HABIT), method: 'POST', payload: { date: DATE } },
  { type: 'bulkLogHabits', scope: 'habits', endpoint: API.habits.bulkLog, method: 'POST', payload: { items: [{ habitId: HABIT, date: DATE }] } },
  { type: 'bulkSkipHabits', scope: 'habits', endpoint: API.habits.bulkSkip, method: 'POST', payload: { items: [{ habitId: HABIT, date: DATE }] } },
  { type: 'createTag', scope: 'tags', endpoint: API.tags.create, method: 'POST', payload: { name: 'Home', color: '#ff0000' }, entityType: 'tag', clientEntityId: 'offline-tag-new' },
  { type: 'setName', scope: 'profile', endpoint: API.profile.name, method: 'PUT', payload: { name: 'Ana' } },
]
const undecided: { cause: string; answer: () => Promise<Response> }[] = [
  { cause: 'a lost connection', answer: () => Promise.reject(new TypeError('Network request failed')) },
  { cause: 'a request that timed out', answer: () => Promise.reject(new Error('The request timed out')) },
  ...[429, 502, 503, 504].map((status) => ({
    cause: `status ${status}`, answer: () => Promise.resolve(Response.json({ error: 'Not now' }, { status })),
  })),
]

let directory: string
let database: DatabaseSync
let replay: Replay
let queue: typeof import('@/lib/offline-queue')

async function startApp(): Promise<void> {
  vi.resetModules()
  database = new DatabaseSync(join(directory, 'queue.db'))
  queue = await import('@/lib/offline-queue')
  replay = await import('@/lib/offline-mutations')
}

async function restartApp(): Promise<void> {
  replay.cancelScheduledFlush()
  database.close()
  await startApp()
}

function answerFor(change: Change): Response {
  if (change.type === 'createHabit' || change.type === 'createTag') return Response.json({ id: HABIT })
  if (change.type === 'bulkLogHabits' || change.type === 'bulkSkipHabits') {
    const logId = change.type === 'bulkLogHabits' ? { logId: HABIT } : {}
    return Response.json({ results: [{ index: 0, status: 'Success', habitId: HABIT, ...logId, error: null }] })
  }
  return new Response(null, { status: 204 })
}

const sentKeys = () => mocks.fetch.mock.calls.map(([, options]) => options.headers['Idempotency-Key'])

beforeEach(async () => {
  vi.useFakeTimers()
  directory = mkdtempSync(join(tmpdir(), 'orbit-lost-connection-'))
  mocks.openDatabase.mockImplementation(() => ({
    execSync: (sql: string) => database.exec(sql),
    runSync: (sql: string, parameters: SQLInputValue[] = []) => database.prepare(sql).run(...parameters),
    getAllSync: (sql: string, parameters: SQLInputValue[] = []) => database.prepare(sql).all(...parameters),
    getFirstSync: (sql: string, parameters: SQLInputValue[] = []) => database.prepare(sql).get(...parameters) ?? null,
    withTransactionSync: (task: () => void) => {
      database.exec('BEGIN')
      try { task(); database.exec('COMMIT') } catch (error) { database.exec('ROLLBACK'); throw error }
    },
  }))
  mocks.fetch.mockReset()
  mocks.addDrop.mockReset()
  vi.stubGlobal('fetch', mocks.fetch)
  await startApp()
})
afterEach(() => {
  replay.cancelScheduledFlush()
  database.close()
  rmSync(directory, { recursive: true })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('offline changes without a verdict of the API', () => {
  it.each(changes.flatMap((change) => undecided.map(({ cause, answer }) => ({ change, type: change.type, cause, answer }))))(
    'keeps $type after ten times $cause and a restart, then sends it one time',
    async ({ change, answer }) => {
      const mutation = replay.buildQueuedMutation(change)
      queue.enqueue(mutation)
      mocks.fetch.mockImplementation(answer)

      await replay.flushQueuedMutations()
      for (let attempt = 1; attempt < 5; attempt += 1) await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)
      await restartApp()
      await replay.flushQueuedMutations()
      for (let attempt = 1; attempt < 5; attempt += 1) await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)

      expect(mocks.fetch.mock.calls.length).toBeGreaterThanOrEqual(10)
      expect(queue.getAll()).toMatchObject([{ id: mutation.id, status: 'failed', retries: 1, payload: change.payload ?? null }])
      expect(mocks.addDrop).not.toHaveBeenCalled()

      mocks.fetch.mockReset()
      mocks.fetch.mockImplementation(() => Promise.resolve(answerFor(change)))
      await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)

      expect(sentKeys()).toEqual([mutation.id])
      expect(queue.getAll()).toEqual([])
      expect(mocks.addDrop).not.toHaveBeenCalled()
    },
  )

  it.each(changes.flatMap((change) => [400, 409].map((status) => ({ change, type: change.type, status }))))(
    'removes $type and reports it when the API refuses it with $status after lost connections',
    async ({ change, status }) => {
      const mutation = replay.buildQueuedMutation(change)
      queue.enqueue(mutation)
      mocks.fetch.mockRejectedValue(new TypeError('Network request failed'))
      await replay.flushQueuedMutations()
      for (let attempt = 1; attempt < 5; attempt += 1) await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)
      expect(queue.getAll()).toHaveLength(1)

      mocks.fetch.mockReset()
      mocks.fetch.mockImplementation(() => Promise.resolve(Response.json({ error: 'Refused' }, { status })))
      await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)

      expect(sentKeys()).toEqual([mutation.id])
      expect(queue.getAll()).toEqual([])
      expect(mocks.addDrop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: mutation.id, lastError: 'Refused' }))
    },
  )

  it('still removes a change that the API fails to process again and again', async () => {
    const mutation = replay.buildQueuedMutation(changes[3]!)
    queue.enqueue(mutation)
    mocks.fetch.mockRejectedValueOnce(new TypeError('Network request failed'))
    mocks.fetch.mockImplementation(() => Promise.resolve(Response.json({ error: 'Server error' }, { status: 500 })))

    await replay.flushQueuedMutations()
    for (let attempt = 1; attempt < 5; attempt += 1) await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)

    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    expect(queue.getAll()).toEqual([])
    expect(mocks.addDrop).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: mutation.id, lastError: 'Server error' }))
  })

  it.each([changes[2]!, changes[4]!])('tells Undo that a lost $type can have reached the API', async (change) => {
    const mutation = replay.buildQueuedMutation(change)
    queue.enqueue(mutation)
    mocks.fetch.mockRejectedValue(new TypeError('Network request failed'))
    await replay.flushQueuedMutations()
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS)

    const undo = change.type === 'deleteHabit' ? replay.cancelQueuedDeleteForUndo : replay.cancelQueuedSkipForUndo
    expect(await undo(mutation.id)).toBe('uncertain')
    expect(queue.getAll()).toEqual([])
  })
})
