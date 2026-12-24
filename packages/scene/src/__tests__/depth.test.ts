import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Box3, Matrix4, type Object3D, Vector3 } from 'three'
import { actOf, Renderer, Stage } from '../index.js'
import { CASES, phone } from './screens'

const read = async (name: string) => new Uint8Array(gunzipSync(readFileSync(new URL(`../things/${name}.bin`, import.meta.url))))

/** A phone can give a depth buffer of 16 bits. An eye of Orbit lies this far over the ball, so the two need different depths there. */
const STEP = 2 / 2 ** 16
const THIN = 0.002

type Drawn = Object3D & { geometry?: { attributes: Record<string, unknown>; boundingBox: Box3 | null; computeBoundingBox: () => void } }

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

function corners(scene: Stage['scene']) {
  const found: Vector3[] = []
  scene.traverseVisible((solid) => {
    const { geometry, matrixWorld } = solid as unknown as Drawn
    if (!geometry) return
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox!
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) found.push(new Vector3(x, y, z).applyMatrix4(matrixWorld))
  })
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
      const ways = corners(stage.scene).map((corner) => corner.sub(eye).dot(front))
      const [first, last] = [Math.min(...ways), Math.max(...ways)]
      expect(depthAt(camera, first)).toBeGreaterThan(-1)
      expect(depthAt(camera, last)).toBeLessThan(1)
      expect(depthAt(camera, last) - depthAt(camera, last - THIN)).toBeGreaterThan(STEP)
    }
  })
})
