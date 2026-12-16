import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { PROPOSED_RADIUS } from '@orbit/shared/contracts/blocks'
import type { OptionCardProps } from '@orbit/shared/contracts/flow'
import { createOptionReasons, type ReportOptionReason } from '@orbit/shared/hooks'
import { SHORT_PHONE_HEIGHT, SMALL_PILL_VISIBLE_MIN, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { SkeletonFace } from '@/components/ui/skeleton'
import { useFlowLook } from '@/components/ui/flow-look'
import { Text as FitText } from '@/components/ui/text'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const OptionReasonContext = createContext<ReportOptionReason | null>(null)
const { useReportedReason, useOptionReasons } = createOptionReasons({ useCallback, useEffect, useId, useState })

function useWideOptionGrid() {
  return useWindowDimensions().width >= WIDE_DESKTOP_BREAKPOINT
}

function useShortPhone() {
  const { width, height } = useWindowDimensions()
  return width < WIDE_DESKTOP_BREAKPOINT && height <= SHORT_PHONE_HEIGHT
}

/** The style of every grid that holds quick options: one full-width column below 1024, and a 2 column grid at 1024 and above. */
export function useOptionGridStyle() {
  const short = useShortPhone()
  if (useWideOptionGrid()) return styles.gridWide
  return short ? [styles.gridColumn, styles.gridColumnShort] : styles.gridColumn
}

/** The quick options of one question: one full-width column below 1024, and a 2 column grid at 1024 and above. A disabled option reports its reason here, and the group shows each different reason once, centred, 8 under the grid. */
export function OptionGroup({ children }: Readonly<{ children: ReactNode }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { report, shown } = useOptionReasons()
  const gridStyle = useOptionGridStyle()
  return (
    <View testID="option-group" style={styles.group}>
      <OptionReasonContext value={report}>
        <View style={gridStyle}>{children}</View>
      </OptionReasonContext>
      {shown.map((reason) => <Text key={reason} testID="option-group-reason" style={[styles.reason, { color: tokens.fg3 }]}>{reason}</Text>)}
    </View>
  )
}

function OptionCardLabel({ label, wide, personal, proposed }: Readonly<{ label: string; wide: boolean; personal: boolean; proposed: boolean }>) {
  const tone = proposed ? 'fg3' : 'fg1'
  if (personal) return <FitText role="row" fit="user" lines={wide ? 1 : 2} align="center" tone={tone}>{label}</FitText>
  return <FitText role="row" fit="label" align="center" tone={tone}>{label}</FitText>
}

/** A quick option. A press answers. Selection takes the `--primary` ring and focus takes the `--fg-1` ring. A proposed option is Orbit's guess: it keeps its size and draws the dashed outline inside its own card, with the label in `--fg-3`. An app label renders through `Text fit="label"`: it holds one line at its natural width and never ends in an ellipsis. A personal option renders its label through `Text fit="user"` and ends in a tail ellipsis after two lines, or after one line when `wide` is set; its accessible name keeps the full label. An option that waits for its own request keeps its label over the skeleton face. */
export function OptionCard({ label, selected = false, disabled = false, disabledReason, loading = false, wide = false, personal = false, proposed, leading, onSelect, onHighlight }: Readonly<OptionCardProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const control = useRef<View>(null)
  const { lookAtControl, lookAway, wide: flowWide } = useFlowLook()
  const wideGrid = useWideOptionGrid()
  const short = useShortPhone()
  const reason = disabled && disabledReason ? disabledReason : null
  const inGroup = useReportedReason(useContext(OptionReasonContext), reason)
  return (
    <View style={[styles.wrapper, wideGrid && !wide ? styles.wrapperWide : null]}>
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
        style={({ pressed }) => [styles.card, flowWide ? styles.cardCompact : null, short ? styles.cardShort : null, leading ? styles.cardLeading : null, { backgroundColor: pressed ? tokens.bgHover : tokens.bgCard }, disabled && !loading ? styles.disabled : null]}
      >
        {loading ? <SkeletonFace tokens={tokens} /> : null}
        {proposed ? <View
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          testID="option-card-proposed-outline"
          style={[styles.proposedOutline, { borderColor: tokens.hairlineStrong }]}
        /> : null}
        {leading ? <View accessible={false} importantForAccessibility="no-hide-descendants" testID="option-card-leading">{leading}</View> : null}
        <OptionCardLabel label={label} wide={wide} personal={personal} proposed={Boolean(proposed)} />
      </MotionPressable>
      {reason && !inGroup ? <Text style={[styles.reason, { color: tokens.fg3 }]}>{reason}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  group: { width: '100%', gap: 8 },
  gridColumn: { width: '100%', flexDirection: 'column', gap: 12 },
  gridColumnShort: { gap: 8 },
  gridWide: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  wrapper: { width: '100%', gap: 4, minWidth: 0 },
  wrapperWide: { width: '48%' },
  card: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 20, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 12 },
  // eslint-disable-next-line local/spacing-scale -- The icon to label gap of a quick option is 10 by the guided flow design.
  cardLeading: { flexDirection: 'row', gap: 10 },
  cardCompact: { minHeight: SMALL_PILL_VISIBLE_MIN, paddingVertical: 8 },
  cardShort: { minHeight: 48 },
  disabled: { opacity: 0.5 },
  proposedLabel: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  proposedOutline: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: PROPOSED_RADIUS.block, borderStyle: 'dashed', borderWidth: 1 },
  reason: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16, textAlign: 'center' },
})
