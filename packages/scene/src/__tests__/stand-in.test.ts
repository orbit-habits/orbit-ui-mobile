import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { actOf, Stage, StandIn, UNIT, type Seat } from '../index.js'
import { CASES, phone } from './screens'

const NO_ORBIT = new Set(['things', 'thing', 'line', 'tiles', 'prize'])

describe('the flat Orbit of a device with no 3D', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each(CASES)('%s has a place for it, with no drawing and no renderer', (name, spec) => {
    const seat = new Stage({ adapter: phone(), act: actOf(spec), dry: true }).settle()
    if (NO_ORBIT.has(name)) return
    expect(seat).not.toBeNull()
    expect(seat!.x).toBeGreaterThan(0)
    expect(seat!.x).toBeLessThan(phone().size().width)
    expect(seat!.y).toBeGreaterThan(0)
    expect(seat!.y).toBeLessThan(phone().size().height)
    expect(seat!.radius).toBeGreaterThan(UNIT * 0.2)
  })

  const act = actOf({ act: 'perch', options: { target: 'title', looks: [] } })
  const make = () => {
    const seats: (Seat | null)[] = []
    return { seats, standIn: new StandIn({ adapter: phone(), act, show: (seat) => seats.push(seat) }) }
  }

  it('never shows when the scene draws soon', () => {
    const { seats, standIn } = make()
    vi.advanceTimersByTime(300)
    standIn.stop()
    vi.advanceTimersByTime(5000)
    expect(seats).toEqual([])
  })

  it('shows after a short time when the scene is late, and goes away with the first picture', () => {
    const { seats, standIn } = make()
    vi.advanceTimersByTime(1000)
    expect(seats).toHaveLength(1)
    expect(seats[0]).not.toBeNull()
    standIn.stop()
    expect(seats).toEqual([seats[0], null])
  })

  it('shows at once when the device cannot draw, and goes with its seat', () => {
    const { seats, standIn } = make()
    standIn.start()
    standIn.moved()
    expect(seats).toHaveLength(2)
    expect(seats[1]).toEqual(seats[0])
  })
})
