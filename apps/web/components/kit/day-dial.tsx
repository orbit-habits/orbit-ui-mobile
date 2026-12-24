'use client'

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type TouchEvent } from 'react'
import type { DayDialProps, DialHabit } from '@orbit/shared/contracts/kit'
import { DIAL_INNER, dialInnerPath, dialLift, dialPlaces, dialRingPath, type DialLayout, type DialPlace } from '@orbit/shared/utils'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { HabitCheck, PartDots } from './habit-check'

const DRAG_STEP = 46
const TAP = 8
const WHEEL_STEP = 40
const LAYOUTS = ['phone', 'small', 'wide'] as const

function forEachLayout(name: string, valueOf: (layout: DialLayout) => string | number): CSSProperties {
  return Object.fromEntries(LAYOUTS.map((layout) => [`--${name}-${layout}`, valueOf(layout)]))
}

function useDialLayout(): DialLayout {
  const wide = useViewportMatch('(min-width: 1024px)')
  const small = useViewportMatch('(max-width: 374px), (max-height: 700px)')
  if (wide) return 'wide'
  return small ? 'small' : 'phone'
}

/** The day turns round Orbit. The habit in front is large, and the others are smaller as they go away. */
export function DayDial({ habits, front, onFront, onOpen, onToggleParts, onCheck, actions, checkLabel, label }: Readonly<DayDialProps>) {
  const layout = useDialLayout()
  const parts = habits.map((habit) => habit.child === true)
  const index = Math.max(0, habits.findIndex((habit) => habit.id === front))
  const drawn = Object.fromEntries(LAYOUTS.map((each) => [each, dialPlaces(parts, index, each)])) as Record<DialLayout, DialPlace[]>
  const places = drawn[layout]
  const dial = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null)
  const wheel = useRef(0)
  const [dragged, setDragged] = useState(false)

  const turnTo = (next: number) => {
    const habit = habits[Math.max(0, Math.min(habits.length - 1, next))]
    if (habit && habit.id !== habits[index]?.id) onFront(habit.id)
  }
  const turn = useRef(turnTo)
  useEffect(() => { turn.current = turnTo })
  const here = useRef(index)
  useEffect(() => { here.current = index }, [index])

  useEffect(() => {
    const element = dial.current!
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      wheel.current += event.deltaY
      const steps = Math.trunc(wheel.current / WHEEL_STEP)
      if (steps === 0) return
      wheel.current = 0
      turn.current(here.current + Math.sign(steps))
    }
    // WHY: the wheel turns the day by whole habits and must not scroll the page. A React wheel listener is passive. https://github.com/facebook/react/issues/14856
    // eslint-disable-next-line local/no-scroll-listener-motion -- a wheel step is an input, like an arrow key, and drives no motion
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (event: PointerEvent) => { drag.current = { y: event.clientY, from: index, moved: false }; setDragged(false) }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start) return
    const distance = event.clientY - start.y
    if (!start.moved && Math.abs(distance) < TAP) return
    if (!start.moved) { start.moved = true; setDragged(true); event.currentTarget.setPointerCapture(event.pointerId) }
    turnTo(start.from - Math.round(distance / DRAG_STEP))
  }
  const release = () => { drag.current = null }
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -habits.length, End: habits.length }[event.key]
    if (step === undefined) return
    event.preventDefault()
    turnTo(index + step)
    requestAnimationFrame(() => dial.current?.querySelector<HTMLElement>('[data-front] [data-dial-open]')?.focus())
  }

  const steps = habits.map((habit) => Boolean(habit.step))

  return (
    <div
      ref={dial}
      role="list"
      aria-label={label}
      data-scene="dial"
      data-layout={layout}
      data-dragged={dragged || undefined}
      className="k-dial"
      style={forEachLayout('lift', (each) => `${dialLift(drawn[each], each, steps, index)}px`)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={onKeyDown}
      onTouchMove={(event: TouchEvent) => event.stopPropagation()}
    >
      <svg className="k-way" width="1" height="1" aria-hidden="true">
        {LAYOUTS.map((each) => (
          <g key={each} data-for={each}>
            <path d={dialRingPath(each)} />
            <path className="k-inner" d={dialInnerPath(parts, drawn[each], index, each)} />
          </g>
        ))}
      </svg>
      <i className="k-hub" data-scene="hub" />
      {habits.map((habit, place) => (
        <Moon
          key={habit.id}
          habit={habit}
          front={place === index}
          style={{
            ...forEachLayout('x', (each) => `${drawn[each][place]!.x + (habit.child ? DIAL_INNER : 0)}px`),
            ...forEachLayout('y', (each) => `${drawn[each][place]!.y}px`),
            ...forEachLayout('seen', (each) => (drawn[each][place]!.hidden ? 0 : 1)),
          }}
          hidden={places[place]!.hidden}
          actions={place === index ? actions?.(habit.id) : undefined}
          checkLabel={checkLabel(habit.id)}
          onOpen={() => {
            if (dragged) return
            if (place !== index) onFront(habit.id)
            else if (habit.expanded === undefined) onOpen(habit.id)
            else onToggleParts(habit.id)
          }}
          onCheck={() => onCheck(habit.id)}
        />
      ))}
    </div>
  )
}

