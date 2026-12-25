import { describe, expect, it } from 'vitest'
import { CHART_PLOT_HEIGHT, getChartBars, getChartView } from '../chat/chart-card-core'
import type { ChartBlock } from '../types/chat'

const chart = (kind: ChartBlock['kind'], values: number[], unit?: string): ChartBlock => ({
  kind, title: ' Pages ', unit, points: values.map((value, index) => ({ label: `p${index}`, value })),
})
const bars = (values: number[]) => getChartView(chart('bar', values), 'en').rows.map(row => [row.startPercent, row.sizePercent])

describe('chart view', () => {
  it.each([
    { values: [5, 10], expected: [[0, 50], [0, 100]] },
    { values: [-5, 15], expected: [[0, 25], [25, 75]] },
    { values: [-10, -5], expected: [[0, 100], [50, 50]] },
    { values: [0, 0], expected: [[0, 0], [0, 0]] },
  ])('measures bars from zero: $values', ({ values, expected }) => {
    expect(bars(values)).toEqual(expected)
  })

  it.each([
    { name: 'a readable whole', values: [1, 3], kind: 'donut' },
    { name: 'a zero slice', values: [0, 3], kind: 'donut' },
    { name: 'too many slices', values: Array.from({ length: 9 }, () => 1), kind: 'bar' },
    { name: 'a negative value', values: [-1, 3], kind: 'bar' },
    { name: 'an empty total', values: [0, 0], kind: 'bar' },
  ])('shows a donut as $kind for $name', ({ values, kind }) => {
    expect(getChartView(chart('donut', values), 'en').kind).toBe(kind)
  })

  it('draws a full ring for one value and one arc for each other slice', () => {
    expect(getChartView(chart('donut', [0, 3]), 'en').slices.map(slice => [slice.key, slice.path.match(/A /g)?.length])).toEqual([[1, 2]])
    const slices = getChartView(chart('donut', [3, 1]), 'en').slices
    expect(slices.map(slice => slice.opacity)).toEqual([1, 0.25])
    expect(slices.map(slice => slice.path.includes(' 0 1 1 '))).toEqual([true, false])
  })

  it.each([
    { values: [1, 3, 2], ys: [CHART_PLOT_HEIGHT - 8, 8, CHART_PLOT_HEIGHT / 2] },
    { values: [4, 4, 4], ys: [CHART_PLOT_HEIGHT / 2, CHART_PLOT_HEIGHT / 2, CHART_PLOT_HEIGHT / 2] },
  ])('keeps the line inside its plot: $values', ({ values, ys }) => {
    const { line } = getChartView(chart('line', values), 'en')
    expect(line.map(point => point.y)).toEqual(ys)
    expect(line.map(point => point.x)).toEqual(['2%', '50%', '98%'])
  })

  it.each([
    { locale: 'en', unit: '%', value: '1,234.57%', caption: null, spoken: '1,234.57%' },
    { locale: 'pt-BR', unit: '%', value: '1.234,57%', caption: null, spoken: '1.234,57%' },
    { locale: 'pt-BR', unit: 'km', value: '1.234,57', caption: 'km', spoken: '1.234,57 km' },
    { locale: 'en', unit: undefined, value: '1,234.57', caption: null, spoken: '1,234.57' },
  ])('writes numbers for $locale with unit $unit', ({ locale, unit, value, caption, spoken }) => {
    const view = getChartView(chart('bar', [1234.567, 1], unit), locale)
    expect(view.rows[0]!.value).toBe(value)
    expect(view.unit).toBe(caption)
    expect(view.summary).toMatchObject({ count: 2, highLabel: 'p0', high: spoken, lowLabel: 'p1' })
    expect(view.title).toBe('Pages')
  })

  it.each([
    { name: 'a week as initials', labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], layout: 'strokes', first: 'M' },
    { name: 'a few short names whole', labels: ['Aug', 'Sep', 'Oct'], layout: 'strokes', first: 'Aug' },
    { name: 'days of the month whole, because their first digit says nothing', labels: Array.from({ length: 10 }, (_, day) => `${day + 10}`), layout: 'strokes', first: '10' },
    { name: 'many habit names as rows', labels: ['Read', 'Run in the park', 'Reply', 'Review', 'Rest', 'Row', 'Relax'], layout: 'rows', first: 'Read' },
    { name: 'long names as rows', labels: ['Read 10 pages before bed', 'Run in the park'], layout: 'rows', first: 'Read 10 pages before bed' },
    { name: 'too many strokes for one line as rows', labels: Array.from({ length: 30 }, () => 'Mon'), layout: 'rows', first: 'Mon' },
  ])('shows $name', ({ labels, layout, first }) => {
    const view = getChartView({ kind: 'bar', title: 'Pages', points: labels.map((label, value) => ({ label, value })) }, 'en')
    const bars = getChartBars(view, labels.length)
    expect(bars.layout).toBe(layout)
    expect(bars.bars[0]!.short).toBe(first)
  })

  it('shows a value below zero as a row, and marks the highest value and not the longest bar', () => {
    const bars = getChartBars(getChartView(chart('bar', [12, -20, 8]), 'en'), 3)
    expect(bars.layout).toBe('rows')
    expect(bars.bars.map(bar => bar.hot)).toEqual([true, false, false])
  })

  it('marks each highest value of the whole chart, and no bar when the highest one is not shown yet', () => {
    const hot = (values: number[], shown: number) => getChartBars(getChartView(chart('bar', values), 'en'), shown).bars.map(bar => bar.hot)
    expect(hot([5, 8, 8], 3)).toEqual([false, true, true])
    expect(hot([5, 8, 9], 2)).toEqual([false, false])
    expect(hot([5, 8, 9], 3)).toEqual([false, false, true])
  })
})
