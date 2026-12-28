import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { actOf, Pace, Player, Renderer, Stage } from '../index.js'
import { CASES, phone } from './screens'

const read = async (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../things/${name}.bin`, import.meta.url))))

/** A context that draws nothing and counts the pictures: each picture clears the surface once. */
function countingContext() {
  const count = { pictures: 0 }
  const gl = new Proxy({}, {
    get: (_, name: string) => {
      if (name === 'getExtension' || name === 'isContextLost') return () => null
      if (name === name.toUpperCase()) return name
      return () => {
        if (name === 'clear') count.pictures += 1
        return {}
      }
    },
  })
  return { gl, count }
}

/** A screen of 60 a second, with its own clock, and a page that can scroll its parts away. */
async function playOn(name: string, hertz = 60) {
  const spec = CASES.find(([key]) => key === name)![1]
  const { gl, count } = countingContext()
  const renderer = new Renderer(gl)
  const page = phone()
  let scrolled = 0
  const adapter = { size: page.size, measure: (part: string, i = 0) => { const r = page.measure(part, i); return r && part !== 'plus' ? { ...r, top: r.top - scrolled } : r } }
  const stage = new Stage({ adapter, act: actOf(spec) })
  await stage.build(renderer, read)
  let time = 0
  let next: (() => void) | null = null
  const player = new Player({ stage, renderer, pace: new Pace(), now: () => time, pixels: () => ({ width: 390, height: 780 }), frame: (fn) => { next = fn; return 1 }, cancel: () => { next = null } }).start()
  const step = 1000 / hertz
  const run = (ms: number) => {
    const end = time + ms
    while (time < end) { time = Math.ceil((time + 0.001) / step) * step; const fn = next; next = null; fn?.() }
  }
  const pictures = (ms: number) => { const before = count.pictures; run(ms); return (count.pictures - before) * (1000 / ms) }
  return { player, stage, run, pictures, scroll: (by: number) => { scrolled = by; player.invalidate(0.4) } }
}

describe('the pictures of a scene that nobody touches', () => {
  // WHY: the ring of `center` and `home` turns once in 8 seconds, and Orbit on a title jumps once in a round, so those parts get up to 60.
  it.each([['dial', 31], ['center', 34], ['home', 34], ['perch', 34], ['onTitle', 34]] as const)('%s rests at about 30 pictures a second on screens of 60 to 144', async (name, most) => {
    for (const hertz of [60, 90, 120, 144]) {
      const { run, pictures } = await playOn(name, hertz)
      run(4000)
      const rate = pictures(8000)
      expect(rate).toBeLessThanOrEqual(most)
      expect(rate).toBeGreaterThan(25)
    }
  })

  it.each(['walk', 'line', 'busy', 'split'])('%s keeps up to 60 pictures a second in its quick parts', async (name) => {
    const { pictures } = await playOn(name)
    expect(pictures(6000)).toBeGreaterThan(40)
  })

  it('stands still when it is calm, draws one new still picture for a scroll, and moves again at once', async () => {
    const { player, run, pictures, scroll } = await playOn('dial')
    run(2000)
    player.setCalm(true)
    run(100)
    expect(pictures(2000)).toBe(0)
    scroll(0)
    expect(pictures(1000)).toBe(1)
    player.setCalm(false)
    expect(pictures(1000)).toBeGreaterThan(20)
  })

  it('draws nothing while its picture is scrolled out of the window, and is back in the first picture after the scroll back', async () => {
    const { stage, run, pictures, scroll } = await playOn('perch')
    run(2000)
    scroll(1600)
    run(1000)
    expect(stage.extent()!.bottom).toBeLessThan(0)
    expect(pictures(4000)).toBe(0)
    scroll(0)
    run(20)
    expect(stage.extent()!.bottom).toBeGreaterThan(0)
    expect(pictures(1000)).toBeGreaterThan(20)
  })
})
