import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three/src/Three.Core.js'
import { actOf, Renderer, Stage } from '../index.js'
import type { Geometry } from '../shapes.js'
import type { Thing } from '../space.js'
import { CASES, phone } from './screens'

const read = async (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../things/${name}.bin`, import.meta.url))))

/** A phone can give a depth buffer of 16 bits. An eye of Orbit lies this far over the ball, so the two need different depths there. */
const STEP = 2 / 2 ** 16
const THIN = 0.002

type Drawn = Thing & { geometry?: Geometry }

/** A context that draws nothing and keeps the last camera that it got. Only the matrix of a camera with depth has -1 at place 11. */
function cameraContext() {
  const camera = new Matrix4()
  const gl = new Proxy({}, {
    get: (_, name: string) => {
      if (name === 'getExtension' || name === 'isContextLost') return () => null
      if (name === name.toUpperCase()) return name
      return (...args: unknown[]) => {
        const sent = name === 'uniformMatrix4fv' ? [...(args[2] as Float32Array)] : []
        if (sent[11] === -1) camera.fromArray(sent)
        return {}
      }
    },
  })
  return { gl, camera }
}

const depthAt = (camera: Matrix4, way: number) => new Vector3(0, 0, -way).applyMatrix4(camera).z

function corners(thing: Drawn): Vector3[] {
  if (!thing.visible) return []
  const found = thing.children.flatMap((child) => corners(child))
  if (!thing.geometry) return found
  const { array, itemSize, count, normalized } = thing.geometry.attributes.position
  const sides = [0, 1, 2].map((k) => {
    const all = Array.from({ length: count }, (_, i) => array[i * itemSize + k]! / (normalized ? 32767 : 1))
    return [Math.min(...all), Math.max(...all)]
  })
  for (const x of sides[0]!) for (const y of sides[1]!) for (const z of sides[2]!) found.push(new Vector3(x, y, z).applyMatrix4(thing.matrixWorld))
  return found
}

describe('the depth of the scene', () => {
  it.each(CASES)('%s keeps each solid between the planes, and a thin drawing over the solid under it', async (_, spec) => {
    const { gl, camera } = cameraContext()
    const renderer = new Renderer(gl)
    const stage = new Stage({ adapter: phone(), act: actOf(spec) })
    await stage.build(renderer, read)
    for (let t = 0; t < 9; t += 0.5) {
      stage.frame(t)
      stage.render(renderer, 780, 1560)
      const eye = new Vector3(...(stage.lens.from as [number, number, number]))
      const front = eye.clone().negate().normalize()
      const ways = corners(stage.scene as unknown as Drawn).map((corner) => corner.sub(eye).dot(front))
      const [first, last] = [Math.min(...ways), Math.max(...ways)]
      expect(depthAt(camera, first)).toBeGreaterThan(-1)
      expect(depthAt(camera, last)).toBeLessThan(1)
      expect(depthAt(camera, last) - depthAt(camera, last - THIN)).toBeGreaterThan(STEP)
    }
  })
})
