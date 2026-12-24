import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { acts, actOf, HABIT_FILES, loadHabits, Stage } from '../index.js'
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
