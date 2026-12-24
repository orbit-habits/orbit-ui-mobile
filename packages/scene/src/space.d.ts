export class Vector3 {
  constructor(x?: number, y?: number, z?: number)
  x: number
  y: number
  z: number
  set(x: number, y: number, z?: number): Vector3
  normalize(): Vector3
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
  lookFrom(from: Vector3, to: Vector3): Matrix4
  invertCamera(camera: Matrix4): Matrix4
  makePerspective(left: number, right: number, top: number, bottom: number, near: number, far: number): Matrix4
}
export class Thing {
  position: Vector3
  scale: Vector3
  rotation: { set(x: number, y: number, z: number, order?: 'XYZ' | 'YXZ' | 'ZXY'): void }
  matrixWorld: Matrix4
  visible: boolean
  children: Thing[]
  add(...things: Thing[]): Thing
  updateMatrixWorld(): void
}
