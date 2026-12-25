import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Line, Path } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import {
  CHART_DONUT_SIZE, CHART_DONUT_WIDTH, CHART_LINE_WIDTH, CHART_PAGE_SIZE, CHART_PLOT_HEIGHT, getChartBars, getChartView, type ChartBars, type ChartView,
} from '@orbit/shared/chat/chart-card-core'
import type { ChartBlock } from '@orbit/shared/types/chat'
import { IconButton } from '@/components/ui/icon-button'
import { ChevronDown } from '@/components/ui/icons'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { BlockFrame } from './read-block-frame'

type PlotProps = Readonly<{ view: ChartView; tokens: AppTokensV2 }>

function LinePlot({ view, tokens }: PlotProps) {
  const first = view.rows[0]!
  const last = view.rows.at(-1)!
  const end = view.line.at(-1)!
  return <View style={styles.plot}>
    <View style={styles.lineRow}>
      <View style={styles.scale}>
        <Text style={[styles.scaleText, { color: tokens.fg3 }]}>{view.high}</Text>
        {view.high === view.low ? null : <Text style={[styles.scaleText, { color: tokens.fg3 }]}>{view.low}</Text>}
      </View>
      <View style={styles.linePlot}>
        <Svg width="100%" height={CHART_PLOT_HEIGHT}>
          {view.line.slice(1).map((point, index) => <Line key={index} x1={view.line[index]!.x} y1={view.line[index]!.y} x2={point.x} y2={point.y}
            stroke={tokens.primary} strokeWidth={CHART_LINE_WIDTH} strokeLinecap="round" />)}
          <Circle cx={end.x} cy={end.y} r={4} fill={tokens.primary} />
        </Svg>
      </View>
    </View>
    <View style={styles.ends}>
      {[first, last].map((row, index) => <Text key={row.key} style={[styles.end, { color: tokens.fg3, textAlign: index === 1 ? 'right' : 'left' }]}>
        {row.label} <Text style={[styles.number, { color: tokens.primarySoft }]}>{row.value}</Text>
      </Text>)}
    </View>
  </View>
}

function DonutPlot({ view, tokens }: PlotProps) {
  return <View style={styles.donut}>
    <Svg width={CHART_DONUT_SIZE} height={CHART_DONUT_SIZE} viewBox={`0 0 ${CHART_DONUT_SIZE} ${CHART_DONUT_SIZE}`}>
      {view.slices.map(slice => <Path key={slice.key} d={slice.path} fill="none" stroke={tokens.primary} strokeOpacity={slice.opacity} strokeWidth={CHART_DONUT_WIDTH} />)}
    </Svg>
  </View>
}

function Strokes({ bars, tokens }: Readonly<{ bars: ChartBars['bars']; tokens: AppTokensV2 }>) {
  return <View testID="chart-strokes" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.strokes}>
    {bars.map(bar => <View key={bar.key} style={styles.stroke}>
      <View style={styles.strokeSpace}><View style={[styles.strokeBar, { height: `${Math.max(bar.sizePercent, 3)}%`, backgroundColor: bar.hot ? tokens.primary : tokens.fg1 }]} /></View>
      <Text style={[styles.strokeLabel, { color: tokens.fg3 }]}>{bar.short}</Text>
    </View>)}
  </View>
}

function ChartRows({ view, tokens, shown, bars }: PlotProps & Readonly<{ shown: number; bars: ChartBars | null }>) {
  return <View style={styles.rows}>
    {view.rows.slice(0, shown).map((row, index) => <View key={row.key} accessible accessibilityLabel={`${row.label}: ${row.value}`} style={styles.row}>
      <View style={styles.rowText}>
        {view.kind === 'donut' ? <View style={[styles.swatch, { backgroundColor: tokens.primary, opacity: row.opacity }]} /> : null}
        <Text style={[styles.label, { color: tokens.fg2 }]}>{row.label}</Text>
        <Text style={[styles.value, styles.number, { color: bars ? tokens.fg1 : tokens.primarySoft }]}>{row.value}</Text>
      </View>
      {bars?.layout === 'rows' ? <View style={styles.bar}><View style={[styles.barFill, { start: `${row.startPercent}%`, width: `${row.sizePercent}%`, backgroundColor: bars.bars[index]!.hot ? tokens.primary : tokens.fg1 }]} /></View> : null}
    </View>)}
  </View>
}

export function ChartCard({ chart }: Readonly<{ chart: ChartBlock }>) {
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const view = getChartView(chart, i18n.language)
  const [shown, setShown] = useState(view.firstRows)
  const bars = view.kind === 'bar' ? getChartBars(view, shown) : null
  return <View style={{ width: '100%' }}>
    <BlockFrame state="resting" title={view.title || t('chat.chart.title')} wrapTitle count={null} items={[]} body={<View style={styles.body}>
      <View testID={`chart-${view.kind}`} accessible accessibilityRole="image" accessibilityLabel={t(`chat.chart.summary.${view.kind}`, view.summary)} style={styles.plot}>
        {view.unit ? <Text style={[styles.unit, { color: tokens.fg3 }]}>{view.unit}</Text> : null}
        {view.kind === 'line' ? <LinePlot view={view} tokens={tokens} /> : null}
        {view.kind === 'donut' ? <DonutPlot view={view} tokens={tokens} /> : null}
      </View>
      {bars?.layout === 'strokes' ? <Strokes bars={bars.bars} tokens={tokens} /> : null}
      {shown > 0 ? <ChartRows view={view} tokens={tokens} shown={shown} bars={bars} /> : null}
    </View>} actions={shown < view.rows.length ? (
      <IconButton label={t('chat.chart.more')} onClick={() => setShown(count => count + CHART_PAGE_SIZE)}><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    ) : undefined} />
  </View>
}

const styles = StyleSheet.create({
  body: { minWidth: 0, gap: 12 },
  // WHY: TalkBack and VoiceOver skip a view with no height, and a bar chart with no unit draws nothing here. https://reactnative.dev/docs/accessibility
  plot: { minWidth: 0, minHeight: 1, gap: 8 },
  lineRow: { flexDirection: 'row', gap: 8 },
  scale: { justifyContent: 'space-between', alignItems: 'flex-end' },
  scaleText: { fontFamily: 'Geist_400Regular', fontSize: 12, fontVariant: ['tabular-nums'] },
  linePlot: { flex: 1, minWidth: 0 },
  ends: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },
  end: { flex: 1, minWidth: 0, fontFamily: 'Geist_400Regular', fontSize: 12 },
  donut: { alignItems: 'center' },
  rows: { minWidth: 0, gap: 12 },
  row: { minWidth: 0, gap: 4 },
  rowText: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  label: { flex: 1, minWidth: 0, fontFamily: 'Geist_400Regular', fontSize: 14 },
  value: { flexShrink: 0, fontFamily: 'Geist_400Regular', fontSize: 14 },
  number: { fontVariant: ['tabular-nums'] },
  unit: { fontFamily: 'Geist_400Regular', fontSize: 13 },
  bar: { height: 8 },
  barFill: { position: 'absolute', top: 0, bottom: 0, minWidth: 3, borderRadius: 4 },
  strokes: { flexDirection: 'row', height: 132, marginVertical: 4 },
  stroke: { flex: 1, alignItems: 'center' },
  strokeSpace: { flex: 1, width: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  strokeBar: { width: 8, borderRadius: 4, minHeight: 3 },
  strokeLabel: { height: 24, paddingTop: 4, fontFamily: 'Geist_400Regular', fontSize: 12 },
})
