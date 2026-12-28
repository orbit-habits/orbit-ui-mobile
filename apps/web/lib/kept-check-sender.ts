'use client'

import { z } from 'zod'
import type { LogHabitRequest } from '@orbit/shared'
import type { LogHabitResponse } from '@orbit/shared/types/habit'
import { habitLogSchema } from '@orbit/shared/types/calendar'
import { API } from '@orbit/shared/api'
import { extractBackendStatus } from '@orbit/shared/utils'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { fetchJson } from '@/lib/api-fetch'
import { logHabit } from '@/lib/actions/habits'
import { getHeldAccountId } from '@/stores/auth-store'
import { KEPT_CHECK_ATTEMPT_MS, keepsCheckAfter, notifyKeptChecks, readKeptChecks, sending, writeKeptChecks, type KeptCheck } from '@/lib/kept-checks'

/** After an attempt with no answer, the next one goes out this soon, so a server that works again saves the check well within 20 seconds (#3160). */
export const KEPT_CHECK_RETRY_MS = 3_000

export function updateKeptCheck(accountId: string, key: string, patch: Partial<Pick<KeptCheck, 'waited' | 'mayHaveArrived'>>) {
  const checks = readKeptChecks(accountId)
  if (!checks.some((check) => check.key === key)) return
  writeKeptChecks(accountId, checks.map((check) => check.key === key ? { ...check, ...patch } : check))
}

export function dropKeptCheck(accountId: string, key: string) {
  const checks = readKeptChecks(accountId)
  if (!checks.some((check) => check.key === key)) return
  writeKeptChecks(accountId, checks.filter((check) => check.key !== key))
}

