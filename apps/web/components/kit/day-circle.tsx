import type { CSSProperties } from 'react'
import type { DayCircleProps } from '@orbit/shared/contracts/kit'
import { dayCircleLine, dayCirclePoints } from '@orbit/shared/utils'

const POINT_CLASS = { done: 'k-on', frozen: 'k-ice', open: undefined, today: 'k-last' } as const

export function DayCircle({ days, size = 230, label, children }: Readonly<DayCircleProps>) {
  const line = dayCircleLine(days, { size })
  return (
    <div className="k-round30" role="img" aria-label={label} data-scene="day-circle" style={{ '--d': `${size}px` } as CSSProperties}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {line === null ? null : <circle className="k-line" cx={size / 2} cy={size / 2} r={line} />}
        {dayCirclePoints(days, { size }).map((point, index) => <circle key={index} data-scene={point.state === 'today' ? 'day-today' : undefined} className={POINT_CLASS[point.state]} cx={point.x} cy={point.y} r={point.r} />)}
      </svg>
      <i className="k-hub" data-scene="hub" />
      {children}
    </div>
  )
}
