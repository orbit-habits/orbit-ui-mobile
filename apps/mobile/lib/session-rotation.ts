import { createApiClientError } from '@orbit/shared'
import { AuthRefreshNetworkError } from '@orbit/shared/utils'
import type { RefreshSessionOutcome } from '@/stores/auth-store'
import { isTokenExpired } from './jwt-session'
import { getToken } from './secure-store'

const ROTATION_WAIT_MS = 10_000

interface Rotation {
  outcome: Promise<RefreshSessionOutcome>
  outcomeOrTimeout: Promise<RefreshSessionOutcome>
  holdsRequests: boolean
}

let rotationInFlight: Rotation | null = null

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
  if (rotationInFlight) return waitForRotation(rotationInFlight.outcome)
  const outcome = rotate().finally(() => {
    rotationInFlight = null
  })
  const rotation: Rotation = { outcome, outcomeOrTimeout: waitForRotation(outcome), holdsRequests: true }
  const endHold = () => {
    rotation.holdsRequests = false
  }
  void rotation.outcomeOrTimeout.then(endHold, endHold)
  rotationInFlight = rotation
  return rotation.outcomeOrTimeout
}

export function isRotationInFlight(): boolean {
  return rotationInFlight !== null
}

export function holdsRequests(): boolean {
  return rotationInFlight?.holdsRequests === true
}

/** The refresh is refused, so a new request has nothing to wait for. Its stored token goes out and gets the 401. */
export function endRequestHold(): void {
  if (rotationInFlight) rotationInFlight.holdsRequests = false
}

function getHoldingRotation(): Rotation | null {
  return rotationInFlight?.holdsRequests ? rotationInFlight : null
}

function createRefusedSessionError(): Error {
  return createApiClientError(401, { error: 'Unauthorized' }, 'Unauthorized')
}

/**
 * Waits while the rotation in flight holds the requests. It throws when the refresh is refused, and when the
 * wait runs out before the rotation ends. After a change of the session the caller checks its owner.
 */
export async function waitForRequestHold(): Promise<void> {
  const rotation = getHoldingRotation()
  if (!rotation) return
  const token = await getToken()
  if (token && !isTokenExpired(token)) return

  const { status } = await rotation.outcomeOrTimeout
  if (status === 'unauthorized') throw createRefusedSessionError()
  if (status === 'network-error' && rotationInFlight === rotation) throw new AuthRefreshNetworkError()
}

/**
 * The token that a request may carry. An expired token waits for the rotation in flight, so the
 * API never refuses it with a 401. The stored token goes out when no rotation holds the requests or
 * the rotation failed on the network, because a wrong device clock makes a good token look expired.
 * After a wait it goes out only while it is still the stored one, so a request of a session that
 * ended never goes out.
 */
export async function getRequestToken(): Promise<string | null> {
  const rotationBeforeRead = getHoldingRotation()
  const token = await getToken()
  const rotation = getHoldingRotation() ?? rotationBeforeRead
  if (!rotation || !token || !isTokenExpired(token)) return token

  const outcome = await rotation.outcomeOrTimeout
  switch (outcome.status) {
    case 'refreshed':
      return outcome.token
    case 'network-error':
      if (await getToken() === token) return token
      throw new AuthRefreshNetworkError()
    case 'unauthorized':
    case 'superseded':
      throw createRefusedSessionError()
  }
}
