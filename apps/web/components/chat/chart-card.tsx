import { useState, type CSSProperties } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import {
  CHART_DONUT_SIZE, CHART_DONUT_WIDTH, CHART_LINE_WIDTH, CHART_PAGE_SIZE, CHART_PLOT_HEIGHT, getChartBars, getChartView, type ChartBars, type ChartView,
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

function Strokes({ bars }: Readonly<{ bars: ChartBars['bars'] }>) {
  return <div data-chart-plot="bar" aria-hidden="true" className="cv-bars" style={{ '--n': bars.length } as CSSProperties}>
    {bars.map((bar, index) => <span key={bar.key} className={bar.hot ? 'cv-hot' : undefined}>
      <i style={{ '--v': Math.max(bar.sizePercent, 3), '--k': index } as CSSProperties} />
      <small>{bar.short}</small>
    </span>)}
  </div>
}

function ChartRows({ view, shown, bars }: Readonly<{ view: ChartView; shown: number; bars: ChartBars | null }>) {
  return <ul className="flex min-w-0 list-none flex-col gap-3">
    {view.rows.slice(0, shown).map((row, index) => <li key={row.key} className="flex min-w-0 flex-col gap-1">
      <span className="flex min-w-0 items-baseline gap-2 text-sm">
        {view.kind === 'donut' ? <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--primary)]" style={{ opacity: row.opacity }} /> : null}
        <span className="min-w-0 flex-1 text-[var(--fg-2)] [overflow-wrap:anywhere]">{row.label}</span>
        <span className={`shrink-0 tabular-nums ${bars ? 'text-[var(--fg-1)]' : 'text-[var(--primary-soft)]'}`}>{row.value}</span>
      </span>
      {bars?.layout === 'rows' ? <span data-chart-plot="bar" aria-hidden="true" className={bars.bars[index]!.hot ? 'cv-bar cv-hot' : 'cv-bar'}><i style={{ insetInlineStart: `${row.startPercent}%`, width: `${row.sizePercent}%` }} /></span> : null}
    </li>)}
  </ul>
}

export function ChartCard({ chart }: Readonly<{ chart: ChartBlock }>) {
  const t = useTranslations()
  const view = getChartView(chart, useLocale())
  const [shown, setShown] = useState(view.firstRows)
  const bars = view.kind === 'bar' ? getChartBars(view, shown) : null
  return <div className="w-full">
    <BlockFrame state="resting" title={view.title || t('chat.chart.title')} wrapTitle count={null} items={[]} body={<div className="flex min-w-0 flex-col gap-3">
      <p className="sr-only">{t(`chat.chart.summary.${view.kind}`, view.summary)}</p>
      {view.unit ? <p className="cv-sub">{view.unit}</p> : null}
      {view.kind === 'line' ? <LinePlot view={view} /> : null}
      {view.kind === 'donut' ? <DonutPlot slices={view.slices} /> : null}
      {bars?.layout === 'strokes' ? <Strokes bars={bars.bars} /> : null}
      {shown > 0 ? <ChartRows view={view} shown={shown} bars={bars} /> : null}
    </div>} actions={shown < view.rows.length ? (
      <IconButton label={t('chat.chart.more')} onClick={() => setShown(count => count + CHART_PAGE_SIZE)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
    ) : undefined} />
  </div>
}
