import type { Thing } from './space.js'

/** Orbit as a drawing. `pose` puts it in one place with one shape. */
export class Orbit {
  group: Thing
  body: Thing
  shadeInk: { planet: number[]; squash: number; lean: number[] }
  pose(shape: { at?: number[]; size?: number; squash?: number; lean?: number; roll?: number }): void
}
