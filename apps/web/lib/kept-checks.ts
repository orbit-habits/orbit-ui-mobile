'use client'

import type { StateStorage } from 'zustand/middleware'
import { getPersistStorage } from '@/lib/persist-storage'
import { onDemand } from '@/lib/on-demand'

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

/** After an attempt with no answer, the next one goes out this soon, so a server that works again saves the check well within 20 seconds (#3160). */
export const KEPT_CHECK_RETRY_MS = 3_000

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
const sending = new Map<string, number>()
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

function notify() {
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

function write(accountId: string, checks: KeptCheck[]) {
  try {
    if (checks.length === 0) store().removeItem(keptChecksStorageKey(accountId))
    else store().setItem(keptChecksStorageKey(accountId), JSON.stringify(checks))
  } catch {
    // WHY: a full or refused storage keeps the check only in this page, as before this store: https://developer.mozilla.org/en-US/docs/Web/API/Storage/setItem#exceptions
  }
  notify()
}

export function keepCheck(accountId: string, check: KeptCheck): { cancelled: boolean } {
  const result = addKeptCheck(readKeptChecks(accountId), check, sending)
  write(accountId, result.checks)
  return { cancelled: result.cancelled }
}

export function updateKeptCheck(accountId: string, key: string, patch: Partial<Pick<KeptCheck, 'waited' | 'mayHaveArrived'>>) {
  const checks = readKeptChecks(accountId)
  if (!checks.some((check) => check.key === key)) return
  write(accountId, checks.map((check) => check.key === key ? { ...check, ...patch } : check))
}

export function dropKeptCheck(accountId: string, key: string) {
  const checks = readKeptChecks(accountId)
  if (!checks.some((check) => check.key === key)) return
  write(accountId, checks.filter((check) => check.key !== key))
}

/** Called only after the person answered the question of the sign-out, or when nothing waits. */
export function forgetKeptChecks(accountId: string | null) {
  if (!accountId || readKeptChecks(accountId).length === 0) return
  write(accountId, [])
}

export function markSending(key: string, on: boolean) {
  if (on) sending.set(key, Date.now())
  else sending.delete(key)
  notify()
}

/** When the oldest attempt of this page that still waits for its answer started, or null. */
export function getSendingSince(): number | null {
  let since: number | null = null
  for (const started of sending.values()) since = since === null ? started : Math.min(since, started)
  return since
}

export function isSending(key: string): boolean {
  return sending.has(key)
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

/**
 * The part of the kept checks that sends them again, draws their progress and asks before a sign-out. Keeping and sending a check and the word with no connection
 * need no load, so this part waits for the first input or for a check that waits (#3160): the first page of Today carries none of it.
 */
export const keptChecksSync = onDemand(() => import('@/components/shell/kept-checks-sync'))

/** The question before a sign-out deletes the checks that wait. It loads at the sign-out; with no connection by then, the browser asks. */
export const signOutSheet = onDemand(() => import('@/components/ui/confirm-sheet'))
