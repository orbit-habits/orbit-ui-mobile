/** The part of three that the tests read, to compare the own shapes with it. The installed package ships no types. */
declare module 'three/src/Three.Core.js' {
  export class Vector2 {
    constructor(x?: number, y?: number)
  }
  export class Vector3 {
    constructor(x?: number, y?: number, z?: number)
    x: number
    y: number
    z: number
    clone(): Vector3
    negate(): Vector3
    normalize(): Vector3
    add(other: Vector3): Vector3
    sub(other: Vector3): Vector3
    cross(other: Vector3): Vector3
    divideScalar(value: number): Vector3
    dot(other: Vector3): number
    length(): number
    applyMatrix4(matrix: { elements: ArrayLike<number> }): Vector3
  }
  export class Quaternion {
    x: number
    y: number
    z: number
    w: number
    setFromUnitVectors(from: Vector3, to: Vector3): Quaternion
  }
  export class Matrix4 {
    elements: number[]
    fromArray(values: number[]): Matrix4
    clone(): Matrix4
    invert(): Matrix4
    lookAt(eye: Vector3, target: Vector3, up: Vector3): Matrix4
    setPosition(place: Vector3): Matrix4
    makePerspective(left: number, right: number, top: number, bottom: number, near: number, far: number): Matrix4
  }
  export class Object3D {
    readonly matrixWorld: Matrix4
  }
  export class BufferGeometry {
    attributes: Record<'position' | 'normal', { array: ArrayLike<number>; count: number; itemSize: number }>
  }
  export class Curve {}
  export class LineCurve3 extends Curve {
    constructor(from: Vector3, to: Vector3)
  }
  export class CatmullRomCurve3 extends Curve {
    constructor(points: Vector3[], closed: boolean)
  }
  export class CurvePath extends Curve {
    add(curve: Curve): void
  }
  export class Shape {
    constructor(points?: Vector2[])
    moveTo(x: number, y: number): void
    absarc(x: number, y: number, radius: number, from: number, to: number): void
  }
  export class SphereGeometry extends BufferGeometry {
    constructor(radius: number, around: number, down: number)
  }
  export class CapsuleGeometry extends BufferGeometry {
    constructor(radius: number, height: number, cap: number, around: number)
  }
  export class TorusGeometry extends BufferGeometry {
    constructor(radius: number, tube: number, around: number, along: number)
  }
  export class PlaneGeometry extends BufferGeometry {
    constructor(width: number, height: number, columns: number, rows: number)
  }
  export class CircleGeometry extends BufferGeometry {
    constructor(radius: number, around: number)
  }
  export class CylinderGeometry extends BufferGeometry {
    constructor(top: number, bottom: number, height: number, around: number)
  }
  export class LatheGeometry extends BufferGeometry {
    constructor(points: Vector2[], around: number)
  }
  export class TubeGeometry extends BufferGeometry {
    constructor(path: Curve, along: number, radius: number, around: number, closed?: boolean)
  }
  export class ExtrudeGeometry extends BufferGeometry {
    constructor(shape: Shape, options: object)
  }
}
