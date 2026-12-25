import AsyncStorage from '@react-native-async-storage/async-storage'
import type { JwtSessionPayload } from './jwt-session'
import { captureError } from './sentry'

// WHY: a phone clock ahead of the API read each fresh token as expired and refreshed it every 30 seconds: https://github.com/thomasluizon/orbit-tickets/issues/3115
const OFFSET_KEY = 'orbit:server-clock-offset'

let offsetMs = 0
let learned = false
let loading: Promise<void> | null = null

/** Learns how far the phone clock runs from the API clock, from the `iat` of a token that just came from the API. */
export function learnServerClock(payload: JwtSessionPayload | null, receivedAt = Date.now()): void {
  if (typeof payload?.iat !== 'number') return
  offsetMs = receivedAt - payload.iat * 1000
  learned = true
  void AsyncStorage.setItem(OFFSET_KEY, String(offsetMs)).catch(captureError)
}

/** Reads the offset that an earlier start learned, so a saved token reads right before the first refresh of this start. */
export function loadServerClock(): Promise<void> {
  loading ??= AsyncStorage.getItem(OFFSET_KEY)
    .then((saved) => {
      const value = saved === null ? Number.NaN : Number(saved)
      if (!learned && Number.isFinite(value)) offsetMs = value
    })
    .catch(captureError)
  return loading
}

/** The moment on the phone clock when the token expires. */
export function localExpiryOf(payload: JwtSessionPayload | null): number | null {
  return typeof payload?.exp === 'number' ? payload.exp * 1000 + offsetMs : null
}
