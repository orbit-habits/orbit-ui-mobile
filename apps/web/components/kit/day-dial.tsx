'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from 'react'
import type { DayDialProps, DialHabit } from '@orbit/shared/contracts/kit'
import { dialInnerPath, dialInset, dialLift, dialWordRatio, dialMiddle, dialPlaces, dialRing, dialRingPath, dialSeats, dialSpan, type DialLayout } from '@orbit/shared/utils'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { afterPaint } from '@/lib/after-paint'
import { observeResize } from '@/lib/shared-resize-observer'
import { useDialMotion } from './dial-motion'
import { HabitCheck, PartDots } from './habit-check'
import { HabitMark } from './habit-mark'
import * as Menu from '@/components/ui/dropdown-menu'
import { useMenu } from '@/components/ui/dropdown-menu-context'
import { ListChecks } from '@/components/ui/icons'

function useDialLayout(): DialLayout {
  const wide = useViewportMatch('(min-width: 1024px)')
  const small = useViewportMatch('(max-width: 374px), (max-height: 700px)')
  if (wide) return 'wide'
  return small ? 'small' : 'phone'
}

function useRingRoom(root: RefObject<HTMLElement | null>, layout: DialLayout, setRoom: (height: number) => void) {
  useLayoutEffect(() => {
    const element = root.current
    if (!element || layout !== 'wide') { setRoom(0); return }
    return observeResize(element, () => setRoom(element.offsetHeight))
  }, [root, layout, setRoom])
}

/**
 * A window lower than the dial scrolls the page. The habit in front comes into view under the tabs when Today opens and each time the day stops
 * turning, at the seat where it stops. https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
 */
function useFrontInView(root: RefObject<HTMLElement | null>, liftOf: (height: number) => number) {
  const lift = useRef(liftOf)
  useLayoutEffect(() => { lift.current = liftOf })
  const [bring] = useState(() => () => { afterPaint(() => {
    const dial = root.current
    const scroller = dial?.closest('[data-shell-scroller]')
    const moon = dial?.querySelector<HTMLElement>('.k-moon[data-front]')
    const words = moon?.querySelector<HTMLElement>('.k-in')
    if (!dial || !scroller || !moon || !words) return
    const box = dial.getBoundingClientRect()
    const zoom = dial.offsetHeight > 0 ? box.height / dial.offsetHeight : 1
    const middle = box.top + (Number.parseFloat(getComputedStyle(moon).top) - lift.current(dial.offsetHeight)) * zoom
    const reach = Math.max(words.getBoundingClientRect().height, moon.querySelector(':scope > .k-check')?.getBoundingClientRect().height ?? 0) / 2
    const view = scroller.getBoundingClientRect()
    const top = Math.max(view.top, dial.closest('[data-screen]')?.querySelector(':scope > .k-top')?.getBoundingClientRect().bottom ?? view.top)
    const [over, under] = [middle - reach - top, middle + reach - view.bottom]
    const move = over < 0 ? Math.floor(over) : under > 0 ? Math.ceil(Math.min(under, over)) : 0
    if (move !== 0) scroller.scrollTop += move
  }) })
  useEffect(bring, [bring])
  return bring
}

const LAYOUTS = ['phone', 'small', 'wide'] as const satisfies readonly DialLayout[]

function firstSeats(habits: DayDialProps['habits'], index: number): ReadonlyMap<string, CSSProperties> {
  const span = dialSpan(habits.length, index)
  const seats = LAYOUTS.map((layout) => dialSeats((at) => habits[at]?.depth ?? 0, (at) => Boolean(habits[at]?.step), index, layout, span))
  return new Map(habits.slice(span.from, span.to + 1).map((habit, k) => [
    habit.id,
    Object.fromEntries(LAYOUTS.flatMap((layout, at) => {
      const { y, across, seen } = seats[at]![k]!
      return [[`--dial-y-${layout}`, `${y}px`], [`--dial-x-${layout}`, `${across}px`], [`--dial-seen-${layout}`, seen]]
    })) as CSSProperties,
  ]))
}

