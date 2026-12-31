'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FactProps } from '@orbit/shared/contracts/kit'

const ROLL = { duration: 700, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }

function rollsFrom(from: string | undefined, value: string) {
  if (from === undefined || from === value) return false
  return typeof window !== 'undefined' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function Rolling({ value, from }: Readonly<{ value: string; from: string }>) {
  const track = useRef<HTMLSpanElement>(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    const roll = track.current?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-50%)' }], ROLL)
    if (!roll) { setDone(true); return }
    roll.onfinish = () => setDone(true)
    return () => roll.cancel()
  }, [])
  if (done) return <>{value}</>
  return (
    <span style={{ display: 'block', overflow: 'hidden', height: '1lh' }}>
      <span ref={track} style={{ display: 'block' }}>
        <span aria-hidden="true" style={{ display: 'block', height: '1lh' }}>{from}</span>
        <span style={{ display: 'block', height: '1lh' }}>{value}</span>
      </span>
    </span>
  )
}

/** The value rolls up from `from` when it changed since the last visit. A person who asks for less motion sees the value at once. */
export function Fact({ value, label, from, labelFirst = false }: Readonly<FactProps & { labelFirst?: boolean }>) {
  const [rolls] = useState(() => rollsFrom(from, value))
  const figure = <dd>{rolls && from !== undefined ? <Rolling value={value} from={from} /> : value}</dd>
  return labelFirst ? <div data-label-first=""><dt>{label}</dt>{' '}{figure}{' '}</div> : <div>{figure}<dt>{label}</dt></div>
}

/** Two or three numbers with their names, in one line. */
export function Facts({ children }: Readonly<{ children: ReactNode }>) {
  return <dl className="k-facts">{children}</dl>
}
