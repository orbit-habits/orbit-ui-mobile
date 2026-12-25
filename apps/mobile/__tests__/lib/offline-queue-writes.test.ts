import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SQLInputValue } from 'node:sqlite'
import { API } from '@orbit/shared/api'
import { habitKeys } from '@orbit/shared/query'
import { buildQueuedMutation, queueOrExecute } from '@/lib/offline-mutations'
import { count, enqueue, getAll, replaceEntityReferences, retainAccount, update, updateMany } from '@/lib/offline-queue'
import { useAuthStore } from '@/stores/auth-store'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

const disk = vi.hoisted(() => ({
  rows: 0,
  statementsLeft: Infinity,
  cacheWrites: [] as string[],
  holdsCacheWrites: false,
  finishCacheWrite: null as (() => void) | null,
  read: (_sql: string): unknown[] => [],
}))

vi.mock('expo-sqlite', async () => {
  const { sqliteBoundary } = await import('../support/offline-replay-harness')
  return {
    openDatabaseSync: () => {
      const database = sqliteBoundary.openDatabaseSync()
      disk.read = (sql) => database.getAllSync(sql)
      return {
        ...database,
        runSync: (sql: string, parameters: SQLInputValue[] = []) => {
          if (disk.statementsLeft === 0) throw new Error('The process ended')
          disk.statementsLeft -= 1
          const result = database.runSync(sql, parameters)
          disk.rows += Number(result.changes)
          return result
        },
      }
    },
  }
})
vi.mock('expo-sqlite/kv-store', async (importOriginal) => {
  const store = await importOriginal<typeof import('@/test-mocks/expo-sqlite-kv-store')>()
  return {
    ...store,
    default: {
      ...store.default,
      setItem: async (key: string, value: string) => {
        disk.cacheWrites.push(value)
        if (disk.holdsCacheWrites) await new Promise<void>((resolve) => { disk.finishCacheWrite = resolve })
        await store.default.setItem(key, value)
      },
    },
  }
})
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)

const DATE = '2026-09-12'

const log = (habitId: string) => buildQueuedMutation({
  type: 'logHabit', scope: 'habits', endpoint: API.habits.log(habitId), method: 'POST', payload: { date: DATE },
  entityType: 'habit', targetEntityId: habitId, dedupeKey: `habit-toggle:${habitId}:${DATE}`, intent: 'log',
})
const edit = (habitId: string, payload: Record<string, unknown>) => buildQueuedMutation({
  type: 'updateHabit', scope: 'habits', endpoint: API.habits.update(habitId), method: 'PUT', payload, entityType: 'habit', targetEntityId: habitId,
})
const create = (tempId: string, title: string) => buildQueuedMutation({
  type: 'createHabit', scope: 'habits', endpoint: API.habits.create, method: 'POST', payload: { title }, entityType: 'habit', clientEntityId: tempId,
})
const reorder = (...habitIds: string[]) => buildQueuedMutation({
  type: 'reorderHabits', scope: 'habits', endpoint: API.habits.reorder, method: 'PUT', dedupeKey: 'habits:reorder',
  payload: { positions: habitIds.map((habitId, position) => ({ habitId, position })) },
})
const removeHabit = (habitId: string) => buildQueuedMutation({
  type: 'deleteHabit', scope: 'habits', endpoint: API.habits.delete(habitId), method: 'DELETE', payload: null, entityType: 'habit', targetEntityId: habitId,
})

const table = () => disk.read('SELECT id, payload, meta, retries, account_id, owner_state, sequence FROM mutation_queue ORDER BY sequence')
const rowsWrittenBy = (write: () => void) => {
  disk.rows = 0
  write()
  return disk.rows
}
const signInAs = (userId: string | null) => {
  useAuthStore.setState({ isAuthenticated: userId !== null, user: userId === null ? null : { userId } } as never)
}

let harness: OfflineReplayHarness

beforeEach(async () => {
  disk.statementsLeft = Infinity
  harness = await startOfflineReplayHarness()
})

afterEach(async () => {
  disk.statementsLeft = Infinity
  await harness.dispose()
})