const INSETS = new Map<number, CSSProperties>()

function insetsOf(depth: number): CSSProperties {
  let insets = INSETS.get(depth)
  if (!insets) {
    insets = Object.fromEntries(LAYOUTS.map((layout) => [`--dial-inset-${layout}`, `${dialInset(depth, layout)}px`]))
    INSETS.set(depth, insets)
  }
  return insets
}

/**
 * The day turns round Orbit. The habit in front is large, and the others are smaller as they go away.
 * Only the habits near the front are drawn, and a frame of the turn writes their transform and opacity, nothing else.
 */
export function DayDial({ habits, habitOf, front, onFront, onOpen, onToggleParts, onCheck, actions, checkLabel, label, onRadius }: Readonly<DayDialProps & { onRadius?: (radius: number) => void }>) {
  const layout = useDialLayout()
  const index = Math.max(0, habits.findIndex((habit) => habit.id === front))
  const span = dialSpan(habits.length, index)
  const depthOf = (at: number) => habits[at]?.depth ?? 0
  const [room, setRoom] = useState(0)
  const ring = dialRing(layout, room)
  const places = dialPlaces(depthOf, index, layout, span, ring)
  const [seats] = useState(() => firstSeats(habits, index))
  const settled = useRef(() => {})
  const { root, dragged, aim, handlers } = useDialMotion({
    count: habits.length, index, layout, ring, span, depthOf, isStep: (at) => Boolean(habits[at]?.step),
    onTurn: (next) => onFront(habits[next]!.id),
    onSettle: () => settled.current(),
  })
  const bringFront = useFrontInView(root, (height) => dialLift(places, layout, (at) => Boolean(habits[at]?.step), index, span.from, height))
  useLayoutEffect(() => { settled.current = bringFront }, [bringFront])
  useRingRoom(root, layout, setRoom)
  useEffect(() => { onRadius?.(ring.radius) }, [onRadius, ring.radius])

  return (
    <div
      ref={root}
      role="list"
      aria-label={label}
      data-scene="dial"
      data-layout={layout}
      className="k-dial"
      style={room > 0 ? { '--front': `${ring.x + ring.radius}px`, '--middle': `${dialMiddle(layout, room)}px` } as CSSProperties : undefined}
      {...handlers}
      onTouchMove={(event) => event.stopPropagation()}
    >
      <svg className="k-way" width="1" height="1" aria-hidden="true">
        {LAYOUTS.map((each) => (
          <g key={each} data-for={each}>
            <path d={dialRingPath(each, each === layout ? ring : undefined)} />
            {each === layout ? <path className="k-inner" d={dialInnerPath(depthOf, habits.length, places, index, layout, span, ring)} /> : null}
          </g>
        ))}
      </svg>
      <i className="k-hub" data-scene="hub" />
      <div className="k-moons">
        {habits.slice(span.from, span.to + 1).map(({ id }, k) => {
          const place = span.from + k
          const habit = habitOf(id)
          return habit ? (
            <Moon
              key={habit.id}
              habit={habit}
              seat={seats.get(habit.id)}
              front={place === index}
              hidden={places[k]!.hidden}
              actions={place === index ? actions?.(habit.id) : undefined}
              checkLabel={checkLabel(habit.id)}
              onOpen={() => {
                if (dragged()) return
                if (place !== index) aim(place)
                else if (habit.expanded === undefined) onOpen(habit.id)
                else onToggleParts(habit.id)
              }}
              onCheck={() => onCheck(habit.id)}
            />
          ) : null
        })}
      </div>
    </div>
  )
}

const isPoint = (habit: DialHabit, front: boolean) => Boolean(habit.step || (habit.depth && !front))

function moonClass(habit: DialHabit, front: boolean) {
  return ['k-moon', front && 'k-on', habit.done && 'k-done', habit.depth && 'k-child', habit.depth && habit.depth > 1 && 'k-deep', habit.step && 'k-step', isPoint(habit, front) && 'k-point'].filter(Boolean).join(' ')
}

