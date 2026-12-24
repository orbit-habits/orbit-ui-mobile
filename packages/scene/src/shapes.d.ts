export interface Numbers { array: ArrayLike<number>; itemSize: number; count: number; normalized: boolean }
export interface Geometry { attributes: { position: Numbers; normal: Numbers }; index: Numbers | null }
type Line = (t: number) => number[]
export function sphere(radius: number, around: number, down: number): Geometry
export function capsule(radius: number, height: number, cap: number, around: number): Geometry
export function torus(radius: number, thick: number, around: number, along: number): Geometry
export function sheet(width: number, height: number, columns?: number, rows?: number): Geometry
export function disc(radius: number, around: number): Geometry
export function drum(radius: number, height: number, around: number): Geometry
export function spun(line: number[][], around: number): Geometry
export function softLine(points: number[][], closed: boolean): Line
export function straightLine(points: number[][]): Line
export function pipe(line: Line, along: number, radius: number, around: number, closed?: boolean): Geometry
export function roundCorners(width: number, height: number, radius: number, steps: number): number[][]
export function softPlate(outline: number[][], depth: number, bevel: number, steps: number): Geometry
export function slab(outline: number[][], depth: number, middle?: number[]): Geometry
export function slice(outline: number[][], depth: number): Geometry
