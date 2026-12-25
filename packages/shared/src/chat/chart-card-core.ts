import type { ChartBlock } from '../types/chat'
import { getNumberFormat } from '../utils/intl-format-cache'

export const CHART_PLOT_HEIGHT = 120
export const CHART_LINE_WIDTH = 2
export const CHART_DONUT_SIZE = 120
export const CHART_DONUT_WIDTH = 20
export const CHART_PAGE_SIZE = 10

const MOST_DONUT_SLICES = 8
const PLOT_PADDING = 8
const SIDE_PADDING_PERCENT = 2
const SLICE_GAP = 2
const DONUT_RADIUS = CHART_DONUT_SIZE / 2 - CHART_DONUT_WIDTH / 2
const FAINTEST_SLICE = 0.25

interface ChartRow {
  key: number
  label: string
  value: string
  amount: number
  startPercent: number
  sizePercent: number
  opacity: number
}

export interface ChartView {
  kind: ChartBlock['kind']
  title: string
  unit: string | null
  rows: ChartRow[]
  firstRows: number
  line: { x: string; y: number }[]
  slices: { key: number; path: string; opacity: number }[]
  high: string
  low: string
  summary: { count: number; highLabel: string; high: string; lowLabel: string; low: string }
}

function chartKind({ kind, points }: ChartBlock): ChartBlock['kind'] {
  if (kind !== 'donut') return kind
  const readable = points.length <= MOST_DONUT_SLICES && points.every(point => point.value >= 0) && points.some(point => point.value > 0)
  return readable ? 'donut' : 'bar'
}

function donutPoint(angle: number): string {
  const center = CHART_DONUT_SIZE / 2
  return `${(center + DONUT_RADIUS * Math.sin(angle)).toFixed(2)} ${(center - DONUT_RADIUS * Math.cos(angle)).toFixed(2)}`
}

function donutArc(from: number, to: number): string {
  return `A ${DONUT_RADIUS} ${DONUT_RADIUS} 0 ${to - from > Math.PI ? 1 : 0} 1 ${donutPoint(to)}`
}

function donutSlices(values: number[], opacities: number[]): ChartView['slices'] {
  const total = values.reduce((sum, value) => sum + value, 0)
  let from = 0
  return values.flatMap((value, key) => {
    if (value === 0) return []
    const angle = value / total * Math.PI * 2
    const start = from
    from += angle
    // WHY: SVG draws nothing for an arc that ends where it starts, so a full ring takes two arcs. https://www.w3.org/TR/SVG2/paths.html#ArcOutOfRangeParameters
    if (value === total) return [{ key, path: `M ${donutPoint(0)} ${donutArc(0, Math.PI)} ${donutArc(Math.PI, Math.PI * 2)}`, opacity: 1 }]
    const gap = Math.min(SLICE_GAP / DONUT_RADIUS, angle / 2)
    const [first, last] = [start + gap / 2, start + angle - gap / 2]
    return [{ key, path: `M ${donutPoint(first)} ${donutArc(first, last)}`, opacity: opacities[key]! }]
  })
}

/** The bars are in percent of the track. The line has its x in percent of the width and its y in pixels of the plot. */
export function getChartView(chart: ChartBlock, locale: string): ChartView {
  const kind = chartKind(chart)
  const values = chart.points.map(point => point.value)
  const highest = Math.max(...values)
  const lowest = Math.min(...values)
  const trackStart = Math.min(0, lowest)
  const trackSize = Math.max(0, highest) - trackStart || 1
  const unit = chart.unit?.trim() || null
  const format = getNumberFormat(locale, { maximumFractionDigits: 2 })
  const number = (value: number) => format.format(value) + (unit === '%' ? '%' : '')
  const spoken = (value: number) => unit && unit !== '%' ? `${number(value)} ${unit}` : number(value)
  const opacities = values.map((_, index) => kind === 'donut' ? 1 - index * (1 - FAINTEST_SLICE) / (values.length - 1) : 1)
  return {
    kind,
    title: chart.title.trim(),
    unit: unit === '%' ? null : unit,
    rows: chart.points.map((point, key) => ({
      key, label: point.label, value: number(point.value), amount: point.value, opacity: opacities[key]!,
      startPercent: (Math.min(0, point.value) - trackStart) / trackSize * 100,
      sizePercent: Math.abs(point.value) / trackSize * 100,
    })),
    firstRows: kind === 'line' ? 0 : CHART_PAGE_SIZE,
    line: kind === 'line' ? values.map((value, index) => ({
      x: `${SIDE_PADDING_PERCENT + index / (values.length - 1) * (100 - 2 * SIDE_PADDING_PERCENT)}%`,
      y: highest === lowest ? CHART_PLOT_HEIGHT / 2
        : PLOT_PADDING + (highest - value) / (highest - lowest) * (CHART_PLOT_HEIGHT - 2 * PLOT_PADDING),
    })) : [],
    slices: kind === 'donut' ? donutSlices(values, opacities) : [],
    high: number(highest),
    low: number(lowest),
    summary: {
      count: values.length,
      highLabel: chart.points[values.indexOf(highest)]!.label, high: spoken(highest),
      lowLabel: chart.points[values.indexOf(lowest)]!.label, low: spoken(lowest),
    },
  }
}

const NARROWEST_PLOT = 316
const LETTER_WIDTH = 7
const NARROWEST_COLUMN = 12
const LETTERS_FROM = 7

export interface ChartBars {
  /** Strokes stand side by side with a short label below. Rows have the whole name and the value above each bar. */
  layout: 'strokes' | 'rows'
  bars: (ChartRow & { short: string; hot: boolean })[]
}

/** A stroke has no value and no sign, so it only shows short labels that fit at 360 and values from zero up. Other bars are rows. */
export function getChartBars(view: ChartView, shown: number): ChartBars {
  const rows = view.rows.slice(0, shown)
  const highest = Math.max(...view.rows.map(row => row.amount))
  const column = NARROWEST_PLOT / rows.length
  const initials = rows.length >= LETTERS_FROM && column >= NARROWEST_COLUMN && rows.every(row => /^\p{L}{1,4}\.?$/u.test(row.label))
  const fits = initials || rows.every(row => row.label.length * LETTER_WIDTH <= column)
  return {
    layout: fits && rows.every(row => row.amount >= 0) ? 'strokes' : 'rows',
    bars: rows.map(row => ({ ...row, short: initials ? row.label.slice(0, 1) : row.label, hot: row.amount === highest })),
  }
}
