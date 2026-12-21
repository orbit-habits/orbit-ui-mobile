import { describe, expect, it, vi } from 'vitest'
import { observeTapResponse, sampleOrbitSpans, TAP_RESPONSE_SPAN_NAME, type TapResponseHost } from '../utils/tap-response'
import { TODAY_LAUNCH_SPAN_NAME } from '../utils/today-launch'

type Entry = { name: string; startTime: number; duration: number; interactionId?: number }

function setup() {
  const ends: number[] = []
  const starts: Parameters<TapResponseHost['startSpan']>[0][] = []
  const delivery: { send: (entries: Entry[]) => void } = { send: vi.fn() }
  const observer = { observe: vi.fn(), disconnect: vi.fn() }
  const stop = observeTapResponse({
    createObserver: (callback) => {
      delivery.send = (entries) => callback({ getEntries: () => entries })
      return observer
    },
    startSpan: (options) => {
      starts.push(options)
      return { end: (endTime) => ends.push(endTime) }
    },
    timeOrigin: 1000,
    platform: 'mobile',
  })
  return { starts, ends, deliver: (...entries: Entry[]) => delivery.send(entries), observer, stop }
}

describe('tap response spans', () => {
  it('samples the launch span and the tap span, and nothing else', () => {
    expect(sampleOrbitSpans({ name: TAP_RESPONSE_SPAN_NAME })).toBe(1)
    expect(sampleOrbitSpans({ name: TODAY_LAUNCH_SPAN_NAME })).toBe(1)
    expect(sampleOrbitSpans({ name: 'GET /api/habits' })).toBe(0)
  })

  it('observes Event Timing from the 16 ms floor, with its buffer', () => {
    const { observer } = setup()
    expect(observer.observe).toHaveBeenCalledExactlyOnceWith({ type: 'event', buffered: true, durationThreshold: 16 })
  })

  it('sends the first tap of an app start, then only a tap above 200 ms', () => {
    const { starts, ends, deliver } = setup()
    deliver({ name: 'pointerup', startTime: 500, duration: 48, interactionId: 1 })
    deliver({ name: 'pointerup', startTime: 900, duration: 200, interactionId: 2 })
    deliver({ name: 'pointerup', startTime: 1500, duration: 312, interactionId: 3 })
    expect(starts).toHaveLength(2)
    expect(starts[0]).toMatchObject({
      name: 'ui.tap.response', op: 'ui.interaction', startTime: 1.5, parentSpan: null, forceTransaction: true,
      attributes: { 'ui.tap.event': 'pointerup', 'ui.tap.duration_ms': 48, 'ui.tap.first': true, 'ui.tap.slow': false, 'ui.platform': 'mobile' },
    })
    expect(starts[1]?.attributes).toMatchObject({ 'ui.tap.duration_ms': 312, 'ui.tap.first': false, 'ui.tap.slow': true })
    expect(ends).toEqual([1.548, 2.812])
  })

  it('counts a slow first tap once, as both first and slow', () => {
    const { starts, deliver } = setup()
    deliver({ name: 'click', startTime: 0, duration: 400 })
    deliver({ name: 'click', startTime: 1000, duration: 30 })
    expect(starts).toHaveLength(1)
    expect(starts[0]?.attributes).toMatchObject({ 'ui.tap.first': true, 'ui.tap.slow': true })
  })

  it('sends one span for the pointerup and the click of one tap', () => {
    const { starts, deliver } = setup()
    deliver({ name: 'pointerup', startTime: 0, duration: 300, interactionId: 7 }, { name: 'click', startTime: 4, duration: 296, interactionId: 7 })
    expect(starts).toHaveLength(1)
  })

  it('ignores events that are not a tap, and never reads the element', () => {
    const { starts, deliver } = setup()
    deliver({ name: 'mousemove', startTime: 0, duration: 900 }, { name: 'pointerdown', startTime: 0, duration: 900 })
    expect(starts).toHaveLength(0)
    deliver({ name: 'click', startTime: 0, duration: 300, target: { textContent: 'Read 20 pages' } } as Entry)
    expect(JSON.stringify(starts)).not.toContain('Read 20 pages')
  })

  it('stops with the returned function, and does nothing when the runtime has no Event Timing', () => {
    const { observer, stop } = setup()
    stop()
    expect(observer.disconnect).toHaveBeenCalledOnce()
    const unsupported = observeTapResponse({
      createObserver: () => { throw new TypeError('event is not supported') },
      startSpan: vi.fn(),
      timeOrigin: 0,
      platform: 'web',
    })
    expect(unsupported()).toBeUndefined()
  })
})
