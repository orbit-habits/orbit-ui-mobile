import type { CSSProperties } from 'react'
import type { DayCircleProps } from '@orbit/shared/contracts/kit'
import { dayCirclePoints } from '@orbit/shared/utils'

const POINT_CLASS = { done: 'k-on', frozen: 'k-ice', open: undefined, today: 'k-last' } as const

export function DayCircle({ days, size = 230, label, children }: Readonly<DayCircleProps>) {
  return (
    <div className="k-round30" role="img" aria-label={label} data-scene="day-circle" style={{ '--d': `${size}px` } as CSSProperties}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {dayCirclePoints(days, { size }).map((point, index) => <circle key={index} data-scene={point.state === 'today' ? 'day-today' : undefined} className={POINT_CLASS[point.state]} cx={point.x} cy={point.y} r={point.r} />)}
      </svg>
      <i className="k-hub" data-scene="hub" />
      {children}
    </div>
  )
}
