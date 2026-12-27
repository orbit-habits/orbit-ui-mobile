import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('keeps bulk keys distinct across app instances sharing a timestamp without Web Crypto', async () => {
  vi.stubGlobal('crypto', undefined)
  vi.spyOn(Date, 'now').mockReturnValue(1000)
  async function startApp() {
    vi.resetModules()
    const { buildBulkCompletionChunks } = await import('../utils/bulk-completion')
    return buildBulkCompletionChunks([{ habitId: 'habit' }], randomUUID)[0]!.idempotencyKey
  }
  expect(await startApp()).not.toBe(await startApp())
})

it('splits fresh selections at the bulk limit and maps retained chunks by habit and date', async () => {
  const { buildBulkCompletionChunks } = await import('../utils/bulk-completion')
  const items = Array.from({ length: 205 }, (_, index) => ({ habitId: `habit-${index}`, date: '2026-09-12' }))
  const chunks = buildBulkCompletionChunks(items, randomUUID)
  expect(chunks.map(chunk => chunk.items.length)).toEqual([100, 100, 5])
  expect(chunks[2]?.indices).toEqual([200, 201, 202, 203, 204])
  const original = chunks[1]!
  const nextDate = { ...items[100]!, date: '2026-09-13' }
  const retry = buildBulkCompletionChunks({
    items: [nextDate, items[101]!, items[100]!], retryChunks: [original],
  }, randomUUID)
  expect(retry[0]?.items).toEqual(original.items)
  expect(retry[0]?.idempotencyKey).toBe(original.idempotencyKey)
  expect(retry[0]?.indices.slice(0, 3)).toEqual([2, 1, -1])
  expect(retry[1]?.items).toEqual([nextDate])
  expect(retry[1]?.indices).toEqual([0])
  expect(retry[1]?.idempotencyKey).not.toBe(original.idempotencyKey)
})

it('preserves the parent continuation when normalizing a bulk request', async () => {
  const { normalizeBulkCompletionInput } = await import('../utils/bulk-completion')
  const input = { items: [{ habitId: 'parent' }], parentPromptContinuation: [{ habitId: 'root', date: '2026-09-12', mode: 'log' as const }] }
  expect(normalizeBulkCompletionInput(input)).toBe(input)
  expect(normalizeBulkCompletionInput(input.items)).toEqual({ items: input.items })
})

it('owns unresolved replay across callers, selection changes and unrelated requests until resolution', async () => {
  const { getBulkCompletionReplay } = await import('../utils/bulk-completion')
  const owner = {}
  const original = [{ habitId: 'first', date: '2026-09-12' }, { habitId: 'second', date: '2026-09-12' }]
  const log = getBulkCompletionReplay(owner, 1, 'log')
  const chunk = log.prepare(original, randomUUID)[0]!
  log.markAttempted(chunk)
  const nextDate = { ...original[0]!, date: '2026-09-13' }
  const unrelated = log.prepare([nextDate], randomUUID)[0]!
  log.markAttempted(unrelated)
  const recovery = getBulkCompletionReplay(owner, 1, 'log').prepare([original[1]!], randomUUID)
  expect(recovery).toEqual([{ ...chunk, indices: [-1, 0] }])
  expect(getBulkCompletionReplay(owner, 1, 'log').prepare([], randomUUID)).toEqual([])
  log.resolve(unrelated.idempotencyKey)
  expect(log.prepare(original.slice().reverse(), randomUUID)[0]).toEqual({ ...chunk, indices: [1, 0] })
  expect(getBulkCompletionReplay(owner, 1, 'skip').prepare(original, randomUUID)[0]?.idempotencyKey).not.toBe(chunk.idempotencyKey)
  expect(getBulkCompletionReplay({}, 1, 'log').prepare(original, randomUUID)[0]?.idempotencyKey).not.toBe(chunk.idempotencyKey)
  log.resolve(chunk.idempotencyKey)
  expect(log.prepare({ items: original, retryChunks: [chunk] }, randomUUID)[0]?.idempotencyKey).toBe(chunk.idempotencyKey)
  expect(log.prepare({ items: original, retryChunks: [chunk] }, randomUUID)).toHaveLength(1)
  log.resolve(chunk.idempotencyKey)
  expect(log.prepare(original, randomUUID)[0]?.idempotencyKey).not.toBe(chunk.idempotencyKey)
  const nextAccount = getBulkCompletionReplay(owner, 2, 'log').prepare(original, randomUUID)[0]!
  expect(nextAccount.idempotencyKey).not.toBe(chunk.idempotencyKey)
})

