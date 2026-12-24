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
  function play(step: number, work: number, pace = new Pace()) {
    let time = 0
    let next: (() => void) | null = null
    const drawn: number[] = []
    const stage = { still: 2.4, frame: (t: number) => { drawn.push(t); time += work }, render: () => {}, invalidate: () => {} }
    const player = new Player({ stage, renderer: { lost: false } as Renderer, pace, now: () => time, pixels: () => ({ width: 100, height: 100 }), frame: (fn: () => void) => { next = fn; return 1 }, cancel: () => { next = null } }).start()
    const until = (end: number) => { while (next && time < end) { time = Math.ceil((time + 0.001) / step) * step; const fn: () => void = next; next = null; fn() } }
    return { player, drawn, until, waiting: () => next !== null }
  }

  it.each([[60, 1000 / 60, 60], [90, 1000 / 90, 90], [120, 1000 / 120, 60]])('a screen of %d a second shows about %d pictures', (_hertz, step, most) => {
    const { drawn, until } = play(step, 1)
    until(1000)
    expect(drawn.length).toBeGreaterThan(most * 0.95)
    expect(drawn.length).toBeLessThanOrEqual(most + 1)
  })

  it('stops with one still picture on a device that is much too slow, and asks for no more turns', () => {
    const { drawn, until, waiting, player } = play(1000 / 60, 60)
    until(60_000)
    expect(player.still).toBe(true)
    expect(drawn.at(-1)).toBe(2.4)
    expect(waiting()).toBe(false)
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
