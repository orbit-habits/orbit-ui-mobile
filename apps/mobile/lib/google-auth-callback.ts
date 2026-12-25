import type { BackendLoginResponse } from '@orbit/shared/types/auth'
import { useSyncExternalStore } from 'react'
import { APP_LINK_ORIGIN } from '@/lib/app-link-origin'
import * as SecureStore from 'expo-secure-store'
import { createAuthReturnUrlAttempt, isAuthReturnUrlAttemptCurrent } from './auth-flow'

export const AUTH_CALLBACK_URL = `${APP_LINK_ORIGIN}/auth-callback`
const GOOGLE_AUTH_ATTEMPTS_KEY = 'google_auth_attempt'
const GOOGLE_AUTH_ATTEMPT_WINDOW_MS = 10 * 60 * 1000
// WHY: SecureStore can refuse a value over 2048 bytes, and five attempts need about 1000 https://docs.expo.dev/versions/latest/sdk/securestore/
const GOOGLE_AUTH_ATTEMPTS_KEPT = 5

interface GoogleAuthAttempt {
  verifier: string
  state: string
  startedAt: number
}

interface PendingGoogleAuthSessionState {
  callbackUrl: string | null
  isPending: boolean
  returnUrlAttemptId: string | null
}

export interface GoogleAuthParams {
  code?: string
  state?: string
  error?: string
  error_description?: string
}

interface ResolveGoogleAuthCallbackUrlInput {
  sessionCallbackUrl?: string | null
  rawUrl?: string | null
  params: Record<string, string | string[] | undefined>
  callbackUrl?: string
}

let pendingGoogleAuthSession: PendingGoogleAuthSessionState = {
  callbackUrl: null, isPending: false, returnUrlAttemptId: null,
}
let pendingCredentials: { verifier: string; state: string } | null = null
let pendingAttemptOperation: Promise<void> = Promise.resolve()
export type GoogleAuthCompletion =
  | { status: 'reactivated'; response: BackendLoginResponse; sessionEpoch: number }
  | { status: 'failed'; errorKey?: string }
  | void

let pendingCompletion: { returnUrlAttemptId: string; promise: Promise<GoogleAuthCompletion> } | null = null
const listeners = new Set<() => void>()
const errorLoginListeners = new Set<() => void>()
let googleErrorLoginAllowed = false

function emit() { listeners.forEach((listener) => listener()) }
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function snapshot() { return pendingGoogleAuthSession }

function queuePendingAttempt(operation: () => Promise<void>): Promise<void> {
  const result = pendingAttemptOperation.then(operation, operation)
  pendingAttemptOperation = result.then(() => {}, () => {
    // WHY: The caller of queuePendingAttempt receives this rejection through result, and the tail only orders the next operation: https://github.com/thomasluizon/orbit-tickets/issues/2704
  })
  return result
}

function isGoogleAuthAttempt(entry: unknown): entry is GoogleAuthAttempt {
  if (!entry || typeof entry !== 'object') return false
  const { verifier, state, startedAt } = entry as Record<string, unknown>
  return typeof verifier === 'string' && typeof state === 'string' && typeof startedAt === 'number'
}

async function readStoredAttempts(): Promise<GoogleAuthAttempt[]> {
  const raw = await SecureStore.getItemAsync(GOOGLE_AUTH_ATTEMPTS_KEY)
  if (!raw) return []
  let stored: unknown
  try { stored = JSON.parse(raw) } catch { return [] }
  const now = Date.now()
  return Array.isArray(stored) ? stored.filter(isGoogleAuthAttempt)
    .filter(({ startedAt }) => startedAt <= now && now - startedAt < GOOGLE_AUTH_ATTEMPT_WINDOW_MS) : []
}

function writeStoredAttempts(attempts: GoogleAuthAttempt[]): Promise<void> {
  return attempts.length > 0 ? SecureStore.setItemAsync(GOOGLE_AUTH_ATTEMPTS_KEY, JSON.stringify(attempts))
    : SecureStore.deleteItemAsync(GOOGLE_AUTH_ATTEMPTS_KEY)
}

