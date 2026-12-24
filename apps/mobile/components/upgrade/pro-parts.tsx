import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { titleStyle, kitType } from '@/lib/theme'
import { Check, X } from '@/components/ui/icons'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { useSceneAnchor } from '@/components/kit/scene-slot'

/** The benefits of Pro as a plain list. `off` marks what stops when Pro ends. */
export function HasList({ items, off = false, label }: Readonly<{ items: readonly string[]; off?: boolean; label: string }>) {
  const tokens = usePaperTokens()
  return (
    <View accessibilityLabel={label} style={styles.has}>
      {items.map((item) => (
        <View key={item} style={styles.hasRow}>
          {off ? <X size={16} strokeWidth={3} color={tokens.fg3} /> : <Check size={16} strokeWidth={3} color={tokens.fg1} />}
          <Text style={[kitType.value, styles.hasText, { color: off ? tokens.fg3 : tokens.fg1 }]}>{item}</Text>
        </View>
      ))}
    </View>
  )
}

/** One price as text. A line above it marks the chosen one, and Orbit stands on that line. */
export function Deal({ name, big, note, on, disabled, onPress }: Readonly<{ name: string; big: string; note: string; on: boolean; disabled?: boolean; onPress: () => void }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('deal', on ? 0 : 1)
  return (
    <Press ref={anchor} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: Boolean(disabled) }} accessibilityLabel={`${name}, ${big}, ${note}`} disabled={disabled} onPress={onPress} style={[styles.deal, { borderTopColor: on ? tokens.fg1 : tokens.trackEmpty, opacity: on ? 1 : 0.86 }]}>
      <Text style={[kitType.value, { color: tokens.fg1 }]}>{name}</Text>
      <Text style={[titleStyle(31), { color: tokens.fg1 }]}>{big}</Text>
      <Text style={[kitType.note, { color: tokens.fg2 }]}>{note}</Text>
    </Press>
  )
}

export function Deals({ children }: Readonly<{ children: ReactNode }>) {
  return <View accessibilityRole="radiogroup" style={styles.deals}>{children}</View>
}

/** A thin lane that fills with the part used. */
export function Lane({ value, label, left, right }: Readonly<{ value: number; label: string; left: string; right: string }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('lane')
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={`${label}: ${right}`} accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={styles.lane}>
      <View ref={anchor} collapsable={false} style={[styles.track, { backgroundColor: tokens.trackEmpty }]}>
        <View style={[styles.fill, { backgroundColor: tokens.fg1, width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }]} />
      </View>
      <View style={styles.laneText}>
        <Text style={[kitType.note, { color: tokens.fg3 }]}>{left}</Text>
        <Text style={[kitType.note, { color: tokens.fg3 }]}>{right}</Text>
      </View>
    </View>
  )
}

/** A plain word that opens a page: terms, privacy. */
export function PlanLink({ label, onPress }: Readonly<{ label: string; onPress: () => void }>) {
  const tokens = usePaperTokens()
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} style={styles.link}>
      <Text style={[kitType.note, { color: tokens.fg2, textDecorationLine: 'underline' }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  has: { gap: 12 },
  hasRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  hasText: { flex: 1, fontSize: 15, lineHeight: 20 },
  deals: { flexDirection: 'row', gap: 24 },
  deal: { flex: 1, gap: 4, paddingTop: 12, borderTopWidth: 2, minHeight: 48 },
  lane: { gap: 8 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  laneText: { flexDirection: 'row', justifyContent: 'space-between' },
})
