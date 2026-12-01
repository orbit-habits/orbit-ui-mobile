'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProgressRingProps } from '@orbit/shared/contracts/display'

/** A circular progress sweep over a neutral track. */
export function ProgressRing({ value = 0, size = 64, label, sweepDuration = 'base' }: Readonly<ProgressRingProps>) {
  const clamped = Math.min(100, Math.max(0, value))
  const complete = clamped === 100
  const strokeWidth = Math.max(2, size / 16)
  const radius = (size - strokeWidth) / 2
  const [circumference, setCircumference] = useState(0)
  const sweep = useRef<SVGCircleElement | null>(null)
  const sweepClass = `transition-[stroke-dashoffset] ${sweepDuration === 'slow' ? 'duration-[var(--dur-slow)]' : 'duration-[var(--dur-base)]'} ease-[var(--ease-standard)] motion-reduce:transition-none`
  const measure = useCallback((circle: SVGCircleElement | null) => {
    sweep.current = circle
    if (!circle) return
    circle.removeAttribute('class')
    setCircumference(circle.getTotalLength())
  }, [])

  useEffect(() => {
    const circle = sweep.current
    if (circumference === 0 || !circle) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => circle.setAttribute('class', sweepClass))
    })
    return () => cancelAnimationFrame(frame)
  }, [circumference, sweepClass])

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      data-complete={complete || undefined}
    >
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--track-empty)" strokeWidth={strokeWidth} />
      <circle
        ref={measure}
        key={size}
        data-sweep-duration={sweepDuration}
        visibility={circumference > 0 && clamped > 0 ? undefined : 'hidden'}
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={complete ? 'var(--fg-3)' : 'var(--primary)'}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  )
}
