'use client'

import { useRef, type PointerEvent } from 'react'
import type { HourRulerProps } from '@orbit/shared/contracts/kit'
import { clockValue, hourMark, minutesAtRuler, minutesOfClock, rulerPart, visibleHourMarks } from '@orbit/shared/utils'

const HALF_HOUR = 30
const LAST = 24 * 60 - HALF_HOUR
const KEY_STEP: Readonly<Record<string, number>> = { ArrowRight: HALF_HOUR, ArrowUp: HALF_HOUR, ArrowLeft: -HALF_HOUR, ArrowDown: -HALF_HOUR, PageUp: 120, PageDown: -120 }
const percent = (part: number) => `${Math.round(part * 1000) / 10}%`

export function HourRuler({ value, label, uses12HourClock, formatTime, onChange }: Readonly<HourRulerProps>) {
  const line = useRef<HTMLDivElement>(null)
  const minutes = minutesOfClock(value)
  const change = (next: number) => {
    const rounded = clockValue(Math.max(0, Math.min(LAST, next)))
    if (rounded !== value) onChange(rounded)
  }
  const follow = (event: PointerEvent) => {
    const box = line.current!.getBoundingClientRect()
    change(minutesAtRuler((event.clientX - box.left) / box.width))
  }
  return (
    <div
      ref={line}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={LAST}
      aria-valuenow={minutes}
      aria-valuetext={formatTime(value)}
      data-scene="ruler"
      className="k-ruler"
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); follow(event) }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event) }}
      onKeyDown={(event) => {
        const step = event.key === 'Home' ? -LAST : event.key === 'End' ? LAST : KEY_STEP[event.key]
        if (step === undefined) return
        event.preventDefault()
        change(minutes + step)
      }}
    >
      <span className="k-ticks" aria-hidden="true">{Array.from({ length: 25 }, (_, hour) => <i key={hour} className={hour % 6 ? undefined : 'k-six'} />)}</span>
      <span className="k-marks" aria-hidden="true">{visibleHourMarks(minutes, uses12HourClock).map((hour) => <span key={hour} style={{ left: percent(hour / 24) }}>{hourMark(hour, uses12HourClock)}</span>)}</span>
      <i className="k-now" data-scene="ruler-now" style={{ left: percent(rulerPart(minutes)) }} aria-hidden="true" />
      <b className="k-clock" style={{ left: percent(rulerPart(minutes)) }} aria-hidden="true">{formatTime(value)}</b>
    </div>
  )
}
