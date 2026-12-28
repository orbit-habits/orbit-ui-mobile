import type { ParentPromptContinuation } from '../types/sync'
import { extractBackendStatus } from './error-utils'
import { isNetworkUnavailableError } from './network-error'
import { MAX_BULK_OPERATION_SIZE } from '../api/constants'
import type { BulkCreateResponse } from '../types/habit'

export interface BulkRetryChunk<T> {
  items: T[]
  idempotencyKey: string
}

export type BulkCompletionInput<T> = T[] | {
  items: T[]
  retryChunks?: BulkRetryChunk<T>[]
  parentPromptContinuation?: ParentPromptContinuation
  /** Runs after the person took the whole group back. */
  onUndo?: () => void
}

export function normalizeBulkCompletionInput<T>(input: BulkCompletionInput<T>): {
  items: T[]
  retryChunks?: BulkRetryChunk<T>[]
  parentPromptContinuation?: ParentPromptContinuation
  onUndo?: () => void
} {
  return Array.isArray(input) ? { items: input } : input
}

/** Splits items into requests of at most the API limit (https://google.aip.dev/231). */
export function chunkBulkItems<T>(items: readonly T[], size: number = MAX_BULK_OPERATION_SIZE): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size))
  return chunks
}

/**
 * Creates habits in requests of at most the API limit and merges the per-item results into one.
 * A request that fails marks its own items as failed, so the earlier requests keep their result.
 * When no request succeeds, the first error is thrown.
 * No request starts after `isCurrent` says that the account changed, so no habit of one account goes to the next one.
 */
export async function createHabitsInChunks<THabit extends { title: string }>(
  habits: readonly THabit[],
  send: (chunk: THabit[]) => Promise<BulkCreateResponse>,
  isCurrent: () => boolean = () => true,
): Promise<BulkCreateResponse> {
  const results: BulkCreateResponse['results'] = []
  let firstError: Error | undefined
  let succeeded = false
  for (const chunk of chunkBulkItems(habits)) {
    if (!isCurrent()) break
    try {
      const response = await send(chunk)
      succeeded = true
      for (const item of response.results) results.push({ ...item, index: results.length })
    } catch (error) {
      const failure = error instanceof Error ? error : new Error('Request failed', { cause: error })
      firstError ??= failure
      for (const habit of chunk) results.push(failedCreateItem(results.length, habit.title, failure))
    }
  }
  if (!succeeded && firstError) throw firstError
  return { results }
}

function failedCreateItem(index: number, title: string, failure: Error): BulkCreateResponse['results'][number] {
  return { index, status: 'Failed', habitId: null, title, error: failure.message, field: null }
}

export function buildBulkCompletionChunks<T extends { habitId: string; date?: string; toDate?: string; skipId?: string }>(
  input: BulkCompletionInput<T>,
  createIdempotencyKey: () => string,
  createSkipId?: () => string,
): (BulkRetryChunk<T> & { indices: number[] })[] {
  const { items, retryChunks = [] } = normalizeBulkCompletionInput(input)
  const retainedIds = new Set(retryChunks.flatMap(chunk => chunk.items.map(bulkItemIdentity)))
  const remaining = items.filter(item => !retainedIds.has(bulkItemIdentity(item)))
  const chunks = [...retryChunks]
  for (const slice of chunkBulkItems(remaining)) {
    const chunkItems = createSkipId
      ? slice.map(item => (item.skipId ? item : { ...item, skipId: createSkipId() }))
      : slice
    chunks.push({ items: chunkItems, idempotencyKey: createIdempotencyKey() })
  }
  return chunks.map(chunk => ({
    ...chunk,
    indices: chunk.items.map(item => items.findIndex(request => bulkItemIdentity(request) === bulkItemIdentity(item))),
  }))
}

interface BulkCompletionItem {
  habitId: string
  date?: string
  toDate?: string
  skipId?: string
}

export function bulkItemIdentity(item: Pick<BulkCompletionItem, 'habitId' | 'date' | 'toDate'>): string {
  return JSON.stringify([item.habitId, item.date, item.toDate])
}

class BulkCompletionReplay {
  private readonly chunksByItem = new Map<string, BulkRetryChunk<BulkCompletionItem>>()

  prepare(
    input: BulkCompletionInput<BulkCompletionItem>,
    createIdempotencyKey: () => string,
    createSkipId?: () => string,
  ): (BulkRetryChunk<BulkCompletionItem> & { indices: number[] })[] {
    const { items, retryChunks = [] } = normalizeBulkCompletionInput(input)
    const retained = new Set<BulkRetryChunk<BulkCompletionItem>>()
    for (const item of items) {
      const chunk = this.chunksByItem.get(bulkItemIdentity(item))
      if (chunk) retained.add(chunk)
    }
    for (const chunk of retryChunks) {
      if (!chunk.items.some(item => this.chunksByItem.has(bulkItemIdentity(item)))) retained.add(chunk)
    }
    return buildBulkCompletionChunks({ items, retryChunks: [...retained] }, createIdempotencyKey, createSkipId)
  }

  markAttempted(chunk: BulkRetryChunk<BulkCompletionItem>): void {
    for (const item of chunk.items) this.chunksByItem.set(bulkItemIdentity(item), chunk)
  }

  resolve(idempotencyKey: string): void {
    for (const [identity, chunk] of this.chunksByItem) {
      if (chunk.idempotencyKey === idempotencyKey) this.chunksByItem.delete(identity)
    }
  }
}

const replayOwners = new WeakMap<object, { generation: number; log: BulkCompletionReplay; skip: BulkCompletionReplay }>()

export function getBulkCompletionReplay(owner: object, generation: number, mode: 'log' | 'skip'): BulkCompletionReplay {
  let scope = replayOwners.get(owner)
  if (!scope || scope.generation !== generation) {
    scope = { generation, log: new BulkCompletionReplay(), skip: new BulkCompletionReplay() }
    replayOwners.set(owner, scope)
  }
  return scope[mode]
}

export function isBulkGatewayFailure(error: unknown): boolean {
  return [502, 503, 504].includes(extractBackendStatus(error) ?? 0) ||
    error instanceof TypeError || isNetworkUnavailableError(error) ||
    (error instanceof Error && /^(failed to fetch|fetch failed|network request failed|network request timed out|load failed)$/i.test(error.message))
}