export function markSending(key: string, on: boolean) {
  if (on) sending.set(key, Date.now())
  else sending.delete(key)
  notifyKeptChecks()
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

export type KeptCheckOutcome =
  | { kind: 'saved'; response: LogHabitResponse | null }
  | { kind: 'kept'; accountChanged?: Error }
  | { kind: 'refused'; error: unknown }

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

type Listener = { saved: (check: KeptCheck) => void; refused: (check: KeptCheck, error: unknown) => void }
let listener: Listener | null = null
const untold: ((heard: Listener) => void)[] = []

function tell(event: (heard: Listener) => void) {
  if (listener) event(listener)
  else untold.push(event)
}

/** The app layout hears a kept check that another moment saved or that the API refused, to refresh the screen or put the habit back. What happened before it listens, it hears when it starts. */
export function listenToKeptChecks(next: Listener): () => void {
  listener = next
  for (const event of untold.splice(0)) event(next)
  return () => { if (listener === next) listener = null }
}

/** True when the logs of the day of a kept check already hold the state that it asks for, so sending it would toggle that state back. */
export function isSettledOnServer(check: Pick<KeptCheck, 'date' | 'intent'>, logsOfDay: readonly { date: string }[]): boolean {
  const logged = logsOfDay.some((log) => log.date.slice(0, 10) === check.date)
  return logged === (check.intent === 'log')
}

async function readLogsOfDay(check: KeptCheck, signal: AbortSignal) {
  const query = new URLSearchParams({ from: check.date, to: check.date })
  return fetchJson(`${API.habits.logs(check.habitId)}?${query.toString()}`, z.array(habitLogSchema), undefined, signal)
}

/**
 * One attempt to send a kept check. A check that already waited first reads the logs of its day, so a state that the API already has
 * (from an earlier attempt or from another device) is dropped and not toggled back. A refusal drops it; no answer keeps it for the next attempt.
 */
export async function sendKeptCheck(accountId: string, check: KeptCheck, intendedAccountId: string | null, firstBody?: LogHabitRequest): Promise<KeptCheckOutcome> {
  if (isOffline()) {
    if (!check.waited) updateKeptCheck(accountId, check.key, { waited: true })
    return { kind: 'kept' }
  }
  markSending(check.key, true)
  const attempt = { posted: false }
  const signal = AbortSignal.timeout(KEPT_CHECK_ATTEMPT_MS)
  try {
    if (check.waited && isSettledOnServer(check, await readLogsOfDay(check, signal))) {
      dropKeptCheck(accountId, check.key)
      return { kind: 'saved', response: null }
    }
    attempt.posted = true
    const response = await logHabit(check.habitId, bodyOf(check, firstBody), intendedAccountId, check.key, AbortSignal.timeout(KEPT_CHECK_ATTEMPT_MS))
    dropKeptCheck(accountId, check.key)
    return { kind: 'saved', response }
  } catch (error) {
    return failedAttempt(accountId, check, error, attempt.posted)
  } finally {
    markSending(check.key, false)
  }
}

/** Marks a check whose first attempt, made from the press before this part loaded, got no answer, and plans its next attempt. */
export function afterFirstAttempt(accountId: string, check: KeptCheck, error: unknown) {
  failedAttempt(accountId, check, error, true)
}

// WHY: a check sent again after its day ended still belongs to the day it was made, so it names that day; a first attempt sends what the press sent, https://github.com/orbit-habits/orbit-tickets/issues/3160
function bodyOf(check: KeptCheck, firstBody: LogHabitRequest | undefined): LogHabitRequest | undefined {
  if (!check.waited) return firstBody
  return { date: check.date, ...(check.takenAtUtc ? { takenAtUtc: check.takenAtUtc } : {}) }
}

// WHY: an ended session or another account in the session is no refusal of the check, so it waits for its account to sign in again, https://github.com/orbit-habits/orbit-tickets/issues/3160
function failedAttempt(accountId: string, check: KeptCheck, error: unknown, posted: boolean): KeptCheckOutcome {
  const accountChanged = reportsAccountChanged(error)
  const waitsForAccount = accountChanged || extractBackendStatus(error) === 401
  if (!keepsCheckAfter(error)) {
    dropKeptCheck(accountId, check.key)
    return { kind: 'refused', error }
  }
  updateKeptCheck(accountId, check.key, { waited: true, ...(posted ? { mayHaveArrived: true } : {}) })
  if (!waitsForAccount) scheduleRetry(accountId)
  return accountChanged ? { kind: 'kept', accountChanged: error instanceof Error ? error : new Error(String(error)) } : { kind: 'kept' }
}

// WHY: the changes of one habit and day go out in the order they were made, because the endpoint toggles, https://github.com/orbit-habits/orbit-tickets/issues/3160
function nextToSend(checks: readonly KeptCheck[]): KeptCheck | undefined {
  const held = new Set<string>()
  for (const check of checks) {
    const day = `${check.habitId}:${check.date}`
    if (isSending(check.key)) held.add(day)
    else if (!held.has(day)) return check
  }
  return undefined
}

let flushing: Promise<void> | null = null

async function sendInOrder(accountId: string) {
  for (;;) {
    if (isOffline() || getHeldAccountId() !== accountId) return
    const next = nextToSend(readKeptChecks(accountId))
    if (!next) return
    const outcome = await sendKeptCheck(accountId, { ...next, waited: true }, accountId)
    if (outcome.kind === 'kept') return
    if (outcome.kind === 'saved') tell((heard) => heard.saved(next))
    else tell((heard) => heard.refused(next, outcome.error))
  }
}

let retryTimer: ReturnType<typeof setTimeout> | null = null

function scheduleRetry(accountId: string) {
  if (retryTimer !== null) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    void flushKeptChecks(accountId)
  }, KEPT_CHECK_RETRY_MS)
}

/**
 * Sends the kept checks of the account, one at a time and in the order the person made them, until one gets no answer.
 * It runs when the page opens, when the network returns and after an attempt with no answer. Each check goes with its own account,
 * so the API route refuses it while another account holds the session.
 */
export function flushKeptChecks(accountId: string): Promise<void> {
  if (flushing) return flushing
  const run = sendInOrder(accountId).finally(() => { if (flushing === run) flushing = null })
  flushing = run
  return flushing
}
