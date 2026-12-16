import { createApiClientError } from '@orbit/shared'
import { API } from '@orbit/shared/api'
import type { PersistedQueuedMutation } from '@orbit/shared/types/sync'
import { ApiClientError } from '@orbit/shared/utils'
import { z } from 'zod'

/**
 * Joins runs of queued single habit mutations into the bulk routes of the API on replay.
 * Precedents: https://developer.todoist.com/api/v1/sync/overview (one request, at most 100 commands) and
 * https://google.aip.dev/231 (batch methods). The joined request exists only during the replay: the queue keeps the
 * single mutations until the response settles each one.
 */

export const MAX_JOINED_ITEMS = 100

export type JoinKind = 'log' | 'unlog' | 'skip' | 'delete' | 'undoSkip' | 'restore'

export interface JoinItem {
  habitId: string
  date?: string
  skipId?: string
}

export interface JoinEntry {
  kind: JoinKind
  mutation: PersistedQueuedMutation
  item: JoinItem
}

interface JoinSpec {
  endpoint: string
  method: 'POST' | 'DELETE'
  body: (items: JoinItem[]) => unknown
  failureIsSuccess: (result: JoinedItemResult) => boolean
}

const itemsBody = (items: JoinItem[]) => ({ items: items.map(({ habitId, date }) => ({ habitId, date })) })
const skipBody = (items: JoinItem[]) => ({ items: items.map(({ habitId, date, skipId }) => ({ habitId, date, skipId })) })
const idsBody = (items: JoinItem[]) => ({ habitIds: items.map((item) => item.habitId) })

export const JOIN_SPECS: Record<JoinKind, JoinSpec> = {
  log: { endpoint: API.habits.bulkLog, method: 'POST', body: itemsBody, failureIsSuccess: () => false },
  unlog: { endpoint: '/api/habits/bulk/unlog', method: 'POST', body: itemsBody, failureIsSuccess: () => false },
  skip: { endpoint: API.habits.bulkSkip, method: 'POST', body: skipBody, failureIsSuccess: () => false },
  delete: { endpoint: API.habits.bulk, method: 'DELETE', body: idsBody, failureIsSuccess: () => true },
  undoSkip: {
    endpoint: '/api/habits/bulk/skip/undo',
    method: 'POST',
    body: (items) => ({ items: items.map(({ habitId, skipId }) => ({ habitId, skipId })) }),
    failureIsSuccess: (result) => result.errorCode === 'SKIP_NOT_FOUND',
  },
  restore: { endpoint: '/api/habits/bulk/restore', method: 'POST', body: idsBody, failureIsSuccess: () => false },
}

const joinedItemResultSchema = z.object({
  index: z.number(),
  status: z.enum(['Success', 'Failed']),
  habitId: z.string(),
  error: z.string().nullish(),
  errorCode: z.string().nullish(),
})
export type JoinedItemResult = z.infer<typeof joinedItemResultSchema>

export const joinedResultSchema = z.object({ results: z.array(joinedItemResultSchema) })
export type JoinedResult = z.infer<typeof joinedResultSchema>

const HABIT_PATH = '/api/habits/'
const JOINABLE_TYPES = new Set(['logHabit', 'skipHabit', 'deleteHabit', 'restoreHabit', 'undoSkipHabit'])