function moonClass(habit: DialHabit, front: boolean) {
  return ['k-moon', front && 'k-on', habit.done && 'k-done', habit.child && 'k-child', habit.step && 'k-step'].filter(Boolean).join(' ')
}

function MoonMeta({ habit }: Readonly<{ habit: DialHabit }>) {
  if (!habit.meta && !habit.late && !habit.parts) return null
  return (
    <small>
      {habit.parts ? <>{habit.expanded ? null : <PartDots {...habit.parts} />}{habit.parts.label}</> : null}
      {habit.parts && (habit.late ?? habit.meta) ? ' · ' : null}
      {habit.late ? <em>{habit.late}</em> : null}
      {habit.late && habit.meta ? ' · ' : null}
      {habit.meta}
    </small>
  )
}

function MoonCheck({ habit, front, label, onCheck }: Readonly<{ habit: DialHabit; front: boolean; label: string; onCheck: () => void }>) {
  const mark = habit.loggable === false
  if (mark && !(habit.step && habit.done)) return null
  return <HabitCheck checked={habit.done} label={label} front={front} small={habit.child} onPress={mark ? undefined : onCheck} />
}

function Moon({ habit, front, hidden, style, actions, checkLabel, onOpen, onCheck }: Readonly<{
  habit: DialHabit
  front: boolean
  hidden: boolean
  style: CSSProperties
  actions?: ReturnType<NonNullable<DayDialProps['actions']>>
  checkLabel: string
  onOpen: () => void
  onCheck: () => void
}>) {
  return (
    <div role="listitem" data-habit-id={habit.id} data-front={front || undefined} data-away={hidden || undefined} className={moonClass(habit, front)} style={style}>
      <div className="k-in">
        <button type="button" data-dial-open="" tabIndex={hidden ? -1 : undefined} className="k-open" aria-current={front || undefined} aria-expanded={habit.expanded} onClick={onOpen}>
          <span className="k-emo" data-scene="moon" data-prop={habit.object}><span aria-hidden="true">{habit.child || habit.step ? null : habit.emoji}</span></span>
          <span className="k-txt"><b>{habit.title}</b><MoonMeta habit={habit} /></span>
        </button>
        {hidden ? null : <MoonCheck habit={habit} front={front} label={checkLabel} onCheck={onCheck} />}
      </div>
      {actions?.length ? <div className="k-acts">{actions.map(({ id, label, name, icon: Drawn, iconOnly, onPress }) => <button key={id} type="button" aria-label={name ?? label} onClick={onPress}><span><Drawn size={20} strokeWidth={1.8} />{iconOnly ? null : <b>{label}</b>}</span></button>)}</div> : null}
    </div>
  )
}
