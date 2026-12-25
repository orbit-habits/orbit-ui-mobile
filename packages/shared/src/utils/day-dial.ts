/** The geometry of the day: the habits stand on a ring round Orbit, and the habit in front is at the height of Orbit. */

export type DialLayout = 'phone' | 'small' | 'wide'

export interface DialRing {
  radius: number
  x: number
  steps: readonly [near: number, far: number, close: number]
}

const PHONE_RADIUS = 420
const RINGS: Readonly<Record<DialLayout, DialRing>> = {
  phone: { radius: PHONE_RADIUS, x: 116 - PHONE_RADIUS, steps: [96, 66, 54] },
  small: { radius: PHONE_RADIUS, x: 116 - PHONE_RADIUS, steps: [92, 54, 46] },
  wide: { radius: 262, x: 372, steps: [104, 66, 54] },
}
/** The sub-habits stand on an inner orbit, this far inside the one of the day. */
export const DIAL_INNER = 40
const TOP_ROOM = 170

export interface DialPlace { x: number; y: number; hidden: boolean }

/** The habits that stand on the ring: the one in front and this many on each side. The others are not drawn. */
export const DIAL_REACH = 9
const SEEN_BAND: Readonly<Record<DialLayout, number>> = { phone: 16, small: 16, wide: 6 }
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
export function dialEdges(layout: DialLayout, tight: boolean, ring = RINGS[layout]): readonly [above: number, below: number] {
  const end = dialEnd(layout, ring)
  return [tight ? TOP_ROOM : end, end]
}

/** The share of the height of the dial where Orbit stands. */
export const DIAL_CENTER: Readonly<Record<DialLayout, number>> = { phone: 0.46, small: 0.46, wide: 0.45 }
/** A habit is out of the light when its middle is this far from the top or the bottom of the dial, so that no habit is cut. */
export const DIAL_MARGIN = 14

/** The edges of the light for a dial of this `height` when the ring is lifted by `lift`: the ring end or the room, whichever is nearer. */
export function dialFit([above, below]: readonly [number, number], layout: DialLayout, height: number, lift: number): readonly [number, number] {
  const middle = dialMiddle(layout, height)
  return [Math.min(above, middle - lift - DIAL_MARGIN), Math.min(below, height - middle + lift - DIAL_MARGIN)]
}

/** How much a habit shows at the height `y`: 1 inside the ring, 0 past its end. The same number serves a place and a place on the way. */
export function dialSeen(y: number, [above, below]: readonly [number, number], layout: DialLayout = 'phone'): number {
  const band = SEEN_BAND[layout]
  return Math.max(0, Math.min(1, (y + above) / band, (below - y) / band))
}

const across = (y: number, { radius, x }: DialRing) => x + Math.sqrt(radius * radius - Math.min(y * y, radius * radius))

/** The distance from the left edge where the habit at the height `y` stands. */
export function dialAcross(y: number, layout: DialLayout, ring = RINGS[layout]): number {
  return across(y, ring)
}

/** Whether a small screen has open sub-habits among the habits that are drawn. */
export function dialTight(isPart: (index: number) => boolean, layout: DialLayout, { from, to }: DialSpan): boolean {
  for (let index = from; layout === 'small' && index <= to; index += 1) if (isPart(index)) return true
  return false
}

/**
 * The place of each drawn habit when the one at `front` is in front, from `span.from` to `span.to`.
 * `isPart` says which ones are open sub-habits. The cost follows the span and never the length of the day.
 */
export function dialPlaces(isPart: (index: number) => boolean, front: number, layout: DialLayout, span: DialSpan, ring = RINGS[layout]): DialPlace[] {
  const [near, far, close] = ring.steps
  const edges = dialEdges(layout, dialTight(isPart, layout, span), ring)
  const at = (y: number): DialPlace => ({ x: Math.round(across(y, ring) * 10) / 10, y, hidden: dialSeen(y, edges, layout) === 0 })
  const places: DialPlace[] = []
  if (front >= span.from && front <= span.to) places[front - span.from] = at(0)
  for (const step of [1, -1]) {
    let y = 0
    for (let index = front + step; index >= span.from && index <= span.to; index += step) {
      y += index === front + step ? near : isPart(index) && isPart(index - step) ? close : far
      places[index - span.from] = at(step * y)
    }
  }
  return places
}

