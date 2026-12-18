import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sampleClientSpan, watchTapResponse } from '../utils/tap-response'
import { TODAY_LAUNCH_SPAN_NAME } from '../utils/today-launch'

interface Entry { name: string; duration: number }

function platform(supportedEntryTypes: string[] = ['event']) {
  const observed: object[] = []
  let receive: ((list: { getEntries: () => Entry[] }) => void) | undefined
  class Observer {
    static supportedEntryTypes = supportedEntryTypes
    constructor(callback: (list: { getEntries: () => Entry[] }) => void) {
      receive = callback
    }
    observe(options: object) {
      observed.push(options)
    }
  }
  const sent: { name: string; milliseconds: number; attributes: object }[] = []
  const startSpan = (options: { name: string; startTime: number; attributes: object }) => ({
    end: (endTime: number) => {
      sent.push({
        name: options.name,
        milliseconds: Math.round((endTime - options.startTime) * 1000),
        attributes: options.attributes,
      })
    },
  })
  return { Observer, observed, sent, startSpan, deliver: (...entries: Entry[]) => receive?.({ getEntries: () => entries }) }
}

const span = (milliseconds: number, event: string, slow: boolean) => ({
  name: 'ui.tap.response',
  milliseconds,
  attributes: { 'tap.event': event, 'tap.slow': slow },
})

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-18T12:00:00Z') })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('tap response', () => {
  it('sends the first tap as proof that taps are read, then only the slow ones', () => {
    const app = platform()
    watchTapResponse(app.Observer, app.startSpan, ['click'])

    app.deliver({ name: 'click', duration: 48 })
    app.deliver({ name: 'click', duration: 64 }, { name: 'click', duration: 200 })
    app.deliver({ name: 'click', duration: 208 })
    app.deliver({ name: 'click', duration: 520 })

    expect(app.sent).toEqual([span(48, 'click', false), span(208, 'click', true), span(520, 'click', true)])
  })

  it('ignores an event that is no tap, even a slow one before the first tap', () => {
    const app = platform()
    watchTapResponse(app.Observer, app.startSpan, ['touchend'])

    app.deliver({ name: 'mouseover', duration: 900 }, { name: 'touchend', duration: 24 })

    expect(app.sent).toEqual([span(24, 'touchend', false)])
  })

  it('observes event entries from the lowest duration the API reports', () => {
    const app = platform()
    watchTapResponse(app.Observer, app.startSpan, ['click'])

    expect(app.observed).toEqual([{ type: 'event', durationThreshold: 16 }])
  })

  it('stays silent on a platform with no event timing', () => {
    const app = platform(['mark', 'measure'])

    watchTapResponse(app.Observer, app.startSpan, ['click'])
    watchTapResponse(undefined, app.startSpan, ['click'])

    expect(app.observed).toEqual([])
  })

  it('samples the tap span and the launch span and no other trace', () => {
    expect(sampleClientSpan({ name: 'ui.tap.response' })).toBe(1)
    expect(sampleClientSpan({ name: TODAY_LAUNCH_SPAN_NAME })).toBe(1)
    expect(sampleClientSpan({ name: 'body > button[aria-label="Meditate"]' })).toBe(0)
  })
})
