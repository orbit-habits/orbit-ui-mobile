import { titleLineRatio } from './title-fit'

/** The geometry of the day: the habits stand on a ring round Orbit, and the habit in front is at the height of Orbit. */

export type DialLayout = 'phone' | 'small' | 'tall' | 'wide'

export interface DialRing {
  radius: number
  x: number
  steps: readonly [near: number, far: number, close: number]
}

const PHONE_RADIUS = 420
const RINGS: Readonly<Record<DialLayout, DialRing>> = {
  phone: { radius: PHONE_RADIUS, x: 116 - PHONE_RADIUS, steps: [96, 66, 54] },
  tall: { radius: 900, x: 116 - 900, steps: [96, 66, 54] },
  small: { radius: PHONE_RADIUS, x: 116 - PHONE_RADIUS, steps: [92, 54, 46] },
  wide: { radius: 262, x: 372, steps: [104, 66, 54] },
}
const LEVELS: Readonly<Record<DialLayout, readonly number[]>> = {
  phone: [0, 34, 58, 76, 88],
  small: [0, 28, 48, 63, 75],
  tall: [0, 34, 58, 76, 88],
  wide: [0, 40, 80, 116, 148],
}
const TOP_ROOM = 170

export interface DialPlace { x: number; y: number; hidden: boolean }

/** How many habits the one at `index` stands inside. */
export type DialDepths = (index: number) => number

/** The distance between the orbit of this level and the ring of the day. */
export function dialInset(depth: number, layout: DialLayout): number {
  const levels = LEVELS[layout]
  return levels[Math.min(depth, levels.length - 1)]!
}

const TITLE_LEAST = 16
const LOOSER = 0.01

const SPACE = titleLineRatio(' ') + LOOSER

/** The least width per pixel of type that fits the words on at most two lines. The native and web layouts choose the actual break. */
export function dialWordRatio(title: string): number {
  const widths = title.trim().split(/\s+/).map((word) => titleLineRatio(word) + [...word].length * LOOSER)
  let second = widths.reduce((sum, width) => sum + width + SPACE, -SPACE)
  let first = 0
  let best = second
  for (const width of widths) {
    first += width
    second -= width + SPACE
    best = Math.min(best, Math.max(first, second))
    if (first >= second) break
    first += SPACE
  }
  return Math.round(Math.max(0.1, best) * 1000) / 1000
}

/** The largest size that fits the name in front, down to the minimum before an ellipsis. */
export function dialTitleSize(title: string, size: number, room: number): number {
  return Math.max(TITLE_LEAST, Math.min(size, Math.floor(room / dialWordRatio(title))))
}

/** The habits that stand on the ring: the one in front and this many on each side. The others are not drawn. */
export const DIAL_REACH = 9
/** Seconds of travel at the release speed used to choose the nearest habit. */
export const DIAL_COAST_SECONDS = 0.22
const SEEN_BAND: Readonly<Record<DialLayout, number>> = { phone: 16, small: 16, tall: 16, wide: 6 }
const RING_ROOM = 8
const RING_LEAST = 150
const RING_END = 12
const SIDE_GAP = 16

export interface DialSpan { from: number; to: number }

/** The ring for a dial of this `height`. In a window the whole ring shows, so a low window has a smaller one. On a phone the ring is an arc that leaves the side of the screen. */
export function dialRing(layout: DialLayout, height = 0): DialRing {
  const ring = RINGS[layout]
  if (layout !== 'wide' || height <= 0) return ring
  return { ...ring, radius: Math.max(RING_LEAST, Math.min(ring.radius, Math.floor(height / 2 - RING_ROOM))) }
}

/** How far from the top of a dial of this `height` Orbit stands. A ring that needs all the height stands in the middle of it. */
export function dialMiddle(layout: DialLayout, height: number): number {
  const middle = height * DIAL_CENTER[layout]
  return layout === 'wide' ? Math.max(middle, dialRing(layout, height).radius + RING_ROOM) : middle
}

