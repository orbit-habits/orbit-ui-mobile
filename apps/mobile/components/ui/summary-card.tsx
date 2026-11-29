import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Chip } from '@/components/ui/chip'
import { ChevronRight } from '@/components/ui/icons'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { Proposed } from '@/components/ui/proposed'
import { Skeleton } from '@/components/ui/skeleton'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export interface SummaryChipValue {
  key: string
  /** The name of the value. It joins the accessible name and never shows on the screen. */
  label: string
  value: string
  /** A value with no press is read only. */
  onPress?: () => void
  proposed?: boolean
  /** A locked value shows disabled and adds the locked word to its accessible name. */
  locked?: boolean
}

interface SummaryCardProps {
  lead?: ReactNode
  title: string
  titleLabel: string
  onTitlePress: () => void
  chips: readonly SummaryChipValue[]
  proposedLabel: string
  lockedLabel: string
}

/** The summary of a guided flow: the title on top and each value as a chip. A press on a value opens its step. */
export function SummaryCard({ lead, title, titleLabel, onTitlePress, chips, proposedLabel, lockedLabel }: Readonly<SummaryCardProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return (
    <View style={[styles.card, { backgroundColor: tokens.bgCard }]}>
      {lead ? <View style={styles.lead}>{lead}</View> : null}
      <MotionPressable focusInset accessibilityRole="button" accessibilityLabel={`${titleLabel}, ${title}`} onPress={onTitlePress} style={styles.titleButton}>
        <Text style={[styles.title, { color: tokens.fg1 }]}>{title}</Text>
      </MotionPressable>
      <View style={styles.chips}>
        {chips.map(({ key, label, value, onPress, proposed = false, locked = false }) => (
          <View key={key} style={styles.chipCell}>
            <Proposed proposed={proposed} scope="chip" label={proposedLabel}>
              <Chip whole disabled={locked} onPress={locked ? undefined : onPress} accessibilityLabel={locked ? `${label}, ${value}, ${lockedLabel}` : `${label}, ${value}`}>{value}</Chip>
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
      <ChevronRight color={tokens.fg2} size={20} />
    </MotionPressable>
  )
}

/** The shape of the card and of the link row while the stored values load. */
export function SummaryCardSkeleton() {
  return (
    <>
      <View style={styles.skeletonCard}><Skeleton variant="fill" grouped /></View>
      <View style={styles.skeletonLink}><Skeleton variant="fill" grouped /></View>
    </>
  )
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', gap: 16, borderRadius: 20, paddingVertical: 24, paddingHorizontal: 16 },
  lead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  titleButton: { alignSelf: 'stretch', minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center', fontFamily: 'Geist_500Medium', fontSize: 22, lineHeight: 28 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chipCell: { maxWidth: '100%' },
  link: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  linkLabel: { flexShrink: 1, textAlign: 'center', fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 24 },
  skeletonCard: { height: 200, borderRadius: 20, overflow: 'hidden' },
  skeletonLink: { height: 48, borderRadius: 12, overflow: 'hidden' },
})
