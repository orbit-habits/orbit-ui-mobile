const DELAYS_IN_SECONDS = [5, 15, 60, 300] as const

/** The wait before the app sends the answers of the first run again, for the number of tries that failed. */
export function onboardingSendRetryDelay(failures: number): number {
  const index = Math.min(Math.max(failures, 1), DELAYS_IN_SECONDS.length) - 1
  return (DELAYS_IN_SECONDS[index] ?? 300) * 1000
}
