import { createApiClientError } from '@orbit/shared'
import { AuthRefreshNetworkError } from '@orbit/shared/utils'
import type { RefreshSessionOutcome } from '@/stores/auth-store'
import { isTokenExpired } from './jwt-session'
import { getToken } from './secure-store'

const ROTATION_WAIT_MS = 10_000

let rotationInFlight: Promise<RefreshSessionOutcome> | null = null

async function waitForRotation(
  rotation: Promise<RefreshSessionOutcome>,
): Promise<RefreshSessionOutcome> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      rotation,
      new Promise<RefreshSessionOutcome>((resolve) => {
        timeout = setTimeout(() => resolve({ status: 'network-error' }), ROTATION_WAIT_MS)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

/** Joins the rotation in flight or starts one, because a refresh token works only one time. */
export function shareRotation(
  rotate: () => Promise<RefreshSessionOutcome>,
): Promise<RefreshSessionOutcome> {
  rotationInFlight ??= rotate().finally(() => {
    rotationInFlight = null
  })
  return waitForRotation(rotationInFlight)
}

/**
 * The token that a request may carry. An expired token waits for the rotation in flight, so the
 * API never refuses it with a 401. With no rotation in flight the stored token goes out, because
 * a wrong device clock makes a good token look expired.
 */
export async function getRequestToken(): Promise<string | null> {
  const rotationBeforeRead = rotationInFlight
  const token = await getToken()
  const rotation = rotationInFlight ?? rotationBeforeRead
  if (!rotation || !token || !isTokenExpired(token)) return token

  const outcome = await waitForRotation(rotation)
  switch (outcome.status) {
    case 'refreshed':
      return outcome.token
    case 'network-error':
      throw new AuthRefreshNetworkError()
    case 'unauthorized':
    case 'superseded':
      throw createApiClientError(401, { error: 'Unauthorized' }, 'Unauthorized')
  }
}