describe('rows that one offline change writes', () => {
  it('writes 100 rows for 100 changes and keeps them in the order they came', () => {
    const changes = Array.from({ length: 100 }, (_, index) => log(`habit-${index}`))

    expect(rowsWrittenBy(() => { for (const change of changes) enqueue(change) })).toBe(100)

    expect(getAll().map(({ id }) => id)).toEqual(changes.map(({ id }) => id))
  })

  it('writes one row for an edit that joins its create, and the create keeps its place', () => {
    enqueue(create('offline-habit-a', 'Read'))
    enqueue(log('habit-1'))

    expect(rowsWrittenBy(() => { enqueue(edit('offline-habit-a', { title: 'Read more', isBadHabit: false })) })).toBe(1)

    expect(getAll().map(({ type, payload }) => [type, payload])).toEqual([
      ['createHabit', { title: 'Read more', isBadHabit: false }],
      ['logHabit', { date: DATE }],
    ])
  })

  it('writes the new order and deletes the old one, and leaves every other row', () => {
    enqueue(log('habit-1'))
    enqueue(reorder('habit-1', 'habit-2'))
    enqueue(log('habit-2'))

    expect(rowsWrittenBy(() => { enqueue(reorder('habit-2', 'habit-1')) })).toBe(2)

    expect(getAll().map(({ type }) => type)).toEqual(['logHabit', 'logHabit', 'reorderHabits'])
    expect(getAll()[2]!.payload).toEqual({ positions: [{ habitId: 'habit-2', position: 0 }, { habitId: 'habit-1', position: 1 }] })
  })

  it('deletes only the create when the new habit is deleted before it is sent', () => {
    enqueue(log('habit-1'))
    enqueue(create('offline-habit-a', 'Read'))

    expect(rowsWrittenBy(() => { enqueue(removeHabit('offline-habit-a')) })).toBe(1)

    expect(getAll().map(({ type }) => type)).toEqual(['logHabit'])
  })

  it('writes only the rows that hold the temporary id when the server gives the real one', () => {
    enqueue(log('habit-1'))
    enqueue(log('offline-habit-a'))
    enqueue(reorder('habit-1', 'offline-habit-a'))
    enqueue(log('habit-2'))

    expect(rowsWrittenBy(() => { replaceEntityReferences('offline-habit-a', 'habit-a') })).toBe(2)

    expect(getAll().map(({ endpoint }) => endpoint)).toEqual([
      API.habits.log('habit-1'), API.habits.log('habit-a'), API.habits.reorder, API.habits.log('habit-2'),
    ])
    expect(getAll()[2]!.payload).toEqual({ positions: [{ habitId: 'habit-1', position: 0 }, { habitId: 'habit-a', position: 1 }] })
  })

  it('writes only the retried rows, and a retry keeps the place of its change', () => {
    const changes = ['habit-1', 'habit-2', 'habit-3', 'habit-4'].map(log)
    for (const change of changes) enqueue(change)

    expect(rowsWrittenBy(() => { updateMany([changes[0]!.id, changes[2]!.id], { status: 'syncing', joinKey: 'join-1' }) })).toBe(2)
    expect(rowsWrittenBy(() => { update(changes[0]!.id, { status: 'failed', retries: 1 }) })).toBe(1)

    expect(getAll().map(({ id, status, retries }) => [id, status, retries])).toEqual([
      [changes[0]!.id, 'failed', 1], [changes[1]!.id, 'pending', 0], [changes[2]!.id, 'syncing', 0], [changes[3]!.id, 'pending', 0],
    ])
  })
})

