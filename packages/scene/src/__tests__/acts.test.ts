import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { acts, actOf, HABIT_FILES, loadHabits, Stage } from '../index.js'
import { Orbit } from '../mascot.js'
import { CASES, phone } from './screens'

const read = async (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../things/${name}.bin`, import.meta.url))))
describe('every act of the scene', () => {
  it.each(CASES)('%s gives a finite place for Orbit and for each object, over thirty seconds', async (_name, spec) => {
    const act = actOf(spec)
    const stage = new Stage({ adapter: phone(), act, still: 2.4 })
    await stage.build(null, read)
    stage.settle(0)
    let finite = true
    for (let t = 0; t < 30; t += 1 / 10) {
      stage.cheer()
      stage.frame(t)
      stage.scene.traverse((o) => {
        finite &&= Number.isFinite(o.position.x + o.position.y + o.position.z)
      })
    }
    expect(finite).toBe(true)
    const rect = stage.where?.rect ?? null
    if (stage.star) {
      expect(rect).not.toBeNull()
      expect(Number.isFinite(rect!.left + rect!.top)).toBe(true)
      expect(rect!.width).toBeGreaterThanOrEqual(44)
    }
  })

  it('names the same act twice with the same key and different options with another key', () => {
    expect(acts.perch('title', { x: 0.5 }).key).toBe(acts.perch('title', { x: 0.5 }).key)
    expect(acts.perch('title', { x: 0.5 }).key).not.toBe(acts.perch('title', { x: 0.7 }).key)
    expect(acts.both(acts.thing('hub', 'clock'), acts.perch('desk')).needs).toEqual(['clock'])
  })

  it('refuses an act that does not exist', () => {
    expect(() => actOf({ act: 'dance' })).toThrow(/dance/)
  })
})

it('ends the walk of a still picture on the last bar, which is today', async () => {
  const stage = new Stage({ adapter: phone(), act: acts.walk('cell'), dry: true })
  const last = phone().measure('cell', 7)!
  const seat = stage.settle()!
  expect(Math.abs(seat.x - (last.left + last.width / 2))).toBeLessThan(2)
  expect(seat.y).toBeLessThan(last.top + last.height)
})

describe('the seat of perch', () => {
  const stand = (extra: string[], high: number) => {
    const adapter = {
      size: () => ({ width: 390, height: 780 }),
      measure: (name: string) => (name === 'title' ? { left: 26, top: high, width: 200, height: 40 } : name === 'bar' || name === 'plus' ? { left: 175, top: 720, width: 44, height: 44 } : extra.includes(name) ? { left: 0, top: 0, width: 10, height: 10 } : null),
    }
    const stage = new Stage({ adapter, act: acts.perch('title'), still: 0 })
    const events: boolean[] = []
    stage.listen('home', (on: boolean) => events.push(on))
    return { stage, events }
  }
  it('stays on the title when the title is low enough', async () => {
    const { stage, events } = stand([], 300)
    await stage.build(null, read)
    stage.frame(0)
    stage.frame(1)
    expect(events).toEqual([false])
  })
  it('goes to the bar when the title leaves the top of the screen', async () => {
    const { stage, events } = stand([], -80)
    await stage.build(null, read)
    stage.frame(0)
    expect(events).toEqual([true])
  })
  it('stays when a sheet covers the bar', async () => {
    const { stage, events } = stand(['sheet'], -80)
    await stage.build(null, read)
    stage.frame(0)
    expect(events).toEqual([false])
  })
})

it('keeps its seat on a page whose bar is empty, with no plus to go to', async () => {
  const adapter = { size: () => ({ width: 390, height: 780 }), measure: (name: string) => (name === 'day-circle' ? { left: 82, top: 103, width: 225, height: 225 } : name === 'bar' ? { left: 0, top: 740, width: 390, height: 0 } : null) }
  const stage = new Stage({ adapter, act: acts.perch('day-circle', { x: 0.5, size: 0.42 }), still: 0 })
  const events: boolean[] = []
  stage.listen('home', (on: boolean) => events.push(on))
  await stage.build(null, read)
  stage.frame(0)
  expect(events).toEqual([false])
  expect(stage.settle()!.y).toBeLessThan(200)
})

it('does not fly to the bar while its sheet has no place yet', async () => {
  const adapter = { size: () => ({ width: 390, height: 780 }), measure: (name: string) => (name === 'bar' || name === 'plus' ? { left: 175, top: 720, width: 44, height: 44 } : null) }
  const stage = new Stage({ adapter, act: acts.perch('sheet'), still: 0 })
  const events: boolean[] = []
  stage.listen('home', (on: boolean) => events.push(on))
  await stage.build(null, read)
  stage.frame(0)
  expect(events).toEqual([false])
})

describe('the seat of center', () => {
  const stand = async (high: number) => {
    const adapter = {
      size: () => ({ width: 390, height: 780 }),
      measure: (name: string) => (name === 'hub' ? { left: 195, top: high, width: 1, height: 1 } : name === 'bar' || name === 'plus' ? { left: 175, top: 720, width: 44, height: 44 } : null),
    }
    const stage = new Stage({ adapter, act: acts.center({ size: 1.05 }), still: 0 })
    const events: boolean[] = []
    stage.listen('home', (on: boolean) => events.push(on))
    await stage.build(null, read)
    stage.frame(0)
    return { events, rect: stage.where!.rect }
  }
  it('stays in the middle of its ring', async () => {
    const { events, rect } = await stand(250)
    expect(events).toEqual([false])
    expect(rect.top + rect.height / 2).toBeCloseTo(250, -1)
  })
  it('goes to the bar when a scroll takes the ring under the top line', async () => {
    const { events, rect } = await stand(90)
    expect(events).toEqual([true])
    expect(rect.top).toBeGreaterThan(700)
  })
})

describe('the ring of Orbit on the day', () => {
  const FULL = Math.PI * 2
  /** The slow sway of the ring moves it less than this in one picture. */
  const SWAY = 0.002
  const day = async () => {
    const stage = new Stage({ adapter: phone(), act: acts.dial() })
    await stage.build(null, read)
    stage.frame(0, { exact: true })
    const { ring } = stage.star as unknown as { ring: { rotation: { angles: [number, number, number] } } }
    const rest = ring.rotation.angles[2]
    return { stage, turned: () => ring.rotation.angles[2] - rest }
  }
  /** Plays the steps, `gap` seconds apart, and gives the angle of the ring in each picture. */
  const scroll = async (steps: number[], { gap = 0.05, rate = 60, after = 1.5 } = {}) => {
    const { stage, turned } = await day()
    const angles = [0]
    let front = 0
    let sent = 0
    for (let n = 1; n / rate <= steps.length * gap + after; n += 1) {
      while (sent < steps.length && (sent + 1) * gap <= n / rate + 1e-9) {
        front += steps[sent]!
        sent += 1
        stage.setFront(front)
      }
      stage.frame(n / rate)
      angles.push(turned())
    }
    const moves = angles.slice(1).map((angle, n) => angle - angles[n]!)
    return { angles, moves, last: Math.round(steps.length * gap * rate) }
  }
  const down = Array.from({ length: 20 }, () => 1)
  const wholeTurns = (angle: number) => Math.abs(angle / FULL - Math.round(angle / FULL)) * FULL

  it.each([60, 120])('is one motion in a scroll through twenty habits, at %s pictures a second', async (rate) => {
    const { angles, moves, last } = await scroll(down, { rate })
    expect(Math.min(...moves)).toBeGreaterThan(-SWAY)
    expect(Math.max(...moves) * rate).toBeLessThan(4 * FULL)
    const steady = moves.slice(Math.round(0.4 * rate), last)
    expect(Math.max(...steady) - Math.min(...steady)).toBeLessThan(0.1 * Math.max(...steady))
    const rest = angles.slice(last + rate)
    expect(Math.max(...rest) - Math.min(...rest)).toBeLessThan(0.12)
    expect(wholeTurns(rest.at(-1)!)).toBeLessThan(0.12)
  })

  it('turns the other way when the scroll goes the other way', async () => {
    const { angles, moves } = await scroll(down.map(() => -1))
    expect(Math.max(...moves)).toBeLessThan(SWAY)
    expect(angles.at(-1)!).toBeLessThan(-FULL * 0.9)
  })

  it('makes one turn for one step', async () => {
    const { angles, moves } = await scroll([1])
    expect(Math.min(...moves)).toBeGreaterThan(-SWAY)
    expect(Math.abs(angles.at(-1)! - FULL)).toBeLessThan(0.12)
  })

  it('keeps its speed when a busy phone tells four steps at once', async () => {
    const { moves, last } = await scroll([4, 4, 4, 4, 4], { gap: 0.2 })
    expect(Math.min(...moves)).toBeGreaterThan(-SWAY)
    const steady = moves.slice(24, last)
    expect(Math.min(...steady)).toBeGreaterThan(0.9 * Math.max(...steady))
  })

  it('goes back with no jump when the scroll turns round', async () => {
    const { moves } = await scroll([...down.slice(0, 10), ...down.slice(0, 10).map(() => -1)])
    expect(Math.max(...moves.map(Math.abs)) * 60).toBeLessThan(4 * FULL)
    const changes = moves.slice(1).map((move, n) => Math.abs(move - moves[n]!))
    expect(Math.max(...changes)).toBeLessThan(0.25)
  })

  it('stands in a still picture', async () => {
    const { stage, turned } = await day()
    for (let front = 1; front <= 20; front += 1) {
      stage.setFront(front)
      stage.frame(2.4, { exact: true })
      expect(wholeTurns(turned())).toBeLessThan(0.06)
    }
  })
})

describe('the drawings of the habits', () => {
  it('decode to triangles with finite points and normals', async () => {
    await loadHabits(HABIT_FILES, read)
    for (const name of HABIT_FILES) {
      const stage = new Stage({ adapter: phone(), act: acts.thing('hub', name) })
      await stage.build(null, read)
      let triangles = 0
      stage.scene.traverse((o) => {
        if (!o.geometry) return
        triangles += o.geometry.index.count / 3
        expect(Array.from(o.geometry.attributes.position.array).every((v) => Number.isFinite(v))).toBe(true)
      })
      expect(triangles).toBeGreaterThan(500)
    }
  })
})

it('stands Orbit on its head after a fall, and on its feet again', async () => {
  const stage = new Stage({ adapter: phone(), act: actOf({ act: 'tumble', options: { target: 'sky' } }), still: 0 })
  await stage.build(null, read)
  stage.settle(0)
  const up = (t: number) => {
    stage.frame(t)
    const { group } = stage.star as Orbit
    group.updateMatrixWorld()
    return group.matrixWorld.elements[5]
  }
  expect(up(1)).toBeLessThan(0)
  expect(up(5)).toBeGreaterThan(0)
})

it('gives the shade of the ring the shape and the turn of the body, flat, tall and on its head', () => {
  const orbit = new Orbit()
  for (const [squash, lean, roll] of [[0.8, 0, 0], [1.13, -0.3, 0], [0.9, 0.1, Math.PI]] as const) {
    orbit.pose({ at: [2, 1, 0], size: 1.5, squash, lean, roll })
    orbit.group.updateMatrixWorld()
    const { elements } = orbit.body.matrixWorld
    const { planet, squash: tall, lean: turn } = orbit.shadeInk
    const wide = planet[3]!
    const [across, along] = [Math.hypot(elements[0]!, elements[1]!), Math.hypot(elements[4]!, elements[5]!)]
    expect(along).toBeCloseTo(wide * tall, 5)
    expect(across).toBeCloseTo(wide / Math.sqrt(tall), 5)
    expect([elements[5]! / along, -elements[4]! / along]).toEqual(turn.map((v) => expect.closeTo(v, 5)))
  }
})