it.each(['log', 'skip'] as const)('does not retain unattempted %s suffixes after a definitive first-chunk rejection', async mode => {
  const { getBulkCompletionReplay } = await import('../utils/bulk-completion')
  const replay = getBulkCompletionReplay({}, 1, mode)
  const items = Array.from({ length: 205 }, (_, index) => ({ habitId: `habit-${index}`, date: '2026-09-12' }))
  const chunks = replay.prepare(items, randomUUID)
  replay.markAttempted(chunks[0]!)
  replay.resolve(chunks[0]!.idempotencyKey)

  const selection = [items[100]!]
  const next = replay.prepare(selection, randomUUID)
  expect(next).toHaveLength(1)
  expect(next[0]?.items).toHaveLength(1)
  expect(next[0]?.items).toEqual(selection)
  expect(next[0]?.idempotencyKey).not.toBe(chunks[1]!.idempotencyKey)
})

it.each([502, 503, 504])('recognizes gateway %i as recoverable', async status => {
  const { createApiClientError } = await import('../utils/error-utils')
  const { isBulkGatewayFailure } = await import('../utils/bulk-completion')
  expect(isBulkGatewayFailure(createApiClientError(status, null, 'Unavailable'))).toBe(true)
})

it('distinguishes network failures from definitive rejections', async () => {
  const { createApiClientError } = await import('../utils/error-utils')
  const { isBulkGatewayFailure } = await import('../utils/bulk-completion')
  for (const error of [new TypeError('Failed to fetch'), new Error('Network request failed'), new Error('fetch failed')]) {
    expect(isBulkGatewayFailure(error)).toBe(true)
  }
  for (const error of [createApiClientError(400, null, 'Rejected'), new Error('Rejected'), null]) {
    expect(isBulkGatewayFailure(error)).toBe(false)
  }
})

it('chunks any list at the bulk limit', async () => {
  const { chunkBulkItems } = await import('../utils/bulk-completion')
  expect(chunkBulkItems([])).toEqual([])
  expect(chunkBulkItems(Array.from({ length: 100 }, (_, index) => index)).map(chunk => chunk.length)).toEqual([100])
  expect(chunkBulkItems(Array.from({ length: 101 }, (_, index) => index)).map(chunk => chunk.length)).toEqual([100, 1])
  expect(chunkBulkItems([1, 2, 3], 2)).toEqual([[1, 2], [3]])
})

it('creates 101 habits in two requests and merges the results in order', async () => {
  const { createHabitsInChunks } = await import('../utils/bulk-completion')
  const habits = Array.from({ length: 101 }, (_, index) => ({ title: `habit-${index}` }))
  const send = vi.fn(async (chunk: { title: string }[]) => ({
    results: chunk.map((habit, index) => ({ index, status: 'Success' as const, habitId: `id-${habit.title}`, title: habit.title, error: null, field: null })),
  }))
  const merged = await createHabitsInChunks(habits, send)
  expect(send.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 1])
  expect(merged.results).toHaveLength(101)
  expect(merged.results.map(item => item.index)).toEqual(habits.map((_, index) => index))
  expect(merged.results[100]).toMatchObject({ habitId: 'id-habit-100', title: 'habit-100' })
})

it('marks only the habits of a failed request as failed and keeps the earlier results', async () => {
  const { createHabitsInChunks } = await import('../utils/bulk-completion')
  const habits = Array.from({ length: 101 }, (_, index) => ({ title: `habit-${index}` }))
  const send = vi.fn(async (chunk: { title: string }[]) => {
    if (chunk.length === 1) throw new Error('Network request failed')
    return { results: chunk.map((habit, index) => ({ index, status: 'Success' as const, habitId: `id-${index}`, title: habit.title, error: null, field: null })) }
  })
  const merged = await createHabitsInChunks(habits, send)
  expect(merged.results.filter(item => item.status === 'Success')).toHaveLength(100)
  expect(merged.results[100]).toMatchObject({ status: 'Failed', title: 'habit-100', error: 'Network request failed', habitId: null })
})

it('sends no other request after the account changes', async () => {
  const { createHabitsInChunks } = await import('../utils/bulk-completion')
  let account = 'a'
  const send = vi.fn(async (chunk: { title: string }[]) => {
    account = 'b'
    return { results: chunk.map((habit, index) => ({ index, status: 'Success' as const, habitId: `id-${index}`, title: habit.title, error: null, field: null })) }
  })
  const merged = await createHabitsInChunks(Array.from({ length: 101 }, (_, index) => ({ title: `habit-${index}` })), send, () => account === 'a')
  expect(send).toHaveBeenCalledTimes(1)
  expect(merged.results).toHaveLength(100)
})

