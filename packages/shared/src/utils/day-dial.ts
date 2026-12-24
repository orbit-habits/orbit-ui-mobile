/** The geometry of the day: the habits stand on a ring round Orbit, and the habit in front is at the height of Orbit. */

export type DialLayout = 'phone' | 'small' | 'wide'

interface DialRing {
  radius: number
  x: number
  steps: readonly [near: number, far: number, close: number]
}

const PHONE_RADIUS = 420
const RINGS: Readonly<Record<DialLayout, DialRing>> = {
  phone: { radius: PHONE_RADIUS, x: 116 - PHONE_RADIUS, steps: [96, 66, 54] },
  small: { radius: PHONE_RADIUS, x: 116 - PHONE_RADIUS, steps: [84, 54, 46] },
  wide: { radius: 262, x: 372, steps: [104, 66, 54] },
}
/** The sub-habits stand on an inner orbit, this far inside the one of the day. */
export const DIAL_INNER = 40
const TOP_WITH_OPEN_PARTS = -170

export interface DialPlace { x: number; y: number; hidden: boolean }

export function dialRing(layout: DialLayout): DialRing {
  return RINGS[layout]
}

const across = (y: number, { radius, x }: DialRing) => x + Math.sqrt(radius * radius - Math.min(y * y, radius * radius))

/** The place of each habit when the one at `front` is in front. `parts` says which ones are open sub-habits. */
export function dialPlaces(parts: readonly boolean[], front: number, layout: DialLayout): DialPlace[] {
  const ring = RINGS[layout]
  const [near, far, close] = ring.steps
  const tight = layout === 'small' && parts.includes(true)
  const at = (y: number): DialPlace => ({
    x: Math.round(across(y, ring) * 10) / 10,
    y,
    hidden: layout === 'wide' ? Math.abs(y) > ring.radius + 6 : across(y, ring) < 16 || (tight && y < TOP_WITH_OPEN_PARTS),
  })
  const places = parts.map(() => at(0))
  for (const step of [1, -1]) {
    let y = 0
    for (let index = front + step; index >= 0 && index < parts.length; index += step) {
      y += index === front + step ? near : parts[index] && parts[index - step] ? close : far
      places[index] = at(step * y)
    }
  }
  return places
}

/**
 * How far the ring moves so that the day stands in the middle of its place: few habits before the one in front lift it.
 * The first steps of an account come after the habits, and only on the device. They do not count, so that the habits stay where they were.
 */
export function dialLift(places: readonly DialPlace[], layout: DialLayout, steps: readonly boolean[] = [], front = 0): number {
  if (layout === 'wide') return 0
  const seen = places.filter((place, index) => !place.hidden && (steps[front] || !steps[index]))
  if (seen.length === 0) return 0
  return Math.round(Math.max(-60, Math.min(layout === 'small' ? 60 : 104, (seen[0]!.y + seen.at(-1)!.y) / 2)))
}

/** The path of the ring of the day, round the point 0,0 at the height of Orbit. */
export function dialRingPath(layout: DialLayout): string {
  const ring = RINGS[layout]
  const end = Math.round(ring.radius * 0.86)
  const x = Math.round(across(end, ring))
  if (layout === 'wide') return `M${ring.x} ${-ring.radius}A${ring.radius} ${ring.radius} 0 1 1 ${ring.x} ${ring.radius}A${ring.radius} ${ring.radius} 0 1 1 ${ring.x} ${-ring.radius}`
  return `M${x} ${-end}A${ring.radius} ${ring.radius} 0 0 1 ${x} ${end}`
}

/** The inner orbits: each one leaves its habit and goes through its open sub-habits. */
export function dialInnerPath(parts: readonly boolean[], places: readonly DialPlace[], front: number, layout: DialLayout): string {
  const { radius } = RINGS[layout]
  const paths: string[] = []
  for (let index = 1; index < parts.length; index += 1) {
    if (!parts[index] || parts[index - 1]) continue
    let last = index
    while (parts[last + 1]) last += 1
    const seen = places.slice(index, last + 1).filter((place) => !place.hidden)
    if (seen.length === 0) continue
    const [first, end, home] = [seen[0]!, seen.at(-1)!, places[index - 1]!]
    const from = home.y + (index - 1 === front ? 34 : 18)
    const inner = first.x + DIAL_INNER
    const start = home.hidden
      ? `M${inner} ${first.y}`
      : `M${home.x + 6} ${from}C${home.x + 12} ${from + (first.y - from) * 0.5} ${inner} ${from + (first.y - from) * 0.3} ${inner} ${first.y}`
    paths.push(`${start}A${radius} ${radius} 0 0 1 ${end.x + DIAL_INNER} ${end.y}`)
  }
  return paths.join('')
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
