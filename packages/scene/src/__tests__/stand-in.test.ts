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

  it('stands on the create button when its title is away, and tells the host, so that a person still has the way to the conversation', () => {
    const away = { size: () => ({ width: 390, height: 780 }), measure: (name: string) => (name === 'title' ? { left: 26, top: -80, width: 200, height: 40 } : name === 'bar' || name === 'plus' ? { left: 175, top: 720, width: 44, height: 44 } : null) }
    const seats: (Seat | null)[] = []
    const home = vi.fn()
    const place = vi.fn()
    const standIn = new StandIn({ adapter: away, act, show: (seat) => seats.push(seat), place, home })
    standIn.start()
    expect(home.mock.calls).toEqual([[true]])
    expect(Math.abs(seats[0]!.x - 197)).toBeLessThan(30)
    expect(place).toHaveBeenCalled()
    standIn.stop()
    standIn.start()
    expect(home.mock.calls).toEqual([[true], [true]])
  })

  it('goes to the create button when its seat scrolls away, and back with its seat, with no jump that stops on the way', () => {
    let top = 160
    const scrolling = { size: () => ({ width: 360, height: 640 }), measure: (name: string) => (name === 'title' ? { left: 22, top, width: 300, height: 8 } : name === 'bar' || name === 'plus' ? { left: 158, top: 580, width: 44, height: 44 } : null) }
    const seats: (Seat | null)[] = []
    const home = vi.fn()
    const standIn = new StandIn({ adapter: scrolling, act, show: (seat) => seats.push(seat), home })
    standIn.start()
    const seated = seats.at(-1)!
    expect(Math.abs(seated.y - 160)).toBeLessThan(60)
    top = -120
    standIn.moved()
    expect(home).toHaveBeenLastCalledWith(true)
    expect(Math.abs(seats.at(-1)!.x - 180)).toBeLessThan(30)
    expect(seats.at(-1)!.y).toBeGreaterThan(520)
    top = 160
    standIn.moved()
    expect(home).toHaveBeenLastCalledWith(false)
    expect(seats.at(-1)).toEqual(seated)
    standIn.stop()
  })

  it('goes to its last place when the page slides in and no part tells it', () => {
    let top = 340
    const sliding = { size: () => ({ width: 390, height: 780 }), measure: (name: string) => (name === 'title' ? { left: 26, top, width: 200, height: 40 } : null) }
    const seats: (Seat | null)[] = []
    const standIn = new StandIn({ adapter: sliding, act, show: (seat) => seats.push(seat) })
    standIn.start()
    top = 300
    vi.advanceTimersByTime(5000)
    expect(seats).toHaveLength(2)
    expect(seats[0]!.y - seats[1]!.y).toBeCloseTo(40, 0)
    standIn.stop()
    expect(seats).toHaveLength(3)
  })

  it('shows at once when the device cannot draw, and goes with its seat', () => {
    const { seats, standIn } = make()
    standIn.start()
    standIn.moved()
    expect(seats).toHaveLength(2)
    expect(seats[1]).toEqual(seats[0])
  })
})
