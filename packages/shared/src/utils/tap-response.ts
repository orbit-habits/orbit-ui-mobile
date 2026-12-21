import { sampleTodayLaunch } from './today-launch'

export const TAP_RESPONSE_SPAN_NAME = 'ui.tap.response'

// WHY: 200 ms or less is a good response to a tap, https://web.dev/articles/inp
const SLOW_TAP_MS = 200
// WHY: 16 ms is the smallest threshold of Event Timing. The default of 104 ms hides a fast first tap. https://www.w3.org/TR/event-timing/
const EVENT_TIMING_FLOOR_MS = 16

interface EventTimingEntry {
  name: string
  startTime: number
  duration: number
}

export interface EventTimingObserver {
  observe: (options: { type: 'event'; buffered: boolean; durationThreshold: number }) => void
}

interface TapSpanOptions {
  name: string
  op: string
  startTime: number
  parentSpan: null
  forceTransaction: true
  attributes: Record<string, number | boolean>
}

interface TapResponseHost {
  tapEvent: 'click' | 'touchend'
  buffered: boolean
  createObserver: (onEntries: (entries: EventTimingEntry[]) => void) => EventTimingObserver
  startSpan: (options: TapSpanOptions) => { end: (endTime: number) => void }
}

export function sampleOrbitSpan(context: { name: string }): number {
  return context.name === TAP_RESPONSE_SPAN_NAME ? 1 : sampleTodayLaunch(context)
}

/** Sentry adds the breadcrumbs of the page to each span, and the breadcrumb of a click holds the label of the control, which can be the title of a habit. */
export function withoutBreadcrumbs<Event extends { breadcrumbs?: unknown }>(event: Event): Event {
  delete event.breadcrumbs
  return event
}

/**
 * Sends the time from a tap to the next paint: the first tap of an app start, which proves that the measurement works,
 * and each tap above 200 ms. `tapEvent` is the one event that the platform reports for a tap, and `buffered` also reads
 * the taps from before the observer. It reads the times of an entry, never its element, so no text of a person leaves the device.
 */
export function observeTapResponse({ tapEvent, buffered, createObserver, startSpan }: TapResponseHost): void {
  let first = true
  let lastSent: number | undefined
  createObserver((entries) => {
    // WHY: `performance.timeOrigin` is 0 on React Native iOS, and `performance.now()` stops while a device sleeps, https://github.com/w3c/hr-time/issues/115
    const origin = Date.now() - performance.now()
    for (const { name, startTime, duration } of entries) {
      if (name !== tapEvent) continue
      const slow = duration > SLOW_TAP_MS
      // WHY: One tap on a label gives a second click with the same time on its field, https://html.spec.whatwg.org/multipage/forms.html#the-label-element
      if ((!first && !slow) || startTime === lastSent) continue
      const start = origin + startTime
      startSpan({
        name: TAP_RESPONSE_SPAN_NAME,
        op: 'ui.interaction',
        startTime: start / 1000,
        parentSpan: null,
        forceTransaction: true,
        attributes: { 'tap.duration_ms': Math.round(duration), 'tap.first': first, 'tap.slow': slow },
      }).end((start + duration) / 1000)
      first = false
      lastSent = startTime
    }
  }).observe({ type: 'event', buffered, durationThreshold: EVENT_TIMING_FLOOR_MS })
}
