'use client'

import type { ZodType } from 'zod'
import { createApiClientError, extractBackendError, OfflineChangeError, validateApiResponse } from '@orbit/shared/utils'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { reportAccountChanged } from '@/lib/client-action'
import { sessionAwareFetch } from '@/lib/api-fetch'

type MutatingMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface ApiMutateInit {
  method: MutatingMethod
  body?: unknown
  idempotencyKey?: string
  signal?: AbortSignal
}

export const HELD_ACCOUNT_HEADER = 'X-Orbit-Held-Account-Id'

export function heldAccountOf(intendedAccountId: string | null): string | null {
  if (!intendedAccountId?.startsWith('{')) return intendedAccountId
  try {
    const intent = JSON.parse(intendedAccountId) as { accountId?: unknown }
    return typeof intent.accountId === 'string' ? intent.accountId : null
  } catch {
    return null
  }
}

/**
 * A change of the person's data that the browser sends to the API route with a time limit and with the account the person held.
 * WHY: Next runs one server action at a time and a server action takes no signal, so one change with no answer held every next one, https://github.com/orbit-habits/orbit-tickets/issues/3167
 * It fails with the shape of `runServerAction`, so a hook reads a refusal the same way as before.
 */
export async function apiMutate<T = void>(
  path: string,
  init: ApiMutateInit,
  intendedAccountId: string | null,
  schema?: ZodType<T>,
): Promise<T> {
  // WHY: a change that shows its result before the answer must never wait with no word; with no connection it is refused at once, https://github.com/orbit-habits/orbit-tickets/issues/3160
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new OfflineChangeError()
  const headers = new Headers()
  const heldAccountId = heldAccountOf(intendedAccountId)
  if (heldAccountId) headers.set(HELD_ACCOUNT_HEADER, heldAccountId)
  if (init.idempotencyKey) headers.set('Idempotency-Key', init.idempotencyKey)
  if (init.body !== undefined) headers.set('Content-Type', 'application/json')
  const response = await sessionAwareFetch(path, {
    method: init.method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
    ...(init.signal ? { signal: init.signal } : {}),
  })
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    const error = createApiClientError(
      response.status,
      body,
      extractBackendError({ data: body }) ?? `Failed with status ${response.status}`,
      response.headers.get('retry-after'),
    )
    if (reportsAccountChanged(error)) reportAccountChanged()
    throw error
  }
  return validateApiResponse(body, schema, path)
}
