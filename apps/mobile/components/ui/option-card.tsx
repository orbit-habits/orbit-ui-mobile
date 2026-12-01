import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { PROPOSED_RADIUS } from '@orbit/shared/contracts/blocks'
import type { OptionCardProps } from '@orbit/shared/contracts/flow'
import { createOptionReasons, type ReportOptionReason } from '@orbit/shared/hooks'
import { SMALL_PILL_VISIBLE_MIN } from '@orbit/shared/theme'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { SkeletonFace } from '@/components/ui/skeleton'
import { useFlowLook } from '@/components/ui/flow-look'
import { Text as FitText } from '@/components/ui/text'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const OptionReasonContext = createContext<ReportOptionReason | null>(null)
const { useReportedReason, useOptionReasons } = createOptionReasons({ useCallback, useEffect, useId, useState })

/** The grid of the quick options of one question. A disabled option reports its reason here, and the group shows each different reason once, centred, 8 under the grid. */
export function OptionGroup({ children }: Readonly<{ children: ReactNode }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { report, shown } = useOptionReasons()
  return (
    <View testID="option-group" style={styles.group}>
      <OptionReasonContext value={report}>
        <View style={optionGridStyle}>{children}</View>
      </OptionReasonContext>
      {shown.map((reason) => <Text key={reason} testID="option-group-reason" style={[styles.reason, { color: tokens.fg3 }]}>{reason}</Text>)}
    </View>
  )
}

/** A quick option. A press answers. Selection takes the `--primary` ring and focus takes the `--fg-1` ring. A proposed option is Orbit's guess: it keeps its size and draws the dashed outline inside its own card, with the label in `--fg-3`. An app label holds one whole line. A personal label ends in an ellipsis after two lines, or after one line in a wide option; the accessible name keeps the full label. An option that waits for its own request keeps its label over the skeleton face. */
export function OptionCard({ label, selected = false, disabled = false, disabledReason, loading = false, wide = false, personal = false, proposed, onSelect, onHighlight }: Readonly<OptionCardProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const control = useRef<View>(null)
  const { lookAtControl, lookAway, wide: flowWide } = useFlowLook()
  const reason = disabled && disabledReason ? disabledReason : null
  const inGroup = useReportedReason(useContext(OptionReasonContext), reason)
  return (
    <View style={[styles.wrapper, wide ? styles.wide : null]}>
      {proposed ? <Text accessible accessibilityLabel={proposed.label} style={styles.proposedLabel} testID="option-card-proposed-label">{proposed.label}</Text> : null}
      <MotionPressable
        ref={control}
        focusInset
        selectionRingWidth={2}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected, disabled: disabled || loading, busy: loading }}
        disabled={disabled || loading}
        testID="option-card"
        onPress={onSelect}
        onFocus={() => { lookAtControl(control); onHighlight?.(true) }}
        onBlur={() => { lookAway(); onHighlight?.(false) }}
        style={({ pressed }) => [styles.card, flowWide ? styles.cardCompact : null, { backgroundColor: pressed ? tokens.bgHover : tokens.bgCard }, disabled && !loading ? styles.disabled : null]}
      >
        {loading ? <SkeletonFace tokens={tokens} /> : null}
        {proposed ? <View
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          testID="option-card-proposed-outline"
          style={[styles.proposedOutline, { borderColor: tokens.hairlineStrong }]}
        /> : null}
        <FitText role="row" fit={personal ? 'user' : 'label'} lines={wide ? 1 : 2} align="center" tone={proposed ? 'fg3' : 'fg1'}>{label}</FitText>
      </MotionPressable>
      {reason && !inGroup ? <Text style={[styles.reason, { color: tokens.fg3 }]}>{reason}</Text> : null}
    </View>
  )
}

/** The two-column grid that holds the quick options of one question. */
export const optionGridStyle = StyleSheet.create({ grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 } }).grid

const styles = StyleSheet.create({
  group: { width: '100%', gap: 8 },
  wrapper: { width: '48%', gap: 4, minWidth: 0 },
  wide: { width: '100%' },
  card: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 20, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 12 },
  cardCompact: { minHeight: SMALL_PILL_VISIBLE_MIN, paddingVertical: 8 },
  disabled: { opacity: 0.5 },
  proposedLabel: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  proposedOutline: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: PROPOSED_RADIUS.block, borderStyle: 'dashed', borderWidth: 1 },
  reason: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16, textAlign: 'center' },
})
