import { describe, expect, it } from 'vitest'
import { Box, Pace, Player, type Renderer } from '../index.js'

const run = (pace: Pace, pictures: number, work: number, wait: number, behind?: () => number) => {
  for (let k = 0; k < pictures; k += 1) pace.add(work, wait, behind)
}

describe('the pace of a device', () => {
  it('stays full on a fast device and through one busy moment', () => {
    const pace = new Pace()
    run(pace, 30, 40, 60)
    run(pace, 600, 3, 17)
    expect(pace.level).toBe(0)
  })

  it.each([
    ['the work of a picture is long', 12, 17, undefined],
    ['the graphics part is behind', 3, 17, () => 20],
    ['the device gives a turn too late', 3, 40, undefined],
  ])('gives half of the pictures when %s', (_why, work, wait, behind) => {
    const pace = new Pace()
    run(pace, 90, work, wait, behind)
    expect(pace.level).toBe(1)
    expect(pace.gap).toBeGreaterThan(16.7)
    expect(pace.gap).toBeLessThan(33.4)
  })

  it('keeps moving at 30 pictures a second in a saving mode', () => {
    const pace = new Pace()
    run(pace, 2000, 3, 33.4)
    expect(pace.level).toBe(1)
  })

  it('gives one still picture when half is still too much, and moves again with the next scene', () => {
    const pace = new Pace()
    run(pace, 180, 40, 40)
    expect(pace.level).toBe(2)
    pace.again()
    expect(pace.level).toBe(1)
  })

  it('goes back to the full pace when the device is free again', () => {
    const pace = new Pace()
    run(pace, 90, 12, 17)
    run(pace, 30 * 20, 2, 17)
    expect(pace.level).toBe(0)
  })
})

