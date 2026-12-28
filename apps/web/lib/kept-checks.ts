'use client'

import type { StateStorage } from 'zustand/middleware'
import { extractBackendStatus, isNetworkUnavailableError } from '@orbit/shared/utils'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { getPersistStorage } from '@/lib/persist-storage'

/**
 * A check or an undo of a habit that waits in this browser until the API saves it.
 * `key` is its Idempotency-Key, made once when the person pressed, and sent on each attempt, because `POST /habits/{id}/log` toggles.
 * `waited` is true once an attempt failed or the check was made with no connection: before it is sent again, the logs of its day are read,
 * so a check that another device made meanwhile is not undone. `mayHaveArrived` is true when an attempt could have reached the API.
 */
export interface KeptCheck {
  key: string
  habitId: string
  date: string
  takenAtUtc?: string
  intent: 'log' | 'unlog'
  madeAtUtc: string
  waited: boolean
  mayHaveArrived: boolean
}

/** A check that waits in this browser (`waiting`), that an undo cancelled before it left (`cancelled`), or that the API already had (`settled`). */
export type KeptCheckResult = { kept: 'waiting' | 'cancelled' | 'settled' }

export function isKeptCheckResult(value: unknown): value is KeptCheckResult {
  return typeof value === 'object' && value !== null && 'kept' in value
}

/**
 * How long one attempt of a kept check waits for each answer. It is shorter than the limit of a request, so a server that works again
 * after an attempt with no answer saves the check well within 20 seconds (#3160). An attempt that ends here goes again with the same key.
 */
export const KEPT_CHECK_ATTEMPT_MS = 8_000

const TRANSIENT_STATUSES = new Set([408, 429, 502, 503, 504])

/**
 * True when an attempt that ended with this error keeps its check for a later attempt: no answer, a busy server, an ended session or
 * another account in the session. Any other error is a refusal of the API, which drops the check and puts the habit back.
 */
export function keepsCheckAfter(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'TimeoutError') return true
  if (reportsAccountChanged(error)) return true
  const status = extractBackendStatus(error)
  if (status !== undefined) return status === 401 || TRANSIENT_STATUSES.has(status)
  return error instanceof TypeError || isNetworkUnavailableError(error)
}

const PREFIX = 'orbit_kept_checks:v1:'

export const keptChecksStorageKey = (accountId: string) => `${PREFIX}${accountId}`

function isKeptCheck(value: unknown): value is KeptCheck {
  if (typeof value !== 'object' || value === null) return false
  const check = value as Record<string, unknown>
  return typeof check.key === 'string' && typeof check.habitId === 'string' && typeof check.date === 'string'
    && (check.intent === 'log' || check.intent === 'unlog') && typeof check.madeAtUtc === 'string'
}

function parse(raw: string | null): KeptCheck[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter(isKeptCheck).map((check) => ({ ...check, waited: check.waited === true, mayHaveArrived: check.mayHaveArrived === true })) : []
  } catch {
    return []
  }
}

/** What a new press does to the kept checks of one account: an undo of a check that never left this browser cancels it, so nothing is sent. */
export function addKeptCheck(checks: readonly KeptCheck[], check: KeptCheck, sending: { has: (key: string) => boolean }): { checks: KeptCheck[]; cancelled: boolean } {
  let index = -1
  checks.forEach((kept, at) => { if (kept.habitId === check.habitId && kept.date === check.date) index = at })
  const last = index === -1 ? undefined : checks[index]
  if (last && last.intent !== check.intent && !last.mayHaveArrived && !sending.has(last.key)) {
    return { checks: checks.filter((_, at) => at !== index), cancelled: true }
  }
  return { checks: [...checks, check], cancelled: false }
}

const listeners = new Set<() => void>()
/** The checks that an attempt of this page is sending, with when it started. An undo never cancels one of them. */
export const sending = new Map<string, number>()
const snapshots = new Map<string, { raw: string | null; checks: KeptCheck[] }>()
let storage: StateStorage | null = null

function store(): StateStorage {
  storage ??= getPersistStorage()
  return storage
}

function rawOf(accountId: string): string | null {
  try {
    const raw = store().getItem(keptChecksStorageKey(accountId))
    return typeof raw === 'string' ? raw : null
  } catch {
    return null
  }
}

export function notifyKeptChecks() {
  for (const listener of listeners) listener()
}

/** The kept checks of one account, in the order they were made. Another account never reads them. */
export function readKeptChecks(accountId: string | null): KeptCheck[] {
  if (!accountId) return EMPTY
  const raw = rawOf(accountId)
  const cached = snapshots.get(accountId)
  if (cached && cached.raw === raw) return cached.checks
  const checks = parse(raw)
  snapshots.set(accountId, { raw, checks })
  return checks
}

const EMPTY: KeptCheck[] = []

export function writeKeptChecks(accountId: string, checks: KeptCheck[]) {
  try {
    if (checks.length === 0) store().removeItem(keptChecksStorageKey(accountId))
    else store().setItem(keptChecksStorageKey(accountId), JSON.stringify(checks))
  } catch {
    // WHY: a full or refused storage keeps the check only in this page, as before this store: https://developer.mozilla.org/en-US/docs/Web/API/Storage/setItem#exceptions
  }
  notifyKeptChecks()
}

export function keepCheck(accountId: string, check: KeptCheck): { cancelled: boolean } {
  const result = addKeptCheck(readKeptChecks(accountId), check, sending)
  writeKeptChecks(accountId, result.checks)
  return { cancelled: result.cancelled }
}

/** Called only after the person answered the question of the sign-out, or when nothing waits. */
export function forgetKeptChecks(accountId: string | null) {
  if (!accountId || readKeptChecks(accountId).length === 0) return
  writeKeptChecks(accountId, [])
}

export function subscribeKeptChecks(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) listener()
  }
  globalThis.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    globalThis.removeEventListener('storage', onStorage)
  }
}

type KeptChecksUi = typeof import('@/components/shell/kept-checks-sync')

let sender: Promise<typeof import('@/lib/kept-check-sender')> | null = null
let ui: Promise<KeptChecksUi> | null = null
let loadedUi: KeptChecksUi | null = null

/**
 * The code that sends a kept check. Only a press needs it, so the first page of Today carries none of it (apps/web/perf/config.json).
 * A load that fails runs again at the next call.
 */
export function loadKeptCheckSender() {
  sender ??= import('@/lib/kept-check-sender').catch((error: unknown) => {
    sender = null
    throw error
  })
  return sender
}

/**
 * The part that sends the kept checks again, draws them and their progress, and asks before a sign-out. It loads at the first input
 * or at once when a check waits (#3160), with a plain import, because the first page of Today must stay inside its speed budget.
 */
export function loadKeptChecksUi() {
  ui ??= import('@/components/shell/kept-checks-sync').then((module) => {
    loadedUi = module
    notifyKeptChecks()
    return module
  }, (error: unknown) => {
    ui = null
    throw error
  })
  return ui
}

export function getLoadedKeptChecksUi(): KeptChecksUi | null {
  return loadedUi
}

