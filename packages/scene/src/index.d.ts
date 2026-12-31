export interface Rect {
  left: number
  top: number
  width: number
  height: number
}
/** What a screen gives the stage. Every rectangle is in points, from the top left of the scene area. */
export interface SceneAdapter {
  size(): { width: number; height: number }
  /** An element of the screen by its short name (`title`, `hub`, `plus`, `desk`, `moon`, `cell`...). `index` takes one of many. */
  measure(name: string, index?: number): Rect | null
}
export type Mode = 'dark' | 'light' | 'orange' | 'flip'
export type Paper = 'dark' | 'light'
export type HabitName = 'shoe' | 'clock' | 'bottle' | 'book' | 'glass' | 'plant' | 'house'
export type Look = [number, number] | [string, number?, number?, number?]
/** A scene to play. `key` tells two acts apart, `needs` lists the drawings that it loads. */
export interface Act {
  (stage: Stage): (t: number) => void
  key: string
  needs: string[]
}
export interface PlayerOptions {
  stage: Pick<Stage, 'frame' | 'render' | 'invalidate' | 'still'> & Partial<Pick<Stage, 'quick' | 'loading' | 'seen' | 'wide' | 'high' | 't'>>
  renderer: Renderer
  /** The pixels of the drawing buffer. `crop` is the part of the window that it holds, in fractions, and the whole window without it. */
  pixels(): { width: number; height: number; crop?: Rect }
  frame(callback: () => void): number
  cancel(id: number): void
  flush?(): void
  /** Waits for the graphics thread and gives the time in ms, for a host that does not wait for it by itself. */
  behind?(): number
  pace?: Pace
  now?(): number
  /** The part of the window that a person sees, in points. The whole window when it is not given. */
  view?(): Extent
  /** The second of the scene at the start: a scene that comes back from under a sheet goes on from its last picture. */
  from?: number
}
export interface Extent { left: number; top: number; right: number; bottom: number }
/** The part of the window that a drawing surface holds. It follows the picture and changes as seldom as it can. */
export class Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  hold(need: Extent | null, window: { width: number; height: number }): boolean
}
/** The middle and the radius of the planet of Orbit, in points of the window. */
export interface Seat { x: number; y: number; radius: number }
/** The flat Orbit of a device that cannot draw the scene, or that needs a long time to start it. The host draws it at its seat. */
export class StandIn {
  constructor(options: { adapter: SceneAdapter; act: Act; show: (seat: Seat | null) => void; place?: (rect: Rect) => void; home?: (on: boolean) => void; wait?: number })
  /** The flat Orbit is on the screen. */
  readonly on: boolean
  start(): void
  moved(): void
  /** Reads the places again, and shows the seat only when it is another one. */
  follow(): void
  stop(): void
}
/** How many pictures the device gets: all, fewer, or one still picture. */
export class Pace {
  level: number
  /** The shortest time between two pictures in a quick move, in ms. */
  readonly gap: number
  /** The shortest time between two pictures at rest, in ms. */
  readonly rest: number
  add(work: number, wait: number, behind?: () => number): boolean
  again(): void
}
export class Renderer {
  constructor(gl: object, hooks?: { onLost?(): void; onBack?(): void })
  readonly ready: boolean
  readonly lost: boolean
  /** Takes the last picture off the surface. */
  wipe(): void
  lose(): void
  restore(): void
}
/** One part of the scene. */
export interface Solid {
  position: { x: number; y: number; z: number }
  geometry?: { index: { count: number }; attributes: { position: { array: ArrayLike<number> } } }
}
export class Stage {
  constructor(options: { adapter: SceneAdapter; act: Act; mode?: Mode; paper?: Paper; still?: number; unit?: number; dry?: boolean })
  build(renderer: Renderer | null, read: (name: string) => Promise<Uint8Array>): Promise<this>
  /** The place of Orbit in a still picture, with no drawing and no renderer. Null in a scene with no Orbit. */
  settle(t?: number): Seat | null
  listen(name: 'orbitPlace', fn: (rect: Rect) => void): this
  listen(name: 'home', fn: (on: boolean) => void): this
  /** Moves the scene to the second `t`. `exact`: nothing is on its way. `top`: the line of the window in points above which nothing of the scene shows, so a ground shadow goes with the thing above it. */
  frame(t: number, options?: { exact?: boolean; top?: number }): void
  /** Draws the last frame in a buffer of `width` by `height` pixels. */
  render(renderer: Renderer, width: number, height: number, crop?: Rect): void
  /** Draws the last frame of the objects alone, with no Orbit and no shadow under it. Gives what they cover in points of the window, and null with nothing drawn. */
  renderObjects(): Extent | null
  readonly still: number
  /** The eye of the last frame: the field of view, the place of the eye and the point that it looks at. */
  readonly lens: { readonly fov: number; readonly from: readonly number[]; readonly to: readonly number[] }
  readonly scene: { traverse(visit: (thing: Solid) => void): void }
  readonly star: object | undefined
  readonly where: { readonly rect: Rect; readonly ground?: number } | undefined
  invalidate(seconds?: number): void
  /** True while a part moves fast, the layout moves, the pointer is near or Orbit is glad: the scene gets up to 60 pictures a second, and 30 at rest. */
  readonly quick: boolean
  /** How many drawings load now. */
  readonly loading: number
  /** The second of the last frame. */
  readonly t: number
  /** The size of the window in points. */
  readonly wide: number
  readonly high: number
  /** What the last frame covers, in points of the window. */
  extent(): Extent | null
  /** What a person can see of the last frame, in points of the window: the box of each visible part, with no shadow. */
  seen(): Extent | null
  setMode(mode: Mode, paper?: Paper): void
  /** The habit in front of the day. The ring makes one turn for each step, in the direction of the step, and a fast scroll is one motion at one speed. */
  setFront(index: number): void
  setObjects(names: readonly (HabitName | null)[]): void
  cheer(): void
  /** A person logged a slip: Orbit is sad for a moment. */
  sigh(): void
  pointer(point: { x: number; y: number } | null): void
}
export class Player {
  constructor(options: PlayerOptions)
  readonly drawn: boolean
  /** True when the scene shows its one still picture. */
  readonly still: boolean
  /** True when it asks for no picture until something changes: a still picture, or a picture out of the view. */
  readonly resting: boolean
  start(): this
  setCalm(calm: boolean): void
  setPaused(paused: boolean): void
  invalidate(seconds?: number): void
  dispose(): void
}
export const UNIT: number
export const TOUCH: number
export const HABIT_FILES: HabitName[]
export function loadHabits(names: string[], read: (name: string) => Promise<Uint8Array>): Promise<unknown>
export const SLOTS: { prop: string; slot: number }[]
export const SIZE: Record<string, number>
export const DARK: object
export const LIGHT: object
export const ORANGE: object
export const WORLDS: Record<string, object>
export function worldOf(mode: Mode, paper?: Paper): object