describe('the frame loop', () => {
  type Seen = { left: number; top: number; right: number; bottom: number } | null
  function play(step: number, work: number, { pace = new Pace(), quick = false, seen = { left: 10, top: 10, right: 90, bottom: 90 } as Seen } = {}) {
    let time = 0
    let next: (() => void) | null = null
    const drawn: number[] = []
    const stage = { t: 0, still: 2.4, quick, loading: 0, wide: 100, high: 100, seen: () => seen, frame: (t: number) => { stage.t = t; drawn.push(t); time += work }, render: () => {}, invalidate: () => {} }
    const player = new Player({ stage, renderer: { lost: false } as Renderer, pace, now: () => time, pixels: () => ({ width: 100, height: 100 }), frame: (fn: () => void) => { next = fn; return 1 }, cancel: () => { next = null } }).start()
    const until = (end: number) => { while (next && time < end) { time = Math.ceil((time + 0.001) / step) * step; const fn: () => void = next; next = null; fn() } }
    const wait = (end: number) => { until(end); time = Math.max(time, end) }
    return { player, drawn, until, wait, stage, waiting: () => next !== null, move: (to: Seen) => { seen = to } }
  }
  const SCREENS = [60, 90, 120, 144]

  it.each(SCREENS)('a scene at rest on a screen of %d a second shows about 30 pictures', (hertz) => {
    const { drawn, until } = play(1000 / hertz, 1)
    until(10_000)
    expect(drawn.length / 10).toBeGreaterThanOrEqual(28)
    expect(drawn.length / 10).toBeLessThanOrEqual(34)
  })

  it.each(SCREENS)('a quick move on a screen of %d a second shows 45 to 60 pictures', (hertz) => {
    const { drawn, until } = play(1000 / hertz, 1, { quick: true })
    until(10_000)
    expect(drawn.length / 10).toBeGreaterThanOrEqual(45)
    expect(drawn.length / 10).toBeLessThanOrEqual(60.1)
  })

  it('stops with one still picture on a device that is much too slow, and asks for no more turns', () => {
    const { drawn, until, waiting, player } = play(1000 / 60, 60, { quick: true })
    until(60_000)
    expect(player.still).toBe(true)
    expect(drawn.at(-1)).toBe(2.4)
    expect(waiting()).toBe(false)
  })

  it('stands still at once when it is calm, draws one still picture for a new layout, and moves on from there when it is not', () => {
    const { drawn, until, wait, waiting, player } = play(1000 / 60, 1)
    until(1000)
    player.setCalm(true)
    wait(2000)
    expect(drawn.at(-1)).toBe(2.4)
    expect(waiting()).toBe(false)
    const before = drawn.length
    player.invalidate(0.4)
    wait(3000)
    expect(drawn.length).toBe(before + 1)
    expect(drawn.at(-1)).toBe(2.4)
    player.setCalm(false)
    until(3100)
    expect(waiting()).toBe(true)
    expect(drawn.at(-1)).toBeGreaterThan(0.9)
    expect(drawn.at(-1)).toBeLessThan(1.2)
  })

  it('asks for no more turns when its picture is out of the window, and a new layout wakes it where it stopped', () => {
    const { drawn, until, wait, waiting, player, move } = play(1000 / 60, 1)
    until(1000)
    move({ left: 10, top: -300, right: 90, bottom: -200 })
    until(1600)
    expect(waiting()).toBe(false)
    const stopped = drawn.at(-1)!
    const before = drawn.length
    wait(5000)
    expect(drawn.length).toBe(before)
    move({ left: 10, top: 10, right: 90, bottom: 90 })
    player.invalidate(0.4)
    expect(waiting()).toBe(true)
    until(5100)
    expect(drawn[before]! - stopped).toBeLessThan(0.05)
    expect(waiting()).toBe(true)
  })

  it('keeps playing out of the window while a part moves fast, so Orbit can come in from outside', () => {
    const { drawn, until, waiting } = play(1000 / 60, 1, { quick: true, seen: { left: -300, top: 10, right: -200, bottom: 90 } })
    until(1000)
    expect(waiting()).toBe(true)
    expect(drawn.length).toBeGreaterThan(50)
  })

  it('sleeps under the line of the header of a page too, because the page hides the picture there', () => {
    let time = 0
    let next: (() => void) | null = null
    const stage = { t: 0, still: 2.4, quick: false, loading: 0, wide: 100, high: 100, seen: () => ({ left: 10, top: 10, right: 90, bottom: 40 }), frame: (t: number) => { stage.t = t; time += 1 }, render: () => {}, invalidate: () => {} }
    const view = { left: 0, top: 0, right: 100, bottom: 100 }
    new Player({ stage, renderer: { lost: false } as Renderer, pace: new Pace(), now: () => time, view: () => view, pixels: () => ({ width: 100, height: 100 }), frame: (fn: () => void) => { next = fn; return 1 }, cancel: () => { next = null } }).start()
    const until = (end: number) => { while (next && time < end) { time = Math.ceil((time + 0.001) / (1000 / 60)) * (1000 / 60); const fn: () => void = next; next = null; fn() } }
    until(500)
    expect(next).not.toBeNull()
    view.top = 50
    until(1600)
    expect(next).toBeNull()
  })
})

describe('the drawing area', () => {
  const window = { width: 390, height: 780 }
  const need = (left: number, top: number, size: number) => ({ left, top, right: left + size, bottom: top + size })

  it('holds the picture, stays in the window and does not move for a small step', () => {
    const box = new Box()
    expect(box.hold(need(200, 90, 100), window)).toBe(true)
    expect(box.left + box.width).toBeLessThanOrEqual(window.width)
    expect(box.width * box.height).toBeLessThan(window.width * window.height * 0.2)
    expect(box.hold(need(210, 70, 100), window)).toBe(false)
  })

  it('goes with the picture and keeps the size of its buffer', () => {
    const box = new Box()
    box.hold(need(200, 90, 100), window)
    const size = [box.width, box.height]
    expect(box.hold(need(140, 680, 90), window)).toBe(true)
    expect([box.width, box.height]).toEqual(size)
    expect(box.top + box.height).toBe(window.height)
    expect(box.top).toBeLessThan(680)
  })

  it('covers the window for a large picture and gets small again after it', () => {
    const box = new Box()
    box.hold({ left: -200, top: -300, right: 700, bottom: 900 }, window)
    expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, 390, 780])
    for (let k = 0; k < 100; k += 1) box.hold(need(150, 300, 100), window)
    expect(box.width * box.height).toBeLessThan(390 * 780 * 0.2)
  })
})
