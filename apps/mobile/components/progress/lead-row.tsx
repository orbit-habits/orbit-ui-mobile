import { StyleSheet, Text, View } from 'react-native'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'

/** A row that names a place: its name is large, its value is small, and the whole line is the way in. With no place to open, the row only says its value. */
export function LeadRow({ title, value, onPress, index }: Readonly<{ title: string; value?: string; onPress?: () => void; index: number }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('cell', index)
  const row = (
      <View ref={anchor} collapsable={false} style={styles.row}>
        <Text style={[kitType.bandTitle, { color: tokens.fg1, flex: 1 }]}>{title}</Text>
        {value ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{value}</Text> : null}
      </View>
  )
  if (!onPress) return <View accessible accessibilityLabel={title} accessibilityValue={value ? { text: value } : undefined}>{row}</View>
  return <Press accessibilityRole="button" accessibilityLabel={title} accessibilityValue={value ? { text: value } : undefined} onPress={onPress} pressScale={0.98}>{row}</Press>
}

const styles = StyleSheet.create({ row: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12 } })