/** The habits that are drawn when the one at `front` is in front. */
export function dialSpan(count: number, front: number): DialSpan {
  return { from: Math.max(0, front - DIAL_REACH), to: Math.min(count - 1, front + DIAL_REACH) }
}

function dialEnd(layout: DialLayout, ring: DialRing): number {
  if (layout === 'wide') return ring.radius - RING_END
  return Math.sqrt(Math.max(0, ring.radius ** 2 - (SIDE_GAP - ring.x) ** 2))
}

/** How far above and below Orbit a habit stands in the light. `tight` is a small screen with open sub-habits, which keep the top free. */
export function dialEdges(layout: DialLayout, tight: boolean, ring = RINGS[layout], titleExtra = 0): readonly [above: number, below: number] {
  const end = dialEnd(layout, ring)
  return [(tight ? TOP_ROOM : end) + titleExtra, end + titleExtra]
}

/** The share of the height of the dial where Orbit stands. */
export const DIAL_CENTER: Readonly<Record<DialLayout, number>> = { phone: 0.46, small: 0.46, tall: 0.46, wide: 0.45 }
/** A habit is out of the light when its middle is this far from the top or the bottom of the dial, so that no habit is cut. */
export const DIAL_MARGIN = 14

/** The edges of the light for a dial of this `height` when the ring is lifted by `lift`: the ring end or the room, whichever is nearer. */
export function dialFit([above, below]: readonly [number, number], layout: DialLayout, height: number, lift: number): readonly [number, number] {
  const middle = dialMiddle(layout, height)
  return [Math.min(above, middle - lift - DIAL_MARGIN), Math.min(below, height - middle + lift - DIAL_MARGIN)]
}

/** How much a habit shows at height `y`: 1 inside the ring, 0 past its end. A low window can use a shorter fade band. */
export function dialSeen(y: number, [above, below]: readonly [number, number], layout: DialLayout = 'phone', fadeRoom = 0): number {
  const band = Math.max(2, SEEN_BAND[layout] - fadeRoom)
  return Math.max(0, Math.min(1, (y + above) / band, (below - y) / band))
}

const across = (y: number, { radius, x }: DialRing) => x + Math.sqrt(radius * radius - Math.min(y * y, radius * radius))

/** The distance from the left edge where a habit of the day at the height `y` stands. */
export function dialAcross(y: number, layout: DialLayout, ring = RINGS[layout]): number {
  return across(y, ring)
}

/** Whether a small screen has open sub-habits among the habits that are drawn. */
export function dialTight(depthOf: DialDepths, layout: DialLayout, { from, to }: DialSpan): boolean {
  for (let index = from; layout === 'small' && index <= to; index += 1) if (depthOf(index) > 0) return true
  return false
}

/**
 * The place of each drawn habit when the one at `front` is in front, from `span.from` to `span.to`.
 * The open sub-habits of one habit stand close together, and the habit after them has more room, so that the end of a group shows.
 * The cost follows the span and never the length of the day.
 */
export function dialPlaces(depthOf: DialDepths, front: number, layout: DialLayout, span: DialSpan, ring = RINGS[layout], titleExtra = 0): DialPlace[] {
  const [near, far, close] = ring.steps
  const edges = dialEdges(layout, dialTight(depthOf, layout, span), ring, titleExtra)
  const inGroup = (above: number) => depthOf(above) > 0 && depthOf(above + 1) >= depthOf(above)
  const at = (y: number): DialPlace => ({ x: Math.round(across(y, ring) * 10) / 10, y, hidden: dialSeen(y, edges, layout) === 0 })
  const places: DialPlace[] = []
  if (front >= span.from && front <= span.to) places[front - span.from] = at(0)
  for (const step of [1, -1]) {
    let y = 0
    for (let index = front + step; index >= span.from && index <= span.to; index += step) {
      y += index === front + step ? near + titleExtra : inGroup(Math.min(index, index - step)) ? close : far
      places[index - span.from] = at(step * y)
    }
  }
  return places
}

