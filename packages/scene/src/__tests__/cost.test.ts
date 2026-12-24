import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { actOf, Renderer, Stage } from '../index.js'
import { CASES, phone } from './screens'

const read = async (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../things/${name}.bin`, import.meta.url))))

/** A context that draws nothing and counts what a picture asks of a phone. */
function countingContext() {
  const cost = { calls: 0, points: 0, uploads: 0, bytes: 0 }
  const gl = new Proxy({}, {
    get: (_, name: string) => {
      if (name === 'getExtension' || name === 'isContextLost') return () => null
      if (name === name.toUpperCase()) return name
      return (...args: unknown[]) => {
        cost.calls += 1
        if (name === 'bufferData') {
          cost.uploads += 1
          cost.bytes += (args[1] as ArrayBufferView).byteLength ?? 0
        }
        if (name === 'drawElements') cost.points += args[1] as number
        if (name === 'drawArrays') cost.points += args[2] as number
        return {}
      }
    },
  })
  return { gl, cost }
}

/** The most that one picture may cost, so that the scene stays light on a weak phone. A flag moves its cloth, so it sends its points. */
const MOST_CALLS = 160
const MOST_POINTS = 260_000
/** The most that one scene sends to the chip before its first picture. A shape with more points than a person can see makes the scene start late. */
const MOST_BYTES = 1_100_000
const FLAGS = new Set(['flag', 'stairs', 'goalFlag'])

describe('the cost of one picture', () => {
  it.each(CASES)('%s stays under the limit of calls and points, and sends no shape again', async (name, spec) => {
    const { gl, cost } = countingContext()
    const renderer = new Renderer(gl)
    const stage = new Stage({ adapter: phone(), act: actOf(spec) })
    await stage.build(renderer, read)
    stage.frame(0)
    stage.render(renderer, 780, 1560)
    expect(cost.bytes).toBeLessThanOrEqual(MOST_BYTES)
    const worst = { calls: 0, points: 0, uploads: 0 }
    for (let t = 0.5; t < 9; t += 0.5) {
      Object.assign(cost, { calls: 0, points: 0, uploads: 0 })
      stage.frame(t)
      stage.render(renderer, 780, 1560)
      worst.calls = Math.max(worst.calls, cost.calls)
      worst.points = Math.max(worst.points, cost.points)
      worst.uploads = Math.max(worst.uploads, cost.uploads)
    }
    expect(worst.calls).toBeLessThanOrEqual(MOST_CALLS)
    expect(worst.points).toBeLessThanOrEqual(MOST_POINTS)
    expect(worst.uploads).toBe(FLAGS.has(name) ? 2 : 0)
  })
})
