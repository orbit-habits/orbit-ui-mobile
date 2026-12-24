import { describe, expect, it } from 'vitest'
import * as THREE from 'three/src/Three.Core.js'
import { capsule, disc, drum, pipe, roundCorners, sheet, slab, slice, softLine, softPlate, sphere, spun, straightLine, torus, type Geometry } from '../shapes.js'
import { Matrix4, Quaternion, Thing, Vector3 } from '../space.js'

const vector = ([x, y, z]: number[]) => new THREE.Vector3(x, y, z)
const at = (points: number[][]) => points.map(vector)
const flat = (points: number[][]) => points.map(([x, y]) => new THREE.Vector2(x, y))
const LINE = [[-0.6, 0.37, 0.06], [-0.3, 0.12, 0.06], [0, -0.08, 0.06], [0.3, 0.12, 0.06], [0.6, 0.37, 0.06]]
const LOOP = [[1, 0, 0], [0.4, 0.8, 0.2], [-0.9, 0.3, 0], [-0.2, -0.7, -0.3]]
const VASE = [[0, 0.55], [0.1, 0.56], [0.36, 0.8], [0.46, 1.3], [0.4, 1.08], [0, 0.86]]
const ROOF = [[0, 0.86], [-0.92, 0.02], [-0.92, 0.22], [0, 1.08], [0.92, 0.22], [0.92, 0.02]]

const corners = new THREE.CurvePath()
corners.add(new THREE.LineCurve3(vector(LINE[0]!), vector(LINE[1]!)))
corners.add(new THREE.LineCurve3(vector(LINE[1]!), vector(LINE[2]!)))

function plateOfThree(width: number, height: number, r: number, depth: number, bevel: number) {
  const [w, h] = [width / 2, height / 2]
  const shape = new THREE.Shape()
  shape.moveTo(-w + r, -h)
  shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0)
  shape.absarc(w - r, h - r, r, 0, Math.PI / 2)
  shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI)
  shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5)
  return new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 8 })
}

/** What a person sees of a closed shape: its skin, its volume, and the way out at each corner. Two shapes can start at another point. */
function lookOf({ attributes: { position, normal }, index }: Geometry) {
  const read = (from: ArrayLike<number>, i: number) => new THREE.Vector3(from[i * 3], from[i * 3 + 1], from[i * 3 + 2])
  const order = index ? Array.from(index.array) : Array.from({ length: position.count }, (_, i) => i)
  const middle = Array.from({ length: position.count }, (_, i) => read(position.array, i)).reduce((sum, one) => sum.add(one), new THREE.Vector3()).divideScalar(position.count)
  let [skin, volume, inward] = [0, 0, 0]
  for (let i = 0; i < order.length; i += 3) {
    const [a, b, c] = order.slice(i, i + 3).map((k) => read(position.array, k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3]
    const way = b.clone().sub(a).cross(c.clone().sub(a))
    const out = order.slice(i, i + 3).reduce((sum, k) => sum.add(read(normal.array, k)), new THREE.Vector3())
    skin += way.length() / 2
    volume += a.clone().sub(middle).dot(way) / 6
    if (way.dot(out) < -1e-9) inward += 1
  }
  return { skin, volume, inward }
}

describe('the shapes against the same shapes of three', () => {
  it.each<[string, Geometry, unknown]>([
    ['sphere', sphere(1.3, 20, 14), new THREE.SphereGeometry(1.3, 20, 14)],
    ['capsule', capsule(0.05, 1.9, 6, 14), new THREE.CapsuleGeometry(0.05, 1.9, 6, 14)],
    ['torus', torus(0.27, 0.085, 14, 40), new THREE.TorusGeometry(0.27, 0.085, 14, 40)],
    ['sheet', sheet(1, 0.62, 18, 4), new THREE.PlaneGeometry(1, 0.62, 18, 4)],
    ['disc', disc(0.6, 20), new THREE.CircleGeometry(0.6, 20)],
    ['drum', drum(0.42, 0.14, 56), new THREE.CylinderGeometry(0.42, 0.42, 0.14, 56)],
    ['spun', spun(VASE, 32), new THREE.LatheGeometry(flat(VASE), 32)],
    ['open pipe', pipe(softLine(LINE, false), 40, 0.035, 12), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at(LINE), false), 40, 0.035, 12, false)],
    ['closed pipe', pipe(softLine(LOOP, true), 90, 0.125, 14, true), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at(LOOP), true), 90, 0.125, 14, true)],
    ['pipe with a corner', pipe(straightLine(LINE.slice(0, 3)), 24, 0.05, 10), new THREE.TubeGeometry(corners, 24, 0.05, 10)],
    ['soft plate', softPlate(roundCorners(2, 1.7, 0.3, 16), 1.3, 0.08, 3), plateOfThree(2, 1.7, 0.3, 1.3, 0.08)],
    ['slab', slab(ROOF, 0.4), new THREE.ExtrudeGeometry(new THREE.Shape(flat(ROOF)), { depth: 0.4, bevelEnabled: false })],
    ['slice', slice(ROOF, 0.4), new THREE.ExtrudeGeometry(new THREE.Shape(flat(ROOF)), { depth: 0.4, bevelEnabled: false })],
  ])('%s has the same skin and the same volume', (_, own, other) => {
    const [mine, theirs] = [lookOf(own), lookOf(other as Geometry)]
    expect(mine.skin).toBeCloseTo(theirs.skin, 4)
    expect(mine.volume).toBeCloseTo(theirs.volume, 4)
    expect(mine.inward).toBe(theirs.inward)
  })

  it.each<[string, Geometry, unknown]>([
    ['open', pipe(softLine(LINE, false), 40, 0.035, 12), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at(LINE), false), 40, 0.035, 12, false)],
    ['closed', pipe(softLine(LOOP, true), 90, 0.125, 14, true), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at(LOOP), true), 90, 0.125, 14, true)],
  ])('an %s pipe has each point at the same place', (_, own, other) => {
    const [mine, theirs] = [own, other as Geometry].map(({ attributes }) => Array.from(attributes.position.array)) as [number[], number[]]
    expect(mine).toHaveLength(theirs.length)
    mine.forEach((value, i) => { expect(value).toBeCloseTo(theirs[i]!, 5) })
  })
})

