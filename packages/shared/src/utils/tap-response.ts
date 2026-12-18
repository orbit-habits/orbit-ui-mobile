import { sampleTodayLaunch } from './today-launch'

const TAP_RESPONSE_SPAN_NAME = 'ui.tap.response'
const SLOW_TAP_MS = 200
const LOWEST_EVENT_DURATION_MS = 16

interface EventEntry {
  name: string
  duration: number
}

interface EventEntryObserver {
  new (callback: (list: { getEntries: () => EventEntry[] }) => void): {
    observe: (options: { type: 'event'; durationThreshold: number }) => void
  }
  supportedEntryTypes?: readonly string[]
}

interface TapSpanOptions {
  name: string
  op: string
  startTime: number
  parentSpan: null
  forceTransaction: boolean
  attributes: { 'tap.event': string; 'tap.slow': boolean }
}

export function sampleClientSpan(context: { name: string }): number {
  return context.name === TAP_RESPONSE_SPAN_NAME ? 1 : sampleTodayLaunch(context)
}

/**
 * Sends the time from a tap to the next paint, read from the Event Timing API.
 * The first tap of an app start goes out at any duration, so that no slow tap differs from no reading.
 */
export function watchTapResponse(
  platformObserver: unknown,
  startSpan: (options: TapSpanOptions) => { end: (endTime: number) => void },
  tapEvents: readonly string[],
): void {
  const Observer = platformObserver as EventEntryObserver | undefined
  if (!Observer?.supportedEntryTypes?.includes('event')) return
  let read = false
  const observer = new Observer((list) => {
    for (const { name, duration } of list.getEntries()) {
      const slow = duration > SLOW_TAP_MS
      if (!tapEvents.includes(name) || (read && !slow)) continue
      read = true
      const endTime = Date.now() / 1000
      startSpan({
        name: TAP_RESPONSE_SPAN_NAME,
        op: 'ui.interaction',
        startTime: endTime - duration / 1000,
        parentSpan: null,
        forceTransaction: true,
        attributes: { 'tap.event': name, 'tap.slow': slow },
      }).end(endTime)
    }
  })
  observer.observe({ type: 'event', durationThreshold: LOWEST_EVENT_DURATION_MS })
}
