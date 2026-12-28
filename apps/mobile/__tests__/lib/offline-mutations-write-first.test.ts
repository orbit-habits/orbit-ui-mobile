import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { RequestTimedOutError } from '@orbit/shared/utils'
import {
  buildQueuedMutation, cancelQueuedSkipForUndo, flushQueuedMutations, isQueuedResult, queueOrExecute,
} from '@/lib/offline-mutations'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { endTapSend, queueCounts, TAP_SEND_NOTICE_MS } from '@/lib/offline-queue'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)

let harness: OfflineReplayHarness
beforeEach(async () => {
  vi.setSystemTime(PINNED_TEST_TIME)
  harness = await startOfflineReplayHarness()
  harness.setOnline(true)
})
afterEach(async () => {
  await harness.dispose()
  vi.useRealTimers()
})

// WHY: the server takes the request and keeps its answer until the test releases or fails it, as a server that never answers does: https://github.com/orbit-habits/orbit-tickets/issues/3167
function holdAnswers() {
  const inner = globalThis.fetch
  const gates: { release: () => void; fail: (error: Error) => void }[] = []
  const held: { path: string; idempotencyKey: string | null }[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
    held.push({ path: url.pathname, idempotencyKey: new Headers(init?.headers).get('Idempotency-Key') })
    await new Promise<void>((resolve, reject) => { gates.push({ release: resolve, fail: reject }) })
    return inner(input, init)
  })
  return {
    held,
    release: (index = 0) => gates[index]!.release(),
    fail: (index: number, error: Error) => gates[index]!.fail(error),
    stopHolding: () => vi.stubGlobal('fetch', inner),
  }
}

const skip = (habitId = 'habit-1') => performQueuedApiMutation<void>({
  type: 'skipHabit', scope: 'habits', endpoint: API.habits.skip(habitId), method: 'POST',
  payload: { date: '2026-09-12', skipId: `skip-${habitId}` }, entityType: 'habit', targetEntityId: habitId,
})
const toggle = (intent: 'log' | 'unlog', execute: () => Promise<unknown>) => queueOrExecute({
  mutation: buildQueuedMutation({
    type: 'logHabit', scope: 'habits', endpoint: API.habits.log('habit-1'), method: 'POST', payload: { date: '2026-09-12' },
    dedupeKey: 'habit-toggle:habit-1:2026-09-12', targetEntityId: 'habit-1', entityType: 'habit', intent,
  }),
  execute,
  queuedResultFactory: (queuedMutationId) => ({ queued: true as const, queuedMutationId }),
})