export interface PerchOptions { x?: number; size?: number; looks?: Look[]; every?: number; n?: number; dy?: number; jump?: number; room?: string }
export function perch(seat: string, options?: PerchOptions): Act
export function guide(sky: string, options?: { name?: HabitName | ''; looks?: Look[]; size?: number; thing?: number; every?: number }): Act
export function prize(sky: string, name: HabitName, options?: { most?: number }): Act
export function onTitle(looks: Look[], options?: { x?: number; size?: number }): Act
export function walk(query: string, options?: { from?: number; to?: number; size?: number; beat?: number; rest?: number; high?: number; step?: number; happy?: boolean; x?: number; last?: number }): Act
/** The screen gives `hub` and one `moon` for each place, and `setObjects` gives one habit name or null for each place. */
export function dial(options?: { size?: number; thing?: number; props?: (HabitName | null)[] }): Act
export function center(options?: { query?: string; size?: number; happy?: number; looks?: Look[] }): Act
export function home(options?: { size?: number }): Act
export function things(query: string, names: HabitName[], options?: { size?: number; stand?: string; x?: number }): Act
export function system(sky: string, options?: Record<string, number | boolean>): Act
export interface Face { happy?: number; blink?: number; wide?: number }
export function hello(sky: string, options?: { fx?: number; fy?: number; size?: number; looks?: Look[]; face?: Face }): Act
export function line(sky: string, options?: { fy?: number; props?: HabitName[]; size?: number; thing?: number; gap?: number }): Act
export function lift(sky: string, options?: { fy?: number; name?: HabitName; size?: number; thing?: number }): Act
export function beside(sky: string, options?: Record<string, unknown>): Act
export function alarm(sky: string, options?: { fy?: number; size?: number; thing?: number }): Act
export function mail(sky: string, options?: { fy?: number; size?: number; way?: 'in' | 'out' }): Act
export function present(sky: string, options?: { fy?: number; size?: number; box?: number; calm?: boolean }): Act
export function cup(sky: string, options?: { fy?: number; size?: number; tall?: number; party?: boolean }): Act
export function frost(sky: string, options?: { fy?: number; size?: number; block?: number; thaw?: boolean }): Act
export function chain(sky: string, options?: { fy?: number; size?: number; state?: 'join' | 'cut' | 'on-the-way' }): Act
export function nap(sky: string, options?: { fy?: number; size?: number }): Act
export function busy(sky: string, options?: { fy?: number; size?: number; looks?: Look[] }): Act
export function tumble(sky: string, options?: { fy?: number; size?: number }): Act
export function search(sky: string, options?: { fy?: number; size?: number }): Act
export function sorry(sky: string, options?: { fy?: number; size?: number }): Act
export function split(sky: string, options?: { fy?: number; size?: number; scale?: number }): Act
export function flag(seat: string, options?: { x?: number; size?: number; n?: number; high?: number; side?: number }): Act
export function stairs(query: string, options?: { now?: number; size?: number; high?: number }): Act
export function done(sky: string, options?: { fy?: number; size?: number }): Act
export function tiles(query: string, names: HabitName[], options?: { size?: number; thing?: number; fy?: number; half?: number }): Act
export function device(sky: string, options?: { fy?: number; size?: number; what?: 'laptop' | 'phone' }): Act
export function goalFlag(sky: string, options?: Record<string, unknown>): Act
export function thing(query: string, name: HabitName, options?: { fx?: number; fy?: number; size?: number; yaw?: number; n?: number; drop?: number }): Act
export function both(...acts: Act[]): Act
export function frozen(act: Act, t?: number): Act
export const acts: {
  perch: typeof perch
  guide: typeof guide
  prize: typeof prize
  onTitle: typeof onTitle
  walk: typeof walk
  dial: typeof dial
  center: typeof center
  home: typeof home
  things: typeof things
  system: typeof system
  hello: typeof hello
  line: typeof line
  lift: typeof lift
  beside: typeof beside
  alarm: typeof alarm
  mail: typeof mail
  present: typeof present
  cup: typeof cup
  frost: typeof frost
  chain: typeof chain
  nap: typeof nap
  busy: typeof busy
  tumble: typeof tumble
  search: typeof search
  sorry: typeof sorry
  split: typeof split
  flag: typeof flag
  stairs: typeof stairs
  done: typeof done
  tiles: typeof tiles
  device: typeof device
  goalFlag: typeof goalFlag
  thing: typeof thing
  both: typeof both
  frozen: typeof frozen
}

/** The spec of the kit contract (`SceneSpec` of `@orbit/shared/contracts/kit`). `options.target` is the first name that the act stands on. */
export interface SceneSpec {
  act: string
  options?: Readonly<Record<string, unknown>>
}
export function actOf(spec: SceneSpec | Act): Act
