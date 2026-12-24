'use client'

import { Children, useId } from 'react'
import { DayColumnPosition, MovingDaySelection } from './month-selection'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import type { MonthGridProps } from '@orbit/shared/contracts/dates'

export function MonthGrid({
  weekdayLabels = [],
  children,
  gap = 8,
  label,
  selectionIndex,
}: Readonly<MonthGridProps & { selectionIndex?: number }>) {
  const selectionId = useId()
  const reduced = useViewportMatch('(prefers-reduced-motion: reduce)')
  const columns = weekdayLabels.length
  const gridStyle = columns > 0 ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined

  return (
    <MovingDaySelection.Provider value={selectionIndex === undefined || reduced ? null : selectionId}><fieldset className="min-w-0" aria-label={label} data-columns={columns} style={{ display: 'grid', gap: 8 }}>
      {columns > 0 ? (
        <div className="grid justify-items-center" style={{ ...gridStyle, gap }} data-testid="month-grid-header">
          {weekdayLabels.map((weekday, index) => (
            <span
              key={`${weekday}-${index}`}
              className="text-center"
              style={{
                color: 'var(--fg-3)',
                fontFamily: 'var(--font-sans)',
                fontSize: 12,
                fontVariantNumeric: 'tabular-nums',
                fontWeight: 500,
              }}
            >
              {weekday}
            </span>
          ))}
        </div>
      ) : null}
      <div
        className="grid justify-items-center"
        style={{ ...gridStyle, alignContent: 'start', gap }}
        data-testid="month-grid-days"
        data-interaction-fill-grid=""
      >
        {Children.map(children, (child, index) => <DayColumnPosition.Provider value={columns > 1 ? (index % columns) / (columns - 1) : 0.5}>{child}</DayColumnPosition.Provider>)}
      </div>
    </fieldset></MovingDaySelection.Provider>
  )
}
