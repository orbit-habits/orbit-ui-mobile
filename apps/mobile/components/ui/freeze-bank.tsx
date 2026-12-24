import { SPACING } from '@orbit/shared/theme'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Skeleton } from '@/components/ui/skeleton'
import type { FreezeBankProps } from '@orbit/shared/contracts/display'
import { Snowflake } from '@/components/ui/icons'
import { ProgressBar } from '@/components/ui/progress-bar'
import { StreakLegend } from '@/components/ui/streak-legend'
import { StatTile } from '@/components/ui/stat-tile'
import { insetHairlineRing } from '@/components/ui/inset-hairline-ring'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function FreezeBank(props: Readonly<FreezeBankProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { width, fontScale } = useWindowDimensions()
  const loading = props.loadingLabel !== undefined
  const atCeiling = props.banked >= props.ceiling

  return (
    <View testID="freeze-bank" accessible={loading} accessibilityState={{ busy: loading }} accessibilityLabel={props.loadingLabel} style={styles.root}>
      <View accessibilityElementsHidden={loading} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'} pointerEvents={loading ? 'none' : 'auto'} style={loading && styles.hidden}><StreakLegend inSheet={props.inSheet} words={props.words} /></View>
      <View accessibilityElementsHidden={loading} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'} style={[styles.figureRow, width / fontScale < 360 && styles.stacked, loading && styles.hidden]}>
        <View style={styles.figureBlock}><StatTile value={props.longestValue} label={props.longestLabel} /></View>
        <View style={styles.figureBlock}><StatTile value={props.tierValue} label={props.tierLabel} /></View>
      </View>
      <View accessibilityElementsHidden={loading} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'} style={[props.inSheet ? styles.sheetBookkeeping : [styles.card, { backgroundColor: tokens.bgCard, outlineColor: tokens.hairlineGhost }], loading && styles.hidden]}>
        <View style={[styles.bookkeepingRow, width / fontScale < 360 && styles.stacked]}>
          <View style={styles.figureBlock}>
            <Text style={[styles.figure, { color: tokens.fg1 }]}>{props.banked} <Text style={[styles.denominator, { fontFamily: 'SpaceGrotesk_500Medium', color: tokens.fg3 }]}>/ {props.ceiling}</Text></Text>
            <Text style={[styles.meta, { color: tokens.fg3 }]}>{props.words.bankedLabel}</Text>
          </View>
          <View style={styles.figureBlock}>
            <Text style={[styles.figure, { color: tokens.fg1 }]}>{props.usedThisMonth}</Text>
            <Text style={[styles.meta, { color: tokens.fg3 }]}>{props.words.usedLabel}</Text>
          </View>
        </View>
        {!atCeiling ? (
          <View style={styles.copy}>
            <View style={styles.progressHeader}>
              <Text style={[styles.progressLabel, { color: tokens.fg2 }]}>{props.words.nextLabel}</Text>
              <Text style={[styles.meta, { color: tokens.fg3 }]}>{props.words.nextFreezeProgress}</Text>
            </View>
            <ProgressBar value={props.daysTowardNext} max={props.earnRateDays} label={props.words.nextProgressLabel} />
          </View>
        ) : null}
      </View>
      <View accessibilityElementsHidden={loading} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'} style={[styles.copy, loading && styles.hidden]}>
        <Text style={[styles.protectedTitle, { color: tokens.fg2 }]}>{props.words.protectedLabel}</Text>
        {props.protectedDays.length === 0 ? <Text style={[styles.denominator, { color: tokens.fg3 }]}>{props.words.protectedEmpty}</Text> : props.protectedDays.map((day) => (
          <View key={day.id} style={styles.protectedRow}>
            <Snowflake size={16} strokeWidth={2} color={tokens.statusFrozen} />
            <Text style={[styles.protectedDate, { color: tokens.fg2 }]}>{day.dateLabel}</Text>
            <Text style={[styles.meta, { color: tokens.fg3 }]}>{day.isToday ? props.words.protectedToday : props.words.protectedDay}</Text>
          </View>
        ))}
      </View>
      {loading ? <View pointerEvents="none" style={StyleSheet.absoluteFill}><Skeleton variant="fill" grouped /></View> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 16 },
  hidden: { opacity: 0 },
  meta: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16 },
  sheetBookkeeping: { gap: 8 },
  card: { borderRadius: 20, ...insetHairlineRing, gap: 12, padding: SPACING.s16 },
  stacked: { flexDirection: 'column' },
  figureRow: { flexDirection: 'row', gap: 16 },
  bookkeepingRow: { flexDirection: 'row', gap: 12 },
  figureBlock: { flex: 1, minWidth: 0, gap: 4 },
  figure: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 22, fontVariant: ['tabular-nums'], lineHeight: 28 },
  denominator: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  copy: { gap: 4 },
  progressHeader: { alignItems: 'baseline', flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  progressLabel: { flexGrow: 1, flexShrink: 0, maxWidth: '100%', fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  protectedTitle: { fontFamily: 'Geist_500Medium', fontSize: 14, lineHeight: 20 },
  protectedRow: { alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 28 },
  protectedDate: { flex: 1, fontFamily: 'Geist_400Regular', fontSize: 12, fontVariant: ['tabular-nums'], lineHeight: 16 },
})