describe('the places against the same places of three', () => {
  it.each(['XYZ', 'YXZ', 'ZXY'] as const)('a thing in a thing stands at the same place, with the angles in the order %s', (order) => {
    const [mine, theirs] = [new Thing(), new THREE.Object3D()].map((outer) => {
      const inner = outer instanceof Thing ? new Thing() : new THREE.Object3D()
      ;(outer as Thing).add(inner as Thing)
      for (const [thing, k] of [[outer, 1], [inner, -0.7]] as [Thing, number][]) {
        thing.position.set(k, 2 * k, -k)
        thing.scale.set(1.2, 0.8, 1.1)
        thing.rotation.set(0.4 * k, -1.1 * k, 2.3 * k, order)
      }
      ;(outer as Thing).updateMatrixWorld()
      return Array.from((inner as Thing).matrixWorld.elements)
    }) as [number[], number[]]
    mine.forEach((value, i) => { expect(value).toBeCloseTo(theirs[i]!, 12) })
  })

  it('the camera, the turn to a direction and the view have the same numbers', () => {
    const [from, to] = [[1, 2, 30], [0.5, -1, 0]] as [[number, number, number], [number, number, number]]
    const camera = new Matrix4().lookFrom(new Vector3(...from), new Vector3(...to))
    const cameraOfThree = new THREE.Matrix4().lookAt(new THREE.Vector3(...from), new THREE.Vector3(...to), new THREE.Vector3(0, 1, 0)).setPosition(new THREE.Vector3(...from))
    const turn = new Quaternion().setFromUnitVectors(new Vector3(...from).normalize(), new Vector3(...to).normalize())
    const turnOfThree = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...from).normalize(), new THREE.Vector3(...to).normalize())
    const same = (mine: number[], theirs: number[]) => { mine.forEach((value, i) => { expect(value).toBeCloseTo(theirs[i]!, 12) }) }
    same(camera.elements, cameraOfThree.elements)
    same(new Matrix4().invertCamera(camera).elements, cameraOfThree.clone().invert().elements)
    same(new Matrix4().makePerspective(-1, 1.5, 2, -1, 3, 90).elements, new THREE.Matrix4().makePerspective(-1, 1.5, 2, -1, 3, 90).elements)
    same([turn.x, turn.y, turn.z, turn.w], [turnOfThree.x, turnOfThree.y, turnOfThree.z, turnOfThree.w])
  })
})
