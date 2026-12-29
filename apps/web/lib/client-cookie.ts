const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

export const TIME_ZONE_COOKIE = 'orbit_time_zone'
/** `1` once this browser finished or skipped the first use, so that the server sends the sign-in page and not the first slide. */
export const ONBOARDING_DONE_COOKIE = 'orbit_onboarding_done'

export function readClientCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined
  return new RegExp(String.raw`(?:^|; )${name}=([^;]*)`).exec(document.cookie)?.[1]
}

export function writeClientCookie(name: string, value: string) {
  if (typeof document === 'undefined') return
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${ONE_YEAR_SECONDS}; SameSite=Strict; Secure`
}
