export const CLIENT_TIME_ZONE_HEADER = 'X-Orbit-Time-Zone'

export const APP_VERSION_HEADER = 'X-App-Version'

export function getClientTimeZone(): string | null {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone.trim()
    return timeZone || null
  } catch {
    return null
  }
}

const ZONE_KEPT_MS = 60_000

let keptZone: { source: unknown; readAt: number; timeZone: string | null } | null = null

/** The header of the time zone of the device. A formatter is slow to make, so each request of one minute shares one read; a person who travels sends the new zone one minute later. */
export function buildClientTimeZoneHeaders(): Record<string, string> {
  const now = Date.now()
  if (keptZone?.source !== Intl.DateTimeFormat || Math.abs(now - keptZone.readAt) >= ZONE_KEPT_MS) {
    keptZone = { source: Intl.DateTimeFormat, readAt: now, timeZone: getClientTimeZone() }
  }
  const { timeZone } = keptZone
  return timeZone
    ? { [CLIENT_TIME_ZONE_HEADER]: timeZone }
    : {}
}
