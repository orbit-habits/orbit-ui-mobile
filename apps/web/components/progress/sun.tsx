'use client'

import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { sunRayAt, type SunRay } from '@orbit/shared/utils'

export interface SunReading extends SunRay {
  /** What a screen reader says for this day. */
  reading: string
}

interface SunChartProps {
  rays: readonly SunReading[]
  label: string
  size: number
  hole: number
  selected?: string | null
  onSelect?: (startDate: string) => void
  off?: boolean
  wide?: boolean
}

function rayClass(ray: SunReading, selected: boolean) {
  if (selected || ray.last) return 'k-last'
  return ray.rate ? undefined : 'k-none'
}

/** The thirty days as the rays of a sun. A ray is a day: a touch or an arrow key reads it. */
export function SunChart({ rays, label, size, hole, selected = null, onSelect, off = false, wide = false }: Readonly<SunChartProps>) {
  const picked = rays.findIndex((ray) => ray.startDate === selected)
  const stop = picked < 0 ? rays.length - 1 : picked
  const press = (event: KeyboardEvent<SVGGElement>, index: number) => {
    const last = rays.length - 1
    const target = { ArrowRight: Math.min(last, index + 1), ArrowDown: Math.min(last, index + 1), ArrowLeft: Math.max(0, index - 1), ArrowUp: Math.max(0, index - 1), Home: 0, End: last, Enter: index, ' ': index }[event.key]
    const ray = target === undefined ? undefined : rays[target]
    if (!ray) return
    event.preventDefault()
    if (event.key === 'Enter' || event.key === ' ' || ray.startDate !== selected) onSelect?.(ray.startDate)
    event.currentTarget.parentElement?.querySelectorAll<SVGGElement>('[data-scene="ray"]')[target!]?.focus()
  }
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const box = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - box.left) * size / box.width
    const y = (event.clientY - box.top) * size / box.height
    const distance = Math.hypot(x - size / 2, y - size / 2)
    if (distance === 0 || distance > size / 2) return
    const index = sunRayAt(x, y, rays.length, size, 0)
    if (index === null) return
    onSelect?.(rays[index]!.startDate)
    event.currentTarget.querySelectorAll<SVGGElement>('[data-scene="ray"]')[index]?.focus({ preventScroll: true })
  }
  return (
    <fieldset className="min-w-0" aria-label={off ? undefined : label} aria-hidden={off || undefined}>
      <div className={`k-sun${off ? ' k-off' : ''}`} style={{ '--d': `${wide ? 460 : size}px` } as CSSProperties}>
      <svg viewBox={`0 0 ${size} ${size}`} data-hole={hole} className={off ? undefined : 'touch-none'}
        onPointerDown={off ? undefined : (event) => { if (event.button === 0 && event.isPrimary) event.currentTarget.setPointerCapture(event.pointerId) }}
        onPointerUp={off ? undefined : pick}>
        {off ? null : <circle cx={size / 2} cy={size / 2} r={size / 2} fill="transparent" stroke="none" aria-hidden="true" className="cursor-pointer" />}
        {rays.map((ray, index) => {
          const path = `M${ray.from[0]} ${ray.from[1]}L${ray.to[0]} ${ray.to[1]}`
          const line = <path className={rayClass(ray, index === picked)} d={path} />
          if (off) return <g key={ray.key}>{line}</g>
          return (
            <g key={ray.key} role="button" tabIndex={index === stop ? 0 : -1} aria-label={ray.reading} aria-pressed={index === picked} data-scene="ray" className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primary)]" onClick={(event) => { if (event.detail === 0) onSelect?.(ray.startDate) }} onKeyDown={(event) => press(event, index)}>
              {line}
            </g>
          )
        })}
      </svg>
      <i className="k-hub" data-scene="hub" />
      </div>
    </fieldset>
  )
}
