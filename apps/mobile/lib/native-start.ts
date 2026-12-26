/** The time at which the native app started, in milliseconds since 1970, or null when React Native does not tell it. */
export function readNativeStart(): number | null {
  const startupPerformance = performance as typeof performance & {
    rnStartupTiming?: { startTime: number | null }
  }
  const nativeStart = startupPerformance.rnStartupTiming?.startTime
  return nativeStart == null ? null : performance.timeOrigin + nativeStart
}
