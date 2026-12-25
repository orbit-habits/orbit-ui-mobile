'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { motion } from 'motion/react'
import type { BarChartPoint, BarChartSelectionSource } from '@orbit/shared/contracts/display'
import {
  BAR_CHART_HEIGHT,
  barChartPath,
  resolveBarChartGeometry,
  resolveBarChartReadout,
  resolveBarChartSelection,
  stepSelection,
} from '@orbit/shared/contracts/display'
import { motionEasings, motionPresets } from '@orbit/shared/theme'
import { useTranslations } from 'next-intl'
import { useViewportMatch } from '@/hooks/use-viewport-match'

const READOUT_MOVE = { duration: motionPresets.selection.enterDuration / 1000, ease: [...motionEasings.standard] as [number, number, number, number] }
const READOUT_PADDING = 8
const READOUT_ROOM = 2

/** `onSelectPoint` reports each selection the person makes, with the bar that holds it and how it was made: a press or a step by key. */
export function BarChart({ points, label, onSelectPoint }: Readonly<{
  points: readonly BarChartPoint[]
  label: string
  onSelectPoint?: (point: BarChartPoint, bar: HTMLElement, source: BarChartSelectionSource) => void
}>) {
  const t = useTranslations('charts.bar')
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const containerRef = useRef<HTMLDivElement>(null)
  const readoutRef = useRef<HTMLParagraphElement>(null)
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [width, setWidth] = useState(0)
  const [readoutWidth, setReadoutWidth] = useState(0)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const selectedIndex = resolveBarChartSelection(points, selectedDate)
  const bars = resolveBarChartGeometry(points.map((point) => point.rate), width)
  const hasPoints = points.length > 0

  // WHY: an observer answers after the first picture, and a layout effect reads the width before it https://react.dev/reference/react/useLayoutEffect
  useLayoutEffect(() => {
    if (!hasPoints) return
    const container = containerRef.current!
    const readout = readoutRef.current!
    setWidth(container.clientWidth)
    setReadoutWidth(readout.clientWidth + 2 * READOUT_ROOM)
    const plotObserver = new ResizeObserver((entries) => setWidth(entries[0]!.contentRect.width))
    const readoutObserver = new ResizeObserver((entries) => setReadoutWidth(entries[0]!.contentRect.width + 2 * (READOUT_PADDING + READOUT_ROOM)))
    plotObserver.observe(container)
    readoutObserver.observe(readout)
    return () => { plotObserver.disconnect(); readoutObserver.disconnect() }
  }, [hasPoints])

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const direction = {
      ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'left', ArrowDown: 'right', Home: 'home', End: 'end',
    }[event.key] as 'left' | 'right' | 'home' | 'end' | undefined
    if (!direction) return
    event.preventDefault()
    const next = stepSelection(selectedIndex, points.length, direction)
    select(next, 'step')
    radioRefs.current[next]?.focus()
  }

  function select(index: number, source: BarChartSelectionSource) {
    const point = points[index]!
    setSelectedDate(point.startDate)
    const bar = radioRefs.current[index]
    if (bar) onSelectPoint?.(point, bar, source)
  }

  function describePoint(point: BarChartPoint) {
    return point.scheduled === 0
      ? t('unscheduledDay', { date: point.readoutDateLabel })
      : t('selectedDay', { date: point.readoutDateLabel, done: point.completed, scheduled: point.scheduled })
  }

  if (!hasPoints) return null
  return (
    <div className="orbit-bar-chart flex w-full min-w-0 flex-col gap-2" data-testid="bar-chart">
      <div className="w-full">
        <motion.p ref={readoutRef} layout={reducedMotion ? false : 'position'} transition={READOUT_MOVE} data-slot="bar-chart-readout" data-readout-motion={reducedMotion ? 'still' : 'selection'} aria-live="polite" aria-atomic="true" className="relative w-max max-w-full rounded-[8px] p-2 text-sm leading-[1.4] tabular-nums text-[var(--fg-1)] [overflow-wrap:anywhere]" style={{ left: resolveBarChartReadout(width, readoutWidth, selectedIndex, points.length) }}>
          {describePoint(points[selectedIndex]!)}
        </motion.p>
      </div>
      <div ref={containerRef} data-interaction-fill-grid="" role="radiogroup" aria-label={label} className="relative flex w-full" style={{ height: BAR_CHART_HEIGHT }}>
        {points.map((point, index) => <button
          key={point.startDate}
          ref={(element) => { radioRefs.current[index] = element }}
          type="button"
          role="radio"
          aria-label={describePoint(point)}
          aria-checked={index === selectedIndex}
          tabIndex={index === selectedIndex ? 0 : -1}
          onClick={() => select(index, 'press')}
          onKeyDown={handleKey}
          className="orbit-bar-chart-column group relative min-w-0 flex-1 cursor-pointer touch-manipulation rounded-none bg-transparent p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)]"
        >
          {bars[index] ? <>
            <svg data-slot="bar-chart-fill" aria-hidden="true" focusable="false" className="pointer-events-none absolute" style={{ left: bars[index].x - bars[index].slotStart, top: bars[index].y, width: bars[index].width, height: bars[index].height }} viewBox={`${bars[index].x} ${bars[index].y} ${bars[index].width} ${bars[index].height}`} preserveAspectRatio="none">
              <path d={barChartPath(bars[index])} data-state={index === selectedIndex ? 'selected' : 'resting'} data-empty={point.rate == null || point.rate === 0 || undefined}
                className="transition-[fill] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] group-hover:fill-[var(--fg-1)] group-active:fill-[var(--fg-1)] motion-reduce:transition-none" fill={index === selectedIndex ? 'var(--fg-1)' : 'var(--fg-2)'} />
            </svg>
          </> : null}
        </button>)}
      </div>
      <div className="flex justify-between text-xs tabular-nums text-[var(--fg-3)]" aria-hidden="true">
        <span>{points[0]!.dateLabel}</span><span>{points.at(-1)?.dateLabel}</span>
      </div>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead><tr><th>{t('date')}</th><th>{t('rate')}</th><th>{t('completed')}</th></tr></thead>
        <tbody>{points.map((entry) => <tr key={entry.startDate}><td>{entry.readoutDateLabel}</td><td>{entry.scheduled === 0 ? t('nothingScheduled') : `${entry.rate ?? 0}%`}</td><td>{t('readout', { done: entry.completed, scheduled: entry.scheduled })}</td></tr>)}</tbody>
      </table>
    </div>
  )
}