function MoonFacts({ habit }: Readonly<{ habit: DialHabit }>) {
  if (!habit.parts && !habit.facts?.length) return null
  return (
    <small className="k-moon-line">
      {habit.parts ? <span>{habit.expanded ? null : <PartDots {...habit.parts} />}{habit.parts.label}</span> : null}
      {habit.facts?.map(({ kind, text, spoken }) => (
        <span key={kind} data-fact={kind}>
          {kind === 'checklist' ? <ListChecks size={16} strokeWidth={1.5} aria-hidden="true" /> : null}
          <span aria-hidden={spoken ? true : undefined}>{text}</span>
          {spoken ? <span className="sr-only">{spoken}</span> : null}
        </span>
      ))}
    </small>
  )
}

function MoonCheck({ habit, front, label, onCheck }: Readonly<{ habit: DialHabit; front: boolean; label: string; onCheck: () => void }>) {
  const mark = habit.loggable === false
  if (mark && !(habit.step && habit.done)) return null
  return <HabitCheck checked={habit.done} label={label} front={front} small={Boolean(habit.depth)} slip={habit.slip} onPress={mark ? undefined : onCheck} />
}

function MenuOpener({ children }: Readonly<{ children: ReactElement }>) {
  const { open, changeOpen } = useMenu()
  const finger = useRef(false)
  return (
    <Menu.Trigger
      asChild
      // WHY: the menu library opens at the first touch, but a finger that starts on this button can turn the dial, so a finger opens the menu when it lifts. https://github.com/radix-ui/primitives/issues/1912
      onPointerDown={(event) => { finger.current = event.pointerType === 'touch'; if (finger.current) event.preventDefault() }}
      onClick={(event) => { if (finger.current && event.detail !== 0) changeOpen(!open) }}
      // WHY: the arrow keys turn the dial, also from this button. https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/
      onKeyDown={(event) => { if (event.key === 'ArrowDown') event.preventDefault() }}
    >
      {children}
    </Menu.Trigger>
  )
}

function Moon({ habit, seat, front, hidden, actions, checkLabel, onOpen, onCheck }: Readonly<{
  habit: DialHabit
  seat: CSSProperties | undefined
  front: boolean
  hidden: boolean
  actions?: ReturnType<NonNullable<DayDialProps['actions']>>
  checkLabel: string
  onOpen: () => void
  onCheck: () => void
}>) {
  return (
    <div role="listitem" data-habit-id={habit.id} data-front={front || undefined} data-away={hidden || undefined} data-acts={actions?.length ? '' : undefined} inert={hidden || undefined} className={moonClass(habit, front)} style={habit.depth ? { ...insetsOf(habit.depth), ...seat } : seat}>
      <div className="k-in">
        <button type="button" data-dial-open="" className="k-open" aria-current={front || undefined} aria-expanded={habit.expanded} onClick={onOpen}>
          <span className="k-emo" data-scene="moon" data-prop={habit.object}>{isPoint(habit, front) ? null : <HabitMark emoji={habit.emoji} title={habit.title} size="place" />}</span>
          <span className="k-txt"><b style={front ? { '--word': dialWordRatio(habit.title) } as CSSProperties : undefined}>{habit.title}</b><MoonFacts habit={habit} /></span>
        </button>
        {actions?.length ? (
          <div className="k-acts">
            {actions.map(({ id, label, icon: Drawn, onPress, opensMenu }) => {
              const button = <button key={id} type="button" aria-label={label} title={label} onClick={opensMenu ? undefined : onPress}><span><Drawn size={20} strokeWidth={1.8} /></span></button>
              return opensMenu ? <MenuOpener key={id}>{button}</MenuOpener> : button
            })}
          </div>
        ) : null}
      </div>
      <MoonCheck habit={habit} front={front} label={checkLabel} onCheck={onCheck} />
    </div>
  )
}
