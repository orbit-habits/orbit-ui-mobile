/** One solid of a drawing: its points and normals with four numbers for each corner, and three corners for each triangle. */
export interface Shape {
  part: { corners: number; faces: number }
  points: Int16Array
  normals: Int8Array
  index: Uint16Array
}

export function shapesOf(bytes: Uint8Array): Promise<Shape[]>
