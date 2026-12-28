'use client'

import { z } from 'zod'
import type { LogHabitRequest } from '@orbit/shared'
import type { LogHabitResponse } from '@orbit/shared/types/habit'
import { habitLogSchema } from '@orbit/shared/types/calendar'
import { API } from '@orbit/shared/api'
import { extractBackendStatus, isNetworkUnavailableError } from '@orbit/shared/utils'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { fetchJson } from '@/lib/api-fetch'
import { logHabit } from '@/lib/actions/habits'
import { getHeldAccountId } from '@/stores/auth-store'
import { dropKeptCheck, isSending, KEPT_CHECK_RETRY_MS, markSending, readKeptChecks, updateKeptCheck, type KeptCheck, type KeptCheckResult } from '@/lib/kept-checks'

export type KeptCheckOutcome =
  | { kind: 'saved'; response: LogHabitResponse | null }
  | { kind: 'kept'; accountChanged?: Error }
  | { kind: 'refused'; error: unknown }

const TRANSIENT_STATUSES = new Set([408, 429, 502, 503, 504])

function isTransient(error: unknown): boolean {
  const status = extractBackendStatus(error)
  if (status !== undefined) return TRANSIENT_STATUSES.has(status)
  return error instanceof TypeError || isNetworkUnavailableError(error)
}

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

async function readLogsOfDay(check: KeptCheck) {
  const query = new URLSearchParams({ from: check.date, to: check.date })
  return fetchJson(`${API.habits.logs(check.habitId)}?${query.toString()}`, z.array(habitLogSchema))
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
  try {
    if (check.waited && isSettledOnServer(check, await readLogsOfDay(check))) {
      dropKeptCheck(accountId, check.key)
      return { kind: 'saved', response: null }
    }
    attempt.posted = true
    const response = await logHabit(check.habitId, bodyOf(check, firstBody), intendedAccountId, check.key)
    dropKeptCheck(accountId, check.key)
    return { kind: 'saved', response }
  } catch (error) {
    return failedAttempt(accountId, check, error, attempt.posted)
  } finally {
    markSending(check.key, false)
  }
}

/**
 * Sends a check that the person just made and that is already kept. A check of a habit and day that already has a waiting change goes out after it, any other at once.
 * A refusal throws, as does an account change, which the press still reports; the check then stays kept for the account that made it.
 */
export async function sendNewCheck(accountId: string, check: KeptCheck, intendedAccountId: string | null, firstBody?: LogHabitRequest): Promise<LogHabitResponse | KeptCheckResult> {
  if (readKeptChecks(accountId).some((kept) => kept.key !== check.key && kept.habitId === check.habitId && kept.date === check.date)) {
    void flushKeptChecks(accountId)
    return { kept: 'waiting' }
  }
  const outcome = await sendKeptCheck(accountId, check, intendedAccountId, firstBody)
  if (outcome.kind === 'refused') throw outcome.error
  if (outcome.kind === 'kept' && outcome.accountChanged) throw outcome.accountChanged
  if (outcome.kind === 'kept') return { kept: 'waiting' }
  return outcome.response ?? { kept: 'settled' }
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
  if (!isTransient(error) && !waitsForAccount) {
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
