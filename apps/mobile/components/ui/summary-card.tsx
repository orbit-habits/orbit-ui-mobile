import type { ReactNode } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { SHORT_PHONE_HEIGHT, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { Chip } from '@/components/ui/chip'
import { ChevronRight } from '@/components/ui/icons'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { Proposed } from '@/components/ui/proposed'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

/** One summary value. `label` names the value in the accessible name only. A value with no `onPress` is a read-only chip. A locked value shows disabled and adds the locked word. A `wrap` value holds text that the person wrote, so its chip can wrap inside the card. */
export type SummaryChipValue = Readonly<{ key: string; label: string; value: string; leading?: ReactNode; onPress?: () => void; proposed?: boolean; locked?: boolean; wrap?: boolean }>
type SummaryCardProps = Readonly<{ lead: ReactNode; title: string; titleLabel: string; onTitlePress: () => void; chips: readonly SummaryChipValue[]; proposedLabel: string; lockedLabel: string }>

/** The summary of a guided flow: the title on top and each value as a chip. A press on a value opens its step. */
export function SummaryCard({ lead, title, titleLabel, onTitlePress, chips, proposedLabel, lockedLabel }: SummaryCardProps) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { width, height } = useWindowDimensions()
  const short = width < WIDE_DESKTOP_BREAKPOINT && height <= SHORT_PHONE_HEIGHT
  return (
    <View testID="summary-card" style={[styles.card, short ? styles.cardShort : null, { backgroundColor: tokens.bgCard }]}>
      {lead ? <View style={styles.lead}>{lead}</View> : null}
      <MotionPressable focusInset accessibilityRole="button" accessibilityLabel={`${titleLabel}, ${title}`} onPress={onTitlePress} style={styles.titleButton}>
        <Text style={[styles.title, { color: tokens.fg1 }]}>{title}</Text>
      </MotionPressable>
      <View style={styles.chips}>
        {chips.map(({ key, label, value, leading, onPress, proposed = false, locked = false, wrap = false }) => (
          <View key={key} style={wrap ? styles.wrapCell : styles.chipCell}>
            <Proposed proposed={proposed} scope="chip" label={proposedLabel}>
              <Chip whole={!wrap} wrap={wrap} leading={leading ? <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.icon}>{leading}</View> : undefined} disabled={locked} onPress={locked ? undefined : onPress} accessibilityLabel={locked ? `${label}, ${value}, ${lockedLabel}` : `${label}, ${value}`}>{value}</Chip>
            </Proposed>
          </View>
        ))}
      </View>
    </View>
  )
}

/** One centred link row under the card. */
export function SummaryLink({ label, onPress }: Readonly<{ label: string; onPress: () => void }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return (
    <MotionPressable focusInset accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.link}>
      <Text style={[styles.linkLabel, { color: tokens.fg2 }]}>{label}</Text>
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.linkIcon}>
        <ChevronRight color={tokens.fg2} size={20} />
      </View>
    </MotionPressable>
  )
}

const styles = StyleSheet.create({
  card: { width: '100%', alignItems: 'center', gap: 16, borderRadius: 20, paddingVertical: 24, paddingHorizontal: 16 },
  cardShort: { gap: 8, paddingVertical: 16 },
  lead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  titleButton: { width: '100%', alignSelf: 'stretch', minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  title: { width: '100%', textAlign: 'center', fontFamily: 'Geist_500Medium', fontSize: 22, lineHeight: 28 },
  chips: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chipCell: { flexShrink: 0 },
  wrapCell: { flexShrink: 1, maxWidth: '100%' },
  link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  linkLabel: { flexShrink: 1, textAlign: 'center', fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 24 },
  linkIcon: { width: 20, height: 20 },
  icon: { width: 16, height: 16 },
})