/** True for the single mutation types that have a bulk route. */
export function isJoinableType(type: string): boolean {
  return JOINABLE_TYPES.has(type)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseDate(payload: unknown, allowed: readonly string[]): { date?: string } | null {
  if (payload === null || payload === undefined) return {}
  if (!isPlainObject(payload) || !Object.keys(payload).every((key) => allowed.includes(key))) return null
  const date = payload.date
  if (date === undefined) return {}
  return typeof date === 'string' ? { date } : null
}

function parseSkipPayload(payload: unknown): { date?: string; skipId?: string } | null {
  const parsed = parseDate(payload, ['date', 'skipId'])
  if (!parsed) return null
  const skipId = isPlainObject(payload) ? payload.skipId : undefined
  if (skipId === undefined) return parsed
  return typeof skipId === 'string' ? { ...parsed, skipId } : null
}

function habitIdFrom(endpoint: string, suffix: string): string | null {
  if (!endpoint.startsWith(HABIT_PATH) || !endpoint.endsWith(suffix)) return null
  const id = endpoint.slice(HABIT_PATH.length, endpoint.length - suffix.length)
  return id.length > 0 && !id.includes('/') && !id.startsWith('offline-') ? id : null
}

const isEmptyPayload = (payload: unknown): boolean => payload === null || payload === undefined

type JoinEntryBuilder = (mutation: PersistedQueuedMutation) => JoinEntry | null

function logJoinEntry(mutation: PersistedQueuedMutation): JoinEntry | null {
  const { endpoint, method, payload, intent } = mutation
  if (method !== 'POST' || (intent !== 'log' && intent !== 'unlog')) return null
  const habitId = habitIdFrom(endpoint, '/log')
  const parsed = parseDate(payload, ['date'])
  return habitId && parsed ? { kind: intent, mutation, item: { habitId, ...parsed } } : null
}

function skipJoinEntry(mutation: PersistedQueuedMutation): JoinEntry | null {
  if (mutation.method !== 'POST') return null
  const habitId = habitIdFrom(mutation.endpoint, '/skip')
  const parsed = parseSkipPayload(mutation.payload)
  return habitId && parsed ? { kind: 'skip', mutation, item: { habitId, ...parsed } } : null
}

function deleteJoinEntry(mutation: PersistedQueuedMutation): JoinEntry | null {
  if (mutation.method !== 'DELETE' || !isEmptyPayload(mutation.payload)) return null
  const habitId = habitIdFrom(mutation.endpoint, '')
  return habitId ? { kind: 'delete', mutation, item: { habitId } } : null
}

function restoreJoinEntry(mutation: PersistedQueuedMutation): JoinEntry | null {
  if (mutation.method !== 'POST' || !isEmptyPayload(mutation.payload)) return null
  const habitId = habitIdFrom(mutation.endpoint, '/restore')
  return habitId ? { kind: 'restore', mutation, item: { habitId } } : null
}

function undoSkipJoinEntry(mutation: PersistedQueuedMutation): JoinEntry | null {
  if (mutation.method !== 'POST') return null
  const match = /^\/api\/habits\/([^/]+)\/skip\/([^/]+)\/undo$/.exec(mutation.endpoint)
  const habitId = match?.[1]
  const skipId = match?.[2]
  return habitId && skipId && !habitId.startsWith('offline-')
    ? { kind: 'undoSkip', mutation, item: { habitId, skipId } }
    : null
}

const JOIN_ENTRY_BUILDERS: Record<string, JoinEntryBuilder> = {
  logHabit: logJoinEntry,
  skipHabit: skipJoinEntry,
  deleteHabit: deleteJoinEntry,
  restoreHabit: restoreJoinEntry,
  undoSkipHabit: undoSkipJoinEntry,
}

function toJoinEntry(mutation: PersistedQueuedMutation): JoinEntry | null {
  const build = Object.hasOwn(JOIN_ENTRY_BUILDERS, mutation.type) ? JOIN_ENTRY_BUILDERS[mutation.type] : undefined
  return build ? build(mutation) : null
}

/**
 * The join entry of a mutation, or null when the mutation must go as a single request. A mutation that a single
 * request may have reached already (it failed, or it retried) keeps its own key and never joins. Only a mutation
 * that an earlier joined request carried (it has a join key) may join again.
 */
export function joinEntryOf(
  mutation: PersistedQueuedMutation,
  unavailable: ReadonlySet<JoinKind>,
): JoinEntry | null {
  const entry = toJoinEntry(mutation)
  if (!entry || unavailable.has(entry.kind)) return null
  const untouched = (mutation.status ?? 'pending') === 'pending' && mutation.retries === 0 && !mutation.lastError
  return mutation.joinKey !== undefined || untouched ? entry : null
}

/** Splits a run of one kind into requests of at most 100 items, never mixing two earlier requests, never repeating a habit. */
export function segmentJoinRun(entries: JoinEntry[]): JoinEntry[][] {
  const segments: JoinEntry[][] = []
  let current: JoinEntry[] = []
  let habits = new Set<string>()
  for (const entry of entries) {
    const previous = current.at(-1)
    if (previous && (
      previous.mutation.joinKey !== entry.mutation.joinKey ||
      current.length >= MAX_JOINED_ITEMS ||
      habits.has(entry.item.habitId)
    )) {
      segments.push(current)
      current = []
      habits = new Set()
    }
    current.push(entry)
    habits.add(entry.item.habitId)
  }
  if (current.length > 0) segments.push(current)
  return segments
}

function hash64(text: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1
  return a > b ? 1 : 0
}

/** The idempotency key of a joined request: the same set of mutation ids gives the same key, in any order. */
export function deriveJoinKey(kind: JoinKind, mutationIds: readonly string[]): string {
  const text = [...mutationIds].sort(compareCodeUnits).join('|')
  return `join-${kind}-${mutationIds.length}-${hash64(text, 0)}${hash64(text, 0x9e3779b9)}`
}

export function buildJoinedBody(kind: JoinKind, items: JoinItem[]): string {
  return JSON.stringify(JOIN_SPECS[kind].body(items))
}

/** The result of one item, or null when the response does not answer for that item. */
export function findJoinedResult(response: JoinedResult | undefined, index: number, item: JoinItem): JoinedItemResult | null {
  const result = response?.results.find((candidate) => candidate.index === index)
  return result?.habitId === item.habitId ? result : null
}

/** The error that the single form of a failed item would have thrown, so that it takes the same drop or retry path. */
export function joinedItemError(result: JoinedItemResult): Error {
  const status = result.errorCode === 'PAY_GATE' ? 403 : result.errorCode === 'MUTATION_FAILED' ? 500 : 400
  return createApiClientError(status, { error: result.error ?? 'Bulk item failed', code: result.errorCode }, 'Bulk item failed')
}

const SINGLE_FALLBACK_STATUSES = [400, 404, 405, 409, 410, 422]

/** The status when the server refused the joined request as a whole, so that the single requests decide each mutation. */
export function refusedJoinedRequest(error: unknown): number | null {
  return error instanceof ApiClientError && error.code !== 'PAY_GATE' && SINGLE_FALLBACK_STATUSES.includes(error.status)
    ? error.status
    : null
}
