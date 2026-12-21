import { TODAY_LAUNCH_SPAN_NAME } from './today-launch'

export const TAP_RESPONSE_SPAN_NAME = 'ui.tap.response'
export const TAP_RESPONSE_SLOW_MS = 200

// WHY: 16 ms is the smallest `durationThreshold` of Event Timing, https://www.w3.org/TR/event-timing/
const EVENT_TIMING_FLOOR_MS = 16
const TAP_EVENT_NAMES: ReadonlySet<string> = new Set(['pointerup', 'click', 'keydown'])

interface TapEntry {
  name: string
  startTime: number
  duration: number
  interactionId?: number
}

interface TapObserver {
  observe: (options: { type: 'event'; buffered: boolean; durationThreshold: number }) => void
  disconnect: () => void
}

interface TapSpan {
  end: (endTime: number) => void
}

interface TapSpanOptions {
  name: string
  op: string
  startTime: number
  parentSpan: null
  forceTransaction: boolean
  attributes: Record<string, string | number | boolean>
}

export interface TapResponseHost {
  createObserver: (callback: (list: { getEntries: () => TapEntry[] }) => void) => TapObserver
  startSpan: (options: TapSpanOptions) => TapSpan
  timeOrigin: number
  platform: 'web' | 'mobile'
}

/** Samples the two spans that Orbit sends and no other trace. */
export function sampleOrbitSpans({ name }: { name: string }): number {
  return name === TODAY_LAUNCH_SPAN_NAME || name === TAP_RESPONSE_SPAN_NAME ? 1 : 0
}

/**
 * Sends the Event Timing `duration` of a tap (input to next paint, see
 * https://www.w3.org/TR/event-timing/): the first tap of an app start, and every tap above 200 ms.
 * It reads only the event name and numbers, never the element, so no habit text leaves the device.
 * Returns a function that stops it.
 */
export function observeTapResponse(host: TapResponseHost): () => void {
  let first = true
  let lastInteractionId = 0
  try {
    const observer = host.createObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!TAP_EVENT_NAMES.has(entry.name)) continue
        const interactionId = entry.interactionId ?? 0
        if (interactionId > 0 && interactionId === lastInteractionId) continue
        const slow = entry.duration > TAP_RESPONSE_SLOW_MS
        if (!first && !slow) continue
        if (interactionId > 0) lastInteractionId = interactionId
        const startTime = (host.timeOrigin + entry.startTime) / 1000
        const span = host.startSpan({
          name: TAP_RESPONSE_SPAN_NAME,
          op: 'ui.interaction',
          startTime,
          parentSpan: null,
          forceTransaction: true,
          attributes: {
            'ui.tap.event': entry.name,
            'ui.tap.duration_ms': Math.round(entry.duration),
            'ui.tap.first': first,
            'ui.tap.slow': slow,
            'ui.platform': host.platform,
          },
        })
        span.end(startTime + entry.duration / 1000)
        first = false
      }
    })
    observer.observe({ type: 'event', buffered: true, durationThreshold: EVENT_TIMING_FLOOR_MS })
    return () => observer.disconnect()
  } catch {
    return () => undefined
  }
}
