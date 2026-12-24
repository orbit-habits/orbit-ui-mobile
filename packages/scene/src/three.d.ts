/** The part of three that the depth test reads. The installed package ships no types. */
declare module 'three' {
  export class Vector3 {
    constructor(x?: number, y?: number, z?: number)
    x: number
    y: number
    z: number
    clone(): Vector3
    negate(): Vector3
    normalize(): Vector3
    sub(other: Vector3): Vector3
    dot(other: Vector3): number
    applyMatrix4(matrix: Matrix4): Vector3
  }
  export class Matrix4 {
    fromArray(values: number[]): Matrix4
  }
  export class Box3 {
    min: Vector3
    max: Vector3
  }
  export class Object3D {
    readonly matrixWorld: Matrix4
    traverseVisible(visit: (solid: Object3D) => void): void
  }
}
