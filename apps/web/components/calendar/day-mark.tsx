import type { ReactNode } from 'react'
import type { CalendarDayMark } from '@orbit/shared/utils'

/** The circle of one day: its look comes from `data-mark` in `kit.css`, and the ring of a day with a part done from one SVG circle. */
export function DayMark({ mark, scene, children }: Readonly<{ mark: CalendarDayMark; scene?: 'day'; children?: ReactNode }>) {
  const ring = mark.kind === 'part' || mark.kind === 'none' || mark.kind === 'full'
  return (
    <i data-mark={mark.kind} data-scene={scene}>
      {ring ? (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="18.5" />
          {mark.kind === 'part' || mark.kind === 'full' ? <circle cx="20" cy="20" r="18.5" pathLength="100" strokeDasharray={`${Math.round(mark.share * 100)} 100`} /> : null}
        </svg>
      ) : null}
      {children}
    </i>
  )
}