/** How far the habit in front reaches above and below its middle: a name of two lines, its facts, its check and the row of its actions. */
export const DIAL_FRONT_ROOM = 69

/**
 * The least height of the dial: the habit in front at the height of Orbit, with one habit in full light above it and one below it.
 * A window with less room scrolls the page, so that the habit in front never leaves the dial. https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
 */
export function dialLeast(layout: DialLayout): number {
  if (layout === 'wide') return 2 * (RING_LEAST + RING_ROOM)
  const room = DIAL_MARGIN + SEEN_BAND[layout] + RINGS[layout].steps[0]
  return Math.ceil(Math.max(room / DIAL_CENTER[layout], room / (1 - DIAL_CENTER[layout])))
}

/**
 * How far the ring moves so that the day stands in the middle of its place: few habits before the one in front lift it.
 * The first steps of an account come after the habits, and only on the device. They do not count, so that the habits stay where they were.
 * In a dial of a short `height` the ring goes up only as far as the habit above the one in front stays in the light, and the habit in front stays whole inside the dial.
 * `places` start at the habit `from`.
 */
export function dialLift(places: readonly DialPlace[], layout: DialLayout, isStep: (index: number) => boolean = () => false, front = 0, from = 0, height = Infinity, titleExtra = 0): number {
  if (layout === 'wide') return 0
  const seen = places.filter((place, index) => !place.hidden && (isStep(front) || !isStep(from + index)))
  if (seen.length === 0) return 0
  const oneLineY = ({ y }: DialPlace) => y - Math.sign(y) * titleExtra
  const middle = height * DIAL_CENTER[layout]
  const above = places[front - from - 1]
  const up = Math.min(middle - DIAL_FRONT_ROOM, above ? middle - DIAL_MARGIN - SEEN_BAND[layout] + oneLineY(above) : Infinity)
  const down = height * (1 - DIAL_CENTER[layout]) - DIAL_FRONT_ROOM
  const lift = Math.max(-60, Math.min(layout === 'small' ? 60 : 104, Math.floor(up), (oneLineY(seen[0]!) + oneLineY(seen.at(-1)!)) / 2))
  return Math.round(Math.max(lift, -Math.floor(down)))
}

/** Where a drawn habit stands before the first frame of the script: its height, its distance from the left edge and how much it shows. */
export interface DialSeat { y: number; across: number; seen: number }

/** The seats of the first paint, before the screen is measured. The dial moves nothing when its script takes over. */
export function dialSeats(depthOf: DialDepths, isStep: (index: number) => boolean, front: number, layout: DialLayout, span: DialSpan): DialSeat[] {
  const places = dialPlaces(depthOf, front, layout, span)
  const lift = dialLift(places, layout, isStep, front, span.from)
  const edges = dialEdges(layout, dialTight(depthOf, layout, span))
  return places.map(({ y }, at) => ({
    y: y - lift,
    across: Math.round((dialAcross(y, layout) + dialInset(depthOf(span.from + at), layout)) * 100) / 100,
    seen: Math.round(dialSeen(y, edges, layout) * 1000) / 1000,
  }))
}

/** The path of the ring of the day, round the point 0,0 at the height of Orbit. */
export function dialRingPath(layout: DialLayout, ring = RINGS[layout]): string {
  const end = Math.round(ring.radius * 0.86)
  const x = Math.round(across(end, ring))
  if (layout === 'wide') return `M${ring.x} ${-ring.radius}A${ring.radius} ${ring.radius} 0 1 1 ${ring.x} ${ring.radius}A${ring.radius} ${ring.radius} 0 1 1 ${ring.x} ${-ring.radius}`
  return `M${x} ${-end}A${ring.radius} ${ring.radius} 0 0 1 ${x} ${end}`
}

/** The open sub-habits of the habit at `home`. `first` and `last` are the ends of its own level, and a deeper group can stand between them. */
export interface DialGroup { home: number; first: number; last: number; depth: number }