/**
 * How far the ring moves so that the day stands in the middle of its place: few habits before the one in front lift it.
 * The first steps of an account come after the habits, and only on the device. They do not count, so that the habits stay where they were.
 * In a dial of a short `height` the ring goes up only as far as the habit above the one in front stays in the light.
 * `places` start at the habit `from`.
 */
export function dialLift(places: readonly DialPlace[], layout: DialLayout, isStep: (index: number) => boolean = () => false, front = 0, from = 0, height = Infinity): number {
  if (layout === 'wide') return 0
  const seen = places.filter((place, index) => !place.hidden && (isStep(front) || !isStep(from + index)))
  if (seen.length === 0) return 0
  const above = places[front - from - 1]
  const free = above ? height * DIAL_CENTER[layout] - DIAL_MARGIN - SEEN_BAND[layout] + above.y : Infinity
  return Math.round(Math.max(-60, Math.min(layout === 'small' ? 60 : 104, Math.floor(free), (seen[0]!.y + seen.at(-1)!.y) / 2)))
}

/** Where a drawn habit stands before the first frame of the script: its height, its distance from the left edge and how much it shows. */
export interface DialSeat { y: number; across: number; seen: number }

/** The seats of the first paint, before the screen is measured. The dial moves nothing when its script takes over. */
export function dialSeats(isPart: (index: number) => boolean, isStep: (index: number) => boolean, front: number, layout: DialLayout, span: DialSpan): DialSeat[] {
  const places = dialPlaces(isPart, front, layout, span)
  const lift = dialLift(places, layout, isStep, front, span.from)
  const edges = dialEdges(layout, dialTight(isPart, layout, span))
  return places.map(({ y }, at) => ({
    y: y - lift,
    across: Math.round((dialAcross(y, layout) + (isPart(span.from + at) ? DIAL_INNER : 0)) * 100) / 100,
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

/** The inner orbits: each one leaves its habit and goes through its open sub-habits. `places` start at the habit `from`. */
export function dialInnerPath(isPart: (index: number) => boolean, places: readonly DialPlace[], front: number, layout: DialLayout, from = 0, { radius } = RINGS[layout]): string {
  const to = from + places.length - 1
  const paths: string[] = []
  for (let index = Math.max(from, 1); index <= to; index += 1) {
    if (!isPart(index) || (index > from && isPart(index - 1))) continue
    let last = index
    while (last < to && isPart(last + 1)) last += 1
    const seen = places.slice(index - from, last - from + 1).filter((place) => !place.hidden)
    if (seen.length === 0) continue
    const [first, end, home] = [seen[0]!, seen.at(-1)!, places[index - 1 - from]]
    const start = home === undefined || home.hidden ? `M${first.x + DIAL_INNER} ${first.y}` : innerStart(home, first, index - 1 === front)
    paths.push(`${start}A${radius} ${radius} 0 0 1 ${end.x + DIAL_INNER} ${end.y}`)
  }
  return paths.join('')
}

function innerStart(home: DialPlace, first: DialPlace, inFront: boolean): string {
  const from = home.y + (inFront ? 34 : 18)
  const inner = first.x + DIAL_INNER
  return `M${home.x + 6} ${from}C${home.x + 12} ${from + (first.y - from) * 0.5} ${inner} ${from + (first.y - from) * 0.3} ${inner} ${first.y}`
}

export interface DialItem { id: string; done: boolean; child?: boolean }

function nextPart(items: readonly DialItem[], checked: number): string | null {
  let [first, end] = [checked, checked]
  while (items[first - 1]?.child) first -= 1
  while (items[end + 1]?.child) end += 1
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
  if (items[checked]?.child) return nextPart(items, checked)
  let homeDone = false
  const waiting = items.map((item, index) => {
    if (!item.child) homeDone = item.done
    return { id: item.id, index, open: !item.done && !(item.child && homeDone) }
  }).filter((item) => item.open)
  return (waiting.find((item) => item.index > checked) ?? waiting[0])?.id ?? null
}
