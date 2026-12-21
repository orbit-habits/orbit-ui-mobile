import { describe, expect, it } from 'vitest'
import { observeTapResponse, sampleOrbitSpan, withoutBreadcrumbs } from '../utils/tap-response'
import { TODAY_LAUNCH_SPAN_NAME } from '../utils/today-launch'

type Entry = { name: string; startTime: number; duration: number }

function appStart(tapEvent: 'click' | 'touchend') {
  const sent: { startTime: number; endTime: number; attributes: Record<string, number | boolean> }[] = []
  let deliver: (...entries: Entry[]) => void = () => undefined
  observeTapResponse({
    tapEvent,
    buffered: false,
    createObserver: (onEntries) => {
      deliver = (...entries) => onEntries(entries)
      return { observe: () => undefined }
    },
    startSpan: ({ startTime, attributes }) => ({ end: (endTime) => sent.push({ startTime, endTime, attributes }) }),
  })
  return { sent, deliver }
}

describe('tap response', () => {
  it('sends the first tap of an app start and then only the taps above 200 ms', () => {
    const { sent, deliver } = appStart('click')
    deliver({ name: 'click', startTime: 10, duration: 24 })
    deliver({ name: 'click', startTime: 20, duration: 24 }, { name: 'click', startTime: 30, duration: 200 })
    deliver({ name: 'click', startTime: 40, duration: 208 })
    expect(sent.map(({ attributes }) => attributes)).toEqual([
      { 'tap.duration_ms': 24, 'tap.first': true, 'tap.slow': false },
      { 'tap.duration_ms': 208, 'tap.first': false, 'tap.slow': true },
    ])
  })

  it('sends one span for the two clicks of one tap on a label', () => {
    const { sent, deliver } = appStart('click')
    deliver({ name: 'click', startTime: 10, duration: 664 }, { name: 'click', startTime: 10, duration: 664 })
    expect(sent).toHaveLength(1)
  })

  it.each([
    ['click', 'touchend'],
    ['touchend', 'touchcancel'],
  ] as const)('counts %s and not %s, which a scroll also ends with', (tapEvent, other) => {
    const { sent, deliver } = appStart(tapEvent)
    deliver({ name: other, startTime: 10, duration: 900 })
    expect(sent).toHaveLength(0)
    deliver({ name: tapEvent, startTime: 20, duration: 900 })
    expect(sent).toHaveLength(1)
  })

  it('gives a span the date of its tap', () => {
    const { sent, deliver } = appStart('touchend')
    deliver({ name: 'touchend', startTime: performance.now() - 300, duration: 300 })
    expect(Math.abs((sent[0]?.endTime ?? 0) * 1000 - Date.now())).toBeLessThan(100)
    expect(((sent[0]?.endTime ?? 0) - (sent[0]?.startTime ?? 0)) * 1000).toBeCloseTo(300, 0)
  })

  it('samples the two spans of Orbit and no other trace', () => {
    expect(sampleOrbitSpan({ name: 'ui.tap.response' })).toBe(1)
    expect(sampleOrbitSpan({ name: TODAY_LAUNCH_SPAN_NAME })).toBe(1)
    expect(sampleOrbitSpan({ name: 'GET /api/habits' })).toBe(0)
  })

  it('takes the labels of the pressed controls out of a span', () => {
    const event = { transaction: 'ui.tap.response', breadcrumbs: [{ message: 'button[aria-label="Log Habit: Read ten pages"]' }] }
    expect(withoutBreadcrumbs(event)).toEqual({ transaction: 'ui.tap.response' })
  })
})