it('throws the first error when no request succeeds, and sends nothing for an empty list', async () => {
  const { createHabitsInChunks } = await import('../utils/bulk-completion')
  const failure = new Error('refused')
  await expect(createHabitsInChunks([{ title: 'a' }], async () => { throw failure })).rejects.toBe(failure)
  const send = vi.fn()
  expect(await createHabitsInChunks([], send)).toEqual({ results: [] })
  expect(send).not.toHaveBeenCalled()
  await expect(createHabitsInChunks([{ title: 'a' }], () => Promise.reject(new Error('plain')))).rejects.toThrow('plain')
})

it('parses a bulk restore answer with the item names of the API', async () => {
  const { bulkRestoreResponseSchema } = await import('../types/habit')
  expect(bulkRestoreResponseSchema.parse({
    results: [
      { index: 0, status: 'Success', habitId: 'a', cascadedHabitIds: ['b'] },
      { index: 1, status: 'Failed', habitId: 'c', error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' },
    ],
  }).results[1]).toMatchObject({ errorCode: 'HABIT_NOT_FOUND', error: 'Habit not found.' })
})

it('keeps the optional skip id and toDate of each bulk skip item and refuses invalid values', async () => {
  const { bulkSkipItemRequestSchema, bulkUndoSkipRequestSchema } = await import('../types/habit')
  const item = { habitId: 'habit-1', date: '2026-09-12', skipId: '11111111-1111-4111-8111-111111111111', toDate: '2026-09-14' }
  expect(bulkSkipItemRequestSchema.parse(item)).toEqual(item)
  expect(bulkSkipItemRequestSchema.parse({ habitId: 'habit-1' })).toEqual({ habitId: 'habit-1' })
  expect(bulkSkipItemRequestSchema.safeParse({ habitId: 'habit-1', skipId: 'not-a-uuid' }).success).toBe(false)
  expect(bulkSkipItemRequestSchema.safeParse({ habitId: 'habit-1', toDate: 'not-a-date' }).success).toBe(false)
  expect(bulkUndoSkipRequestSchema.parse({ items: [{ habitId: 'habit-1', skipId: item.skipId }] })).toEqual({
    items: [{ habitId: 'habit-1', skipId: item.skipId }],
  })
})

it('includes toDate in bulkItemIdentity and mints a fresh key and skipId when switching from a chosen day to next occurrence', async () => {
  const { bulkItemIdentity, getBulkCompletionReplay } = await import('../utils/bulk-completion')
  expect(bulkItemIdentity({ habitId: 'habit-1', date: '2026-12-16', toDate: '2026-12-21' }))
    .not.toBe(bulkItemIdentity({ habitId: 'habit-1', date: '2026-12-16' }))
  expect(bulkItemIdentity({ habitId: 'habit-1', date: '2026-12-16', toDate: '2026-12-21' }))
    .not.toBe(bulkItemIdentity({ habitId: 'habit-1', date: '2026-12-16', toDate: '2026-12-22' }))

  const replay = getBulkCompletionReplay({}, 1, 'skip')
  const moveAttempt = replay.prepare([{ habitId: 'habit-1', date: '2026-12-16', toDate: '2026-12-21' }], randomUUID, randomUUID)[0]!
  replay.markAttempted(moveAttempt)
  expect(moveAttempt.items[0]?.skipId).toBeTypeOf('string')

  const moveRetry = replay.prepare([{ habitId: 'habit-1', date: '2026-12-16', toDate: '2026-12-21' }], randomUUID, randomUUID)[0]!
  expect(moveRetry.idempotencyKey).toBe(moveAttempt.idempotencyKey)
  expect(moveRetry.items).toEqual(moveAttempt.items)

  const nextOccurrence = replay.prepare([{ habitId: 'habit-1', date: '2026-12-16' }], randomUUID, randomUUID)[0]!
  expect(nextOccurrence.idempotencyKey).not.toBe(moveAttempt.idempotencyKey)
  expect(nextOccurrence.items[0]?.toDate).toBeUndefined()
  expect(nextOccurrence.items[0]?.skipId).not.toBe(moveAttempt.items[0]?.skipId)
})