describe('a change on the phone is on the device before Orbit sends it', () => {
  it('stores the row before fetch and removes it after the answer', async () => {
    let storedAtSend: unknown[] = []
    harness.respondWith(() => {
      storedAtSend = harness.queued().map(({ id, status, retries }) => ({ id, status, retries }))
      return new Response(null, { status: 204 })
    })

    await skip()

    expect(storedAtSend).toEqual([{ id: harness.requests[0]!.idempotencyKey, status: 'syncing', retries: 1 }])
    expect(harness.queued()).toEqual([])
  })

  it('removes the row when the API refuses the change, and never sends it again', async () => {
    harness.respondOnce(Response.json({ error: 'Habit not found', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))

    await expect(skip()).rejects.toMatchObject({ status: 404 })
    await flushQueuedMutations()

    expect(harness.paths()).toEqual([API.habits.skip('habit-1')])
    expect(harness.queued()).toEqual([])
  })

  it('shows no notice for a normal answer and "Sending" after 5 seconds with no answer', async () => {
    const server = holdAnswers()
    const pending = skip()
    await vi.waitFor(() => expect(server.held).toHaveLength(1))

    expect(queueCounts()).toEqual({ all: 1, notice: 0, sending: 0, replayable: 0 })
    vi.setSystemTime(PINNED_TEST_TIME.getTime() + TAP_SEND_NOTICE_MS)
    expect(queueCounts()).toEqual({ all: 1, notice: 1, sending: 1, replayable: 0 })

    server.release()
    await pending
    expect(queueCounts()).toEqual({ all: 0, notice: 0, sending: 0, replayable: 0 })
  })

  it('keeps a flush away from a row that its tap sends now', async () => {
    const server = holdAnswers()
    const pending = skip()
    await vi.waitFor(() => expect(server.held).toHaveLength(1))

    await flushQueuedMutations()

    expect(server.held).toHaveLength(1)
    server.release()
    await pending
    expect(harness.queued()).toEqual([])
  })

  it('queues a change whose request has no answer in time, as a lost connection does', async () => {
    const server = holdAnswers()
    const pending = skip()
    await vi.waitFor(() => expect(server.held).toHaveLength(1))
    server.fail(0, new RequestTimedOutError())

    expect(isQueuedResult(await pending)).toBe(true)
    expect(harness.queued()).toMatchObject([{ status: 'failed', retries: 1, lastError: 'Network request timed out' }])
    server.stopHolding()
    await flushQueuedMutations()
    expect(harness.requests.map(({ path, idempotencyKey }) => ({ path, idempotencyKey }))).toEqual([server.held[0]])
    expect(harness.queued()).toEqual([])
  })

  it('sends each row that a closed app left alone, with its own key, at the next start', async () => {
    const server = holdAnswers()
    void skip('habit-1')
    void skip('habit-2')
    await vi.waitFor(() => expect(server.held).toHaveLength(2))
    // WHY: a new start of the app has no request in flight, so it holds none of these ids: https://github.com/orbit-habits/orbit-tickets/issues/3167
    for (const row of harness.queued()) endTapSend(row.id)
    expect(harness.queued()).toMatchObject([{ status: 'syncing', retries: 1 }, { status: 'syncing', retries: 1 }])
    server.stopHolding()

    await flushQueuedMutations()

    expect(harness.requests.map(({ path, idempotencyKey }) => ({ path, idempotencyKey }))).toEqual(server.held)
    expect(harness.queued()).toEqual([])
  })

  it('sends a quick check and its undo at once, and leaves no row', async () => {
    const answers: ((value: null) => void)[] = []
    const execute = () => new Promise<null>((resolve) => { answers.push(resolve) })
    const check = toggle('log', execute)
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    const undo = toggle('unlog', execute)
    await vi.waitFor(() => expect(answers).toHaveLength(2))

    for (const answer of answers) answer(null)

    expect(await check).toBeNull()
    expect(await undo).toBeNull()
    expect(harness.queued()).toEqual([])
  })

  it('ends the undo of a skip whose request has no answer, as uncertain, and leaves no skip to send', async () => {
    const server = holdAnswers()
    const pending = skip()
    await vi.waitFor(() => expect(server.held).toHaveLength(1))
    const [row] = harness.queued()

    const undo = cancelQueuedSkipForUndo(row!.id)
    server.fail(0, new RequestTimedOutError())
    await pending

    expect(await undo).toBe('uncertain')
    expect(harness.queued()).toEqual([])
    server.stopHolding()
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(0)
  })

  it('ends the undo of a skip that a closed app left in flight, as uncertain', async () => {
    const server = holdAnswers()
    void skip()
    await vi.waitFor(() => expect(server.held).toHaveLength(1))
    const [row] = harness.queued()
    endTapSend(row!.id)
    server.stopHolding()

    expect(await cancelQueuedSkipForUndo(row!.id)).toBe('uncertain')
    expect(harness.queued()).toEqual([])
    await flushQueuedMutations()
    expect(harness.requests).toHaveLength(0)
  })

  it('answers the undo of a skip whose answer came during the wait as sent', async () => {
    const server = holdAnswers()
    const pending = skip()
    await vi.waitFor(() => expect(server.held).toHaveLength(1))
    const [row] = harness.queued()

    const undo = cancelQueuedSkipForUndo(row!.id)
    server.release()
    await pending

    expect(await undo).toBe('replayed')
    expect(harness.queued()).toEqual([])
  })
})