export function usePendingGoogleAuthSession() {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export function allowGoogleErrorLogin(): void {
  googleErrorLoginAllowed = true
  errorLoginListeners.forEach((listener) => listener())
}

export function clearGoogleErrorLogin(): void {
  googleErrorLoginAllowed = false
  errorLoginListeners.forEach((listener) => listener())
}

export function useGoogleErrorLogin(): boolean {
  return useSyncExternalStore(
    (listener) => {
      errorLoginListeners.add(listener)
      return () => { errorLoginListeners.delete(listener) }
    },
    () => googleErrorLoginAllowed,
    () => googleErrorLoginAllowed,
  )
}

export function markPendingGoogleAuthSession(returnUrlAttemptId: string, verifier: string, state: string): Promise<void> {
  pendingCompletion = null
  pendingCredentials = { verifier, state }
  pendingGoogleAuthSession = { callbackUrl: null, isPending: true, returnUrlAttemptId }
  emit()
  const attempt = { verifier, state, startedAt: Date.now() }
  return queuePendingAttempt(async () => {
    // WHY: A read that the phone refuses must not stop a new sign-in, and the write replaces the record https://docs.expo.dev/versions/latest/sdk/securestore/
    const earlier = await readStoredAttempts().catch((): GoogleAuthAttempt[] => [])
    await writeStoredAttempts([attempt, ...earlier].slice(0, GOOGLE_AUTH_ATTEMPTS_KEPT))
  })
}

export function getPendingGoogleAuthVerifier(state: string): string | null {
  return pendingCredentials?.state === state ? pendingCredentials.verifier : null
}

export function hasPendingGoogleAuthSession(): boolean {
  return pendingCredentials !== null
    && (pendingGoogleAuthSession.isPending || pendingGoogleAuthSession.callbackUrl !== null)
}

export function dismissPendingGoogleAuthSession(returnUrlAttemptId: string): string | null {
  if (pendingGoogleAuthSession.returnUrlAttemptId !== returnUrlAttemptId) return null
  if (pendingGoogleAuthSession.callbackUrl) return pendingGoogleAuthSession.callbackUrl
  pendingGoogleAuthSession = { ...pendingGoogleAuthSession, isPending: false }
  emit()
  return null
}

function callbackState(callbackUrl: string): string | null {
  const url = new URL(callbackUrl)
  const states = url.searchParams.getAll('state')
  return `${url.origin}${url.pathname}` === AUTH_CALLBACK_URL && states.length === 1 ? states[0] ?? null : null
}

export function setPendingGoogleAuthCallbackUrl(callbackUrl: string, returnUrlAttemptId?: string): boolean {
  if (returnUrlAttemptId !== undefined && pendingGoogleAuthSession.returnUrlAttemptId !== returnUrlAttemptId) return false
  if (!pendingCredentials || callbackState(callbackUrl) !== pendingCredentials.state) return false
  pendingGoogleAuthSession = { ...pendingGoogleAuthSession, callbackUrl, isPending: false }
  emit()
  return true
}

/** Accepts the callback of each sign-in that this device started in the attempt window: a person can finish an earlier browser page, and Android can stop the app while the page is open. */
export async function recoverPendingGoogleAuthCallbackUrl(callbackUrl: string): Promise<boolean> {
  await pendingAttemptOperation
  if (setPendingGoogleAuthCallbackUrl(callbackUrl)) return true
  const state = callbackState(callbackUrl)
  const sessionBeforeRead = pendingGoogleAuthSession
  if (state === null || sessionBeforeRead.callbackUrl !== null) return false
  const attempt = (await readStoredAttempts()).find((entry) => entry.state === state)
  if (pendingGoogleAuthSession !== sessionBeforeRead) return pendingGoogleAuthSession.callbackUrl === callbackUrl
  if (!attempt) return false
  pendingCredentials = { verifier: attempt.verifier, state }
  const { returnUrlAttemptId } = sessionBeforeRead
  if (returnUrlAttemptId === null || !isAuthReturnUrlAttemptCurrent(returnUrlAttemptId)) {
    pendingGoogleAuthSession = { callbackUrl: null, isPending: true, returnUrlAttemptId: createAuthReturnUrlAttempt() }
  }
  return setPendingGoogleAuthCallbackUrl(callbackUrl)
}

/** Ends the attempt that the screen waits for. Its browser page can still finish the sign-in, so its saved record stays. */
export function releasePendingGoogleAuthSession(): void {
  pendingCredentials = null
  pendingCompletion = null
  pendingGoogleAuthSession = { callbackUrl: null, isPending: false, returnUrlAttemptId: null }
  emit()
}

export function clearPendingGoogleAuthSessionForLogin(): Promise<void> {
  if (pendingCompletion && pendingCompletion.returnUrlAttemptId === pendingGoogleAuthSession.returnUrlAttemptId) pendingCredentials = null
  else releasePendingGoogleAuthSession()
  return queuePendingAttempt(() => SecureStore.deleteItemAsync(GOOGLE_AUTH_ATTEMPTS_KEY))
}

/** Ends one attempt and removes its record. With no id it ends the current attempt and removes every record. */
export function clearPendingGoogleAuthSession(returnUrlAttemptId?: string): Promise<void> {
  if (returnUrlAttemptId === undefined) {
    releasePendingGoogleAuthSession()
    return queuePendingAttempt(() => SecureStore.deleteItemAsync(GOOGLE_AUTH_ATTEMPTS_KEY))
  }
  if (pendingGoogleAuthSession.returnUrlAttemptId !== returnUrlAttemptId) return Promise.resolve()
  const state = pendingCredentials?.state
  if (pendingCompletion?.returnUrlAttemptId === returnUrlAttemptId) pendingCredentials = null
  else releasePendingGoogleAuthSession()
  return state === undefined ? Promise.resolve() : queuePendingAttempt(async () => {
    await writeStoredAttempts((await readStoredAttempts()).filter((entry) => entry.state !== state))
  })
}

export function completePendingGoogleAuthSession(
  returnUrlAttemptId: string,
  complete: () => Promise<GoogleAuthCompletion>,
): Promise<GoogleAuthCompletion> {
  if (pendingCompletion?.returnUrlAttemptId === returnUrlAttemptId) return pendingCompletion.promise
  if (pendingGoogleAuthSession.returnUrlAttemptId !== returnUrlAttemptId) return Promise.resolve()
  const promise = Promise.resolve().then(complete)
  pendingCompletion = { returnUrlAttemptId, promise }
  return promise
}

export function extractGoogleAuthParams(rawUrl: string): GoogleAuthParams {
  const params = new URL(rawUrl).searchParams
  return {
    code: params.get('code') ?? undefined,
    state: params.get('state') ?? undefined,
    error: params.get('error') ?? undefined,
    error_description: params.get('error_description') ?? undefined,
  }
}

export function hasGoogleAuthCallbackPayload(params: Readonly<GoogleAuthParams>): boolean {
  return Boolean(params.code || params.error)
}

export function buildGoogleAuthFallbackUrl(
  params: Record<string, string | string[] | undefined>,
  callbackUrl: string = AUTH_CALLBACK_URL,
): string | null {
  const entries = Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  return entries.length ? `${callbackUrl}?${new URLSearchParams(entries).toString()}` : null
}

export function resolveGoogleAuthCallbackUrl({
  sessionCallbackUrl, rawUrl, params, callbackUrl = AUTH_CALLBACK_URL,
}: ResolveGoogleAuthCallbackUrlInput): string | null {
  for (const candidate of [sessionCallbackUrl, rawUrl, buildGoogleAuthFallbackUrl(params, callbackUrl)]) {
    if (!candidate) continue
    const url = new URL(candidate)
    if (`${url.origin}${url.pathname}` === callbackUrl && hasGoogleAuthCallbackPayload(extractGoogleAuthParams(candidate))) return candidate
  }
  return null
}
