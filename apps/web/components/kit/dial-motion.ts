'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { DIAL_COAST_SECONDS, DIAL_REACH, dialAcross, dialEdges, dialFit, dialInset, dialLift, dialPlaces, dialSeen, dialTight, type DialDepths, type DialLayout, type DialPlace, type DialRing, type DialSpan } from '@orbit/shared/utils'
import { WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { observeResize } from '@/lib/shared-resize-observer'

const DRAG_STEP = 46
const WHEEL_STEP = 46
const TAP = 8
const VELOCITY_WINDOW_MS = 100
const WHEEL_IDLE = 140
const JUMP = 4
const FOLLOW = { omega: 30, zeta: 1 }
const SETTLE = { omega: 13, zeta: 0.8 }
const SUBSTEP = 1 / 240
const NO_RING_EDGE = [Infinity, Infinity] as const

/** What the motion needs to know about the day. The habits that are not in `span` are not drawn. */
export interface DialView {
  count: number
  index: number
  layout: DialLayout
  ring: DialRing
  span: DialSpan
  depthOf: DialDepths
  extraOf: (index: number) => number
  isStep: (index: number) => boolean
  onTurn: (index: number) => void
  /** The day stopped turning, with no finger or mouse on it. */
  onSettle?: () => void
}

interface Seat { places: DialPlace[]; lift: number; extra: number }

interface Drag {
  x: number
  y: number
  from: number
  moved: boolean
  samples: { time: number; position: number }[]
}

function releaseSpeed({ samples }: Drag, time: number) {
  const first = samples[0]!
  const last = samples.at(-1)!
  if (time - last.time >= VELOCITY_WINDOW_MS || last.time <= first.time) return 0
  return (last.position - first.position) * 1000 / (time - first.time)
}

interface Motion {
  pos: number
  vel: number
  goal: number
  shown: number
  live: boolean
  frame: number
  idle: number
  dragged: boolean
  drag: Drag | null
  seats: Map<number, Seat>
  edges: readonly [number, number]
  height: number
  moons: HTMLElement | null
  rings: HTMLElement[]
}

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function seatAt(view: DialView, { seats, height }: Motion, front: number): Seat {
  let seat = seats.get(front)
  if (!seat) {
    const extra = view.extraOf(front)
    const places = dialPlaces(view.depthOf, front, view.layout, view.span, view.ring, extra)
    seat = { places, lift: dialLift(places, view.layout, view.isStep, front, view.span.from, height || undefined, extra), extra }
    seats.set(front, seat)
  }
  return seat
}

function paint(motion: Motion, view: DialView) {
  // WHY: With no height yet, every place reads as past the end of the ring and each habit would be written at opacity 0. The seats of the server markup stay until the first resize callback, which comes before the paint: https://github.com/orbit-habits/orbit-tickets/issues/3156
  if (!motion.moons || view.count === 0 || motion.height === 0) return
  const pos = clamp(motion.pos, 0, view.count - 1)
  const from = Math.floor(pos)
  const part = pos - from
  const a = seatAt(view, motion, from)
  const b = part > 0 ? seatAt(view, motion, Math.min(from + 1, view.count - 1)) : a
  const lift = a.lift + (b.lift - a.lift) * part
  const extra = a.extra + (b.extra - a.extra) * part
  const edges = [motion.edges[0] + extra, motion.edges[1] + extra] as const
  const windowEdges = dialFit(NO_RING_EDGE, view.layout, motion.height, lift)
  for (let k = 0; k < motion.moons.children.length; k += 1) {
    const moon = motion.moons.children[k] as HTMLElement
    const start = a.places[k]
    const end = b.places[k]
    if (!start || !end) continue
    const y = start.y + (end.y - start.y) * part
    const across = dialAcross(y, view.layout, view.ring) + dialInset(view.depthOf(view.span.from + k), view.layout)
    moon.style.transform = `translateY(${(y - lift).toFixed(2)}px)`
    moon.style.opacity = Math.min(dialSeen(y, edges, view.layout), dialSeen(y, windowEdges, view.layout, extra)).toFixed(3)
    ;(moon.firstElementChild as HTMLElement).style.transform = `translateX(${across.toFixed(2)}px)`
  }
  for (const ring of motion.rings) ring.style.transform = `translateY(${(-lift).toFixed(2)}px)`
}

function integrate(motion: Motion, seconds: number) {
  const { omega, zeta } = motion.live ? FOLLOW : SETTLE
  for (let left = seconds; left > 0; left -= SUBSTEP) {
    const dt = Math.min(SUBSTEP, left)
    motion.vel += (omega * omega * (motion.goal - motion.pos) - 2 * zeta * omega * motion.vel) * dt
    motion.pos += motion.vel * dt
  }
}

/** The dial places the front habit itself, so focus must not scroll to its position during a turn. */
export function focusDialFront(dial: ParentNode | null | undefined) {
  const front = dial?.querySelector<HTMLElement>('.k-moon[data-front] [data-dial-open]')
  front?.focus({ preventScroll: true })
  return front !== null && front !== undefined
}

/**
 * The turn of the day. One number, `pos`, moves with a spring, a drag, a wheel or a key, and each frame writes the
 * transform and the opacity of the few habits that are drawn from it. No frame renders React.
 */
export function useDialMotion(view: DialView) {
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef(view)
  const motion = useRef<Motion>({
    pos: view.index, vel: 0, goal: view.index, shown: view.index, live: false, frame: 0, idle: 0, dragged: false, drag: null,
    seats: new Map(), edges: [0, 0], height: 0, moons: null, rings: [],
  })

  const draw = useCallback(() => paint(motion.current, latest.current), [])

  const run = useCallback(() => {
    const m = motion.current
    if (m.frame) return
    let last = performance.now()
    const tick = (now: number) => {
      integrate(m, Math.min(0.05, (now - last) / 1000))
      last = now
      const settled = Math.abs(m.goal - m.pos) < 0.0005 && Math.abs(m.vel) < 0.005
      if (settled) { m.pos = m.goal; m.vel = 0; m.frame = 0 } else m.frame = requestAnimationFrame(tick)
      draw()
      if (settled && !m.drag) latest.current.onSettle?.()
    }
    m.frame = requestAnimationFrame(tick)
  }, [draw])

  const aim = useCallback((goal: number, speed = 0) => {
    const m = motion.current
    m.goal = clamp(goal, 0, latest.current.count - 1)
    if (speed) m.vel = speed
    else if (Math.abs(m.goal - m.pos) > JUMP) { m.pos = m.goal - Math.sign(m.goal - m.pos) * JUMP; m.vel = 0 }
    const next = Math.round(m.goal)
    if (next !== m.shown) { m.shown = next; flushSync(() => latest.current.onTurn(next)) }
    if (still()) { m.pos = m.goal; m.vel = 0; draw(); if (!m.drag) latest.current.onSettle?.() } else run()
  }, [draw, run])

  useLayoutEffect(() => {
    latest.current = view
    const m = motion.current
    m.seats.clear()
    m.edges = dialEdges(view.layout, dialTight(view.depthOf, view.layout, view.span), view.ring)
    m.moons = root.current?.querySelector<HTMLElement>('.k-moons') ?? null
    m.rings = Array.from(root.current?.querySelectorAll<HTMLElement>('.k-way, .k-hub') ?? [])
    draw()
  })

  useLayoutEffect(() => {
    const element = root.current!
    return observeResize(element, () => { motion.current.height = element.offsetHeight; motion.current.seats.clear(); draw() })
  }, [draw])

  useEffect(() => {
    const m = motion.current
    m.shown = view.index
    if (Math.round(m.goal) !== view.index || m.goal > view.count - 1) aim(view.index)
  }, [view.index, view.count, aim])

  useEffect(() => {
    const element = root.current!
    const m = motion.current
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      m.live = true
      aim(m.goal + clamp(pixels / WHEEL_STEP, -1, 1))
      window.clearTimeout(m.idle)
      m.idle = window.setTimeout(() => { m.live = false; aim(Math.round(m.goal)) }, WHEEL_IDLE)
    }
    // WHY: the wheel turns the day and must not scroll the page. A React wheel listener is passive. https://github.com/facebook/react/issues/14856
    // eslint-disable-next-line local/no-scroll-listener-motion -- a wheel step is an input, like an arrow key, and the frame loop drives the motion
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => { element.removeEventListener('wheel', onWheel); window.clearTimeout(m.idle); cancelAnimationFrame(m.frame); m.frame = 0 }
  }, [aim])

  const release = (event: PointerEvent) => {
    const m = motion.current
    const drag = m.drag
    m.drag = null
    if (!drag) return
    m.live = false
    if (!drag.moved && m.pos === m.shown) return
    // WHY: the spring must start inside the mounted span even on a very fast flick. https://github.com/orbit-habits/orbit-tickets/issues/3169
    const limit = (DIAL_REACH - 1) / DIAL_COAST_SECONDS
    const speed = drag.moved && event.type === 'pointerup' ? clamp(releaseSpeed(drag, event.timeStamp), -limit, limit) : 0
    aim(Math.round(m.pos + speed * DIAL_COAST_SECONDS), speed)
    // WHY: the click of the same press comes after its pointerup, and the next key must open the habit. https://www.w3.org/TR/pointerevents3/#click-auxclick-and-contextmenu-events
    window.setTimeout(() => { m.dragged = false }, 0)
  }
  const turn = (event: PointerEvent<HTMLDivElement>) => {
    const m = motion.current
    const start = m.drag
    if (!start) return
    if (event.pointerType === 'mouse' && event.buttons === 0) { release(event); return }
    const distance = event.clientY - start.y
    if (!start.moved && event.pointerType === 'touch' && Math.abs(event.clientX - start.x) > Math.max(TAP, Math.abs(distance)) && window.innerWidth < WIDE_DESKTOP_BREAKPOINT) {
      release(event)
      return
    }
    if (!start.moved && Math.abs(distance) < TAP) return
    if (!start.moved) { start.moved = true; m.dragged = true; m.live = true; event.currentTarget.setPointerCapture(event.pointerId) }
    m.pos = clamp(start.from - distance / DRAG_STEP, 0, latest.current.count - 1)
    const samples = start.samples
    samples.push({ time: event.timeStamp, position: m.pos })
    while (samples.length > 2 && event.timeStamp - samples[1]!.time >= VELOCITY_WINDOW_MS) samples.shift()
    aim(m.pos)
    draw()
  }

  return {
    root,
    dragged: () => motion.current.dragged,
    aim,
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        if (event.button !== 0) return
        const m = motion.current
        window.clearTimeout(m.idle)
        cancelAnimationFrame(m.frame)
        m.frame = 0
        m.vel = 0
        m.live = false
        m.goal = m.pos
        m.drag = { x: event.clientX, y: event.clientY, from: m.pos, moved: false, samples: [{ time: event.timeStamp, position: m.pos }] }
        m.dragged = false
      },
      onPointerMove: turn,
      onPointerUp: release,
      onPointerCancel: release,
      onKeyDown: (event: KeyboardEvent) => {
        const count = latest.current.count
        const step = { ArrowDown: 1, ArrowUp: -1, Home: -count, End: count }[event.key]
        if (step === undefined) return
        event.preventDefault()
        aim(Math.round(motion.current.goal) + step)
        // WHY: the dial brings the habit in front into view at the seat where it stops, and a focus scroll would follow the seat that it passes. https://developer.mozilla.org/docs/Web/API/HTMLElement/focus#preventscroll
        requestAnimationFrame(() => focusDialFront(root.current))
      },
    },
  }
}