describe('an offline change that a crash cuts', () => {
  const steps: [string, () => void][] = [
    ['a new change', () => enqueue(log('habit-9'))],
    ['an edit that joins its create', () => enqueue(edit('offline-habit-a', { title: 'Read more', isBadHabit: false }))],
    ['a new order that replaces the old one', () => enqueue(reorder('habit-2', 'habit-1'))],
    ['a delete that drops its create', () => enqueue(removeHabit('offline-habit-a'))],
    ['the real id of a new habit', () => replaceEntityReferences('offline-habit-a', 'habit-a')],
    ['a retry of many changes', () => updateMany(getAll().map(({ id }) => id), { status: 'syncing', joinKey: 'join-1' })],
  ]

  it.each(steps)('keeps the whole queue as it was before %s, after each statement', (_name, step) => {
    enqueue(log('habit-1'))
    enqueue(create('offline-habit-a', 'Read'))
    enqueue(reorder('habit-1', 'offline-habit-a'))
    enqueue(log('offline-habit-a'))
    const before = table()

    let statements = 0
    for (;;) {
      disk.statementsLeft = statements
      try {
        step()
        break
      } catch (error) {
        expect((error as Error).message).toBe('The process ended')
      }
      expect(table()).toEqual(before)
      statements += 1
    }
    expect(statements).toBeGreaterThan(0)
    expect(table()).not.toEqual(before)
  })
})

describe('the owner of an offline change', () => {
  it('gives the changes of a signed-out person to the account that signs in, with its next change', () => {
    signInAs(null)
    enqueue(log('habit-1'))
    signInAs('account-a')
    enqueue(log('habit-2'))

    expect(disk.read('SELECT account_id, owner_state FROM mutation_queue')).toEqual([
      { account_id: 'account-a', owner_state: 'account' }, { account_id: 'account-a', owner_state: 'account' },
    ])
    expect(count()).toBe(2)
  })

  it('keeps the changes of a signed-out person when a late answer updates the queue', () => {
    signInAs(null)
    enqueue(log('habit-1'))
    const before = table()

    updateMany(['answered-late'], { status: 'pending' })

    expect(table()).toEqual(before)
  })

  it('never shows or changes the rows of another account, and drops them when the new account keeps the queue', () => {
    signInAs('account-a')
    enqueue(log('habit-1'))
    const ofA = table()
    signInAs('account-b')
    enqueue(log('habit-2'))
    updateMany(getAll().map(({ id }) => id), { status: 'syncing' })
    replaceEntityReferences('habit-1', 'habit-9')

    expect(getAll().map(({ targetEntityId }) => targetEntityId)).toEqual(['habit-2'])
    expect(table()[0]).toEqual(ofA[0])

    retainAccount('account-b')
    expect(table()).toHaveLength(1)
    expect(getAll().map(({ targetEntityId }) => targetEntityId)).toEqual(['habit-2'])
  })
})

describe('cache writes of offline changes', () => {
  const savedTitles = (value: string) => (JSON.parse(value) as { entries: { state: { data: { title: string }[] } }[] }).entries.flatMap(({ state }) => state.data.map(({ title }) => title))
  const change = (index: number) => {
    harness.queryClient.setQueryData(habitKeys.list({}), [{ id: 'habit-1', title: `Title ${index}` }])
    return queueOrExecute({ mutation: log(`habit-${index}`), execute: () => Promise.reject(new Error('offline')), queuedResult: index })
  }

  beforeEach(() => {
    disk.cacheWrites = []
    disk.holdsCacheWrites = true
  })
  afterEach(() => { disk.holdsCacheWrites = false })

  it('saves the changes that come during one write with one more write, and each change waits for its own data', async () => {
    const first = change(0)
    await vi.waitFor(() => expect(disk.cacheWrites).toHaveLength(1))
    const saved: number[] = []
    const rest = Array.from({ length: 99 }, (_, index) => change(index + 1).then((result) => { saved.push(result) }))
    await vi.waitFor(() => expect(count()).toBe(100))

    expect(disk.cacheWrites).toHaveLength(1)
    disk.finishCacheWrite?.()
    await first
    await vi.waitFor(() => expect(disk.cacheWrites).toHaveLength(2))
    expect(saved).toEqual([])
    expect(savedTitles(disk.cacheWrites[1]!)).toEqual(['Title 99'])

    disk.finishCacheWrite?.()
    await Promise.all(rest)
    expect(saved).toHaveLength(99)
    expect(disk.cacheWrites).toHaveLength(2)
  })
})
