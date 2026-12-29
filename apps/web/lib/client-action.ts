'use client'

import { createApiClientError, extractBackendStatus } from '@orbit/shared/utils/error-utils'
import { OfflineChangeError } from '@orbit/shared/utils'
import { unstable_isUnrecognizedActionError } from 'next/navigation'
import { useAppToastStore } from '@/stores/app-toast-store'
import { reportsAccountChanged, type ServerActionResult } from '@/app/actions/action-result'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import { translateApiFetchMessage } from '@/lib/api-fetch'
import { getAccountEventOrigin } from '@orbit/shared/query'
import { useVersionGateStore } from '@/stores/version-gate-store'
import { reloadStaleBuildOnce } from '@/lib/stale-build-recovery'

let activeAccountIntent: string | null | undefined

export function withAccountIntent<T>(intendedAccountId: string | null, task: () => T): T {
  const previousIntent = activeAccountIntent
  activeAccountIntent = intendedAccountId
  try {
    return task()
  } finally {
    activeAccountIntent = previousIntent
  }
}

export function captureAccountIntent() {
  const intendedAccountId = getHeldAccountId()
  const generation = getAccountGeneration()
  return {
    intendedAccountId,
    stillCurrent: () => intendedAccountId === getHeldAccountId() && generation === getAccountGeneration(),
    run: <T>(task: () => T) => withAccountIntent(intendedAccountId, task),
  }
}

export function reportAccountChanged(): void {
  const message = translateApiFetchMessage('errors.api.accountChanged')
  if (!message) return
  const reloadLabel = translateApiFetchMessage('errors.api.reload')
  useVersionGateStore.getState().requireReload('accountChanged')
  useAppToastStore.getState().showError(message, reloadLabel ?? undefined, () => globalThis.location.reload())
}

export function accountIntentWithOrigin(accountId: string | null): string | null {
  if (accountId?.startsWith('{')) return accountId
  const eventOrigin = getAccountEventOrigin()
  return eventOrigin ? JSON.stringify({ accountId, eventOrigin }) : accountId
}

/** A save that the server refused because the session ended. The sign-in notice of the app layout then owns the screen. */
export function isSignedOutFailure(error: unknown): boolean {
  return extractBackendStatus(error) === 401 && useAuthStore.getState().sessionRefreshFailed
}

export async function applyServerActionFailure<T>(result: ServerActionResult<T>): Promise<void> {
  if (!result.ok && result.status === 426) useVersionGateStore.getState().markUpgradeRequired(null)
  if (!result.ok && reportsAccountChanged(result)) {
    reportAccountChanged()
    throw createApiClientError(result.status, { error: result.error, errorCode: result.code }, result.error)
  }
  if (!result.ok && result.sessionRefreshFailed) {
    await useAuthStore.getState().confirmSessionRefreshFailure()
    return
  }

  await useAuthStore.getState().recoverSessionRefreshFailure()
}

export async function runServerActionResult<T>(
  action: Promise<ServerActionResult<T>>,
  failureMode: 'reload' | 'reject' = 'reload',
): Promise<ServerActionResult<T>> {
  let result: ServerActionResult<T>
  try {
    result = await action
  } catch (error: unknown) {
    if (unstable_isUnrecognizedActionError(error)) {
      useVersionGateStore.getState().requireReload('appUpdated')
      reloadStaleBuildOnce()
      if (failureMode === 'reload') return new Promise<ServerActionResult<T>>(() => {})
      throw createApiClientError(409, { errorCode: 'STALE_WEB_BUILD' }, translateApiFetchMessage('errors.api.appUpdated') ?? 'STALE_WEB_BUILD')
    }
    throw error
  }
  await applyServerActionFailure(result)
  return result
}

export async function runServerAction<T>(
  action: Promise<ServerActionResult<T>>,
  failureMode: 'reload' | 'reject' = 'reload',
): Promise<T> {
  const result = await runServerActionResult(action, failureMode)
  if (result.ok) return result.data

  throw createApiClientError(
    result.status,
    {
      error: result.error, ...(result.code ? { errorCode: result.code } : {}), errors: result.fieldErrors, errorDetails: result.errorDetails,
      ...(result.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: result.retryAfterSeconds }),
    },
    result.error,
  )
}

export function bindServerAction<Arguments extends unknown[], T>(
  action: (...arguments_: Arguments) => Promise<ServerActionResult<T>>,
  failureMode: 'reload' | 'reject' = 'reload',
): (...arguments_: Arguments) => Promise<T> {
  return (...arguments_) => {
    // WHY: a server action with no connection waits with no word, so it is refused at once, as `apiMutate` does: https://github.com/orbit-habits/orbit-tickets/issues/3145
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.reject(new OfflineChangeError())
    return runServerAction(action(...arguments_), failureMode)
  }
}