/** The groups that touch the drawn habits. It reads past the span only to the ends of the habit of the day that is open there. */
export function dialGroups(depthOf: DialDepths, count: number, { from, to }: DialSpan): DialGroup[] {
  let [start, end] = [from, to]
  while (start > 0 && depthOf(start) > 0) start -= 1
  while (end < count - 1 && depthOf(end + 1) > 0) end += 1
  const groups: DialGroup[] = []
  const open = new Map<number, DialGroup>()
  for (let index = start; index <= end; index += 1) {
    const depth = depthOf(index)
    for (const level of [...open.keys()]) if (level > depth) open.delete(level)
    if (depth === 0) continue
    let group = open.get(depth)
    if (!group) {
      group = { home: index - 1, first: index, last: index, depth }
      open.set(depth, group)
      groups.push(group)
    }
    group.last = index
  }
  return groups.filter((group) => group.home <= to && group.last >= from)
}

/** How far below the middle of a habit the line to its sub-habits starts: past the small point of a sub-habit, or past the object. */
export const dialLeave = (depth: number) => (depth > 0 ? 11 : 18)
export const DIAL_LEAVE_FRONT = 34

/** The orbit of each open group: it leaves its habit and goes through the sub-habits of that habit, also past a deeper group. `places` start at the habit `span.from`. */
export function dialInnerPath(depthOf: DialDepths, count: number, places: readonly DialPlace[], front: number, layout: DialLayout, span: DialSpan, ring = RINGS[layout], titleExtra = 0): string {
  const [above, below] = dialEdges(layout, dialTight(depthOf, layout, span), ring, titleExtra)
  const heightOf = (index: number) => (index < span.from ? -Infinity : places[index - span.from]?.y ?? Infinity)
  return dialGroups(depthOf, count, span).map(({ home, first, last, depth }) => {
    const [start, end] = [Math.max(heightOf(first), -above), Math.min(heightOf(last), below)]
    if (start > end) return ''
    const inset = dialInset(depth, layout)
    const place = (y: number) => `${Math.round((across(y, ring) + inset) * 10) / 10} ${y}`
    const y = heightOf(home)
    const from = y + (home === front ? DIAL_LEAVE_FRONT : dialLeave(depth - 1))
    const out = across(y, ring) + dialInset(depth - 1, layout)
    const inner = across(start, ring) + inset
    const leaves = y >= -above && from < start
    const line = leaves ? `M${out + 6} ${from}C${out + 12} ${from + (start - from) * 0.5} ${inner} ${from + (start - from) * 0.3} ${place(start)}` : `M${place(start)}`
    return `${line}A${ring.radius} ${ring.radius} 0 0 1 ${place(end)}`
  }).join('')
}

export interface DialItem { id: string; done: boolean; depth?: number }

const isPart = (item: DialItem | undefined) => (item?.depth ?? 0) > 0

function nextPart(items: readonly DialItem[], checked: number): string | null {
  let [first, end] = [checked, checked]
  while (isPart(items[first - 1])) first -= 1
  while (isPart(items[end + 1])) end += 1
  const parts = items.slice(first, end + 1)
  const place = checked - first
  const open = [...parts.slice(place + 1), ...parts.slice(0, place + 1)].find((item) => !item.done)
  return (open ?? items[first - 1])?.id ?? null
}

/**
 * The habit that comes to the front after a check: the next open one, round the day. After the last sub-habit its
 * habit comes back, and a sub-habit of a done habit never comes to the front. `null` when the day is complete.
 */
export function nextInDial(items: readonly DialItem[], checked: number): string | null {
  if (isPart(items[checked])) return nextPart(items, checked)
  let homeDone = false
  const waiting = items.map((item, index) => {
    if (!isPart(item)) homeDone = item.done
    return { id: item.id, index, open: !item.done && !(isPart(item) && homeDone) }
  }).filter((item) => item.open)
  return (waiting.find((item) => item.index > checked) ?? waiting[0])?.id ?? null
}
