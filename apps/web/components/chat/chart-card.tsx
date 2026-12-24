import { useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  CHART_DONUT_SIZE, CHART_DONUT_WIDTH, CHART_LINE_WIDTH, CHART_PAGE_SIZE, CHART_PLOT_HEIGHT, getChartView, type ChartView,
} from '@orbit/shared/chat/chart-card-core'
import type { ChartBlock } from '@orbit/shared/types/chat'
import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { BlockFrame } from './read-block-frame'

function LinePlot({ view }: Readonly<{ view: ChartView }>) {
  const first = view.rows[0]!
  const last = view.rows.at(-1)!
  const end = view.line.at(-1)!
  return <div className="flex min-w-0 flex-col gap-2" aria-hidden="true">
    <div className="flex min-w-0 gap-2">
      <div className="flex shrink-0 flex-col justify-between text-right text-xs tabular-nums text-[var(--fg-3)]">
        <span>{view.high}</span>{view.high === view.low ? null : <span>{view.low}</span>}
      </div>
      <svg data-chart-plot="line" focusable="false" className="min-w-0 flex-1" height={CHART_PLOT_HEIGHT}>
        {view.line.slice(1).map((point, index) => <line key={index} x1={view.line[index]!.x} y1={view.line[index]!.y} x2={point.x} y2={point.y}
          stroke="var(--primary)" strokeWidth={CHART_LINE_WIDTH} strokeLinecap="round" />)}
        <circle cx={end.x} cy={end.y} r={4} fill="var(--primary)" />
      </svg>
    </div>
    <div className="flex justify-between gap-4 text-xs text-[var(--fg-3)]">
      {[first, last].map((row, index) => <span key={row.key} className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${index === 1 ? 'text-right' : ''}`}>
        {row.label} <span className="tabular-nums text-[var(--primary-soft)]">{row.value}</span>
      </span>)}
    </div>
  </div>
}

function DonutPlot({ slices }: Readonly<{ slices: ChartView['slices'] }>) {
  return <svg data-chart-plot="donut" aria-hidden="true" focusable="false" className="self-center" width={CHART_DONUT_SIZE} height={CHART_DONUT_SIZE} viewBox={`0 0 ${CHART_DONUT_SIZE} ${CHART_DONUT_SIZE}`}>
    {slices.map(slice => <path key={slice.key} d={slice.path} fill="none" stroke="var(--primary)" strokeOpacity={slice.opacity} strokeWidth={CHART_DONUT_WIDTH} />)}
  </svg>
}

function Strokes({ view, shown }: Readonly<{ view: ChartView; shown: number }>) {
  const rows = view.rows.slice(0, shown)
  const hot = rows.reduce((best, row, index) => row.sizePercent > rows[best]!.sizePercent ? index : best, 0)
  const short = rows.length >= 7
  return <div data-chart-plot="bar" aria-hidden="true" className="cv-bars" style={{ '--n': rows.length } as CSSProperties}>
    {rows.map((row, index) => <span key={row.key} className={index === hot ? 'cv-hot' : undefined}>
      <i style={{ '--v': Math.max(row.sizePercent, 3), '--k': index } as CSSProperties} />
      <small>{short ? row.label.slice(0, 1) : row.label}</small>
    </span>)}
  </div>
}

function ChartRows({ view, shown }: Readonly<{ view: ChartView; shown: number }>) {
  return <ul className={view.kind === 'bar' ? 'sr-only' : 'flex min-w-0 list-none flex-col gap-3'}>
    {view.rows.slice(0, shown).map(row => <li key={row.key} className="flex min-w-0 flex-col gap-1">
      <span className="flex min-w-0 items-baseline gap-2 text-sm">
        {view.kind === 'donut' ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--primary)]" style={{ opacity: row.opacity }} /> : null}
        <span className="min-w-0 flex-1 text-[var(--fg-2)] [overflow-wrap:anywhere]">{row.label}</span>
        <span className="shrink-0 tabular-nums text-[var(--primary-soft)]">{row.value}</span>
      </span>
    </li>)}
  </ul>
}

export function ChartCard({ chart }: Readonly<{ chart: ChartBlock }>) {
  const t = useTranslations()
  const view = getChartView(chart, useLocale())
  const [shown, setShown] = useState(view.firstRows)
  return <div className="w-full">
    <BlockFrame state="resting" title={view.title || t('chat.chart.title')} wrapTitle count={null} items={[]} body={<div className="flex min-w-0 flex-col gap-3">
      <p className="sr-only">{t(`chat.chart.summary.${view.kind}`, view.summary)}</p>
      {view.unit ? <p className={view.kind === 'bar' ? 'sr-only' : 'cv-sub'}>{view.unit}</p> : null}
      {view.kind === 'line' ? <LinePlot view={view} /> : null}
      {view.kind === 'donut' ? <DonutPlot slices={view.slices} /> : null}
      {view.kind === 'bar' && shown > 0 ? <Strokes view={view} shown={shown} /> : null}
      {shown > 0 ? <ChartRows view={view} shown={shown} /> : null}
    </div>} actions={shown < view.rows.length ? (
      <IconButton label={t('chat.chart.more')} onClick={() => setShown(count => count + CHART_PAGE_SIZE)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
    ) : undefined} />
  </div>
}
