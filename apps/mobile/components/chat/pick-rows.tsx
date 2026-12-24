import { StyleSheet, Text, View } from 'react-native'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { Check } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'
import { RowEmoji } from '@/components/kit/row-emoji'

const LEADING_EMOJI = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u

type PickRow = Readonly<{ id: string; label: string; description?: string; selected: boolean; disabled?: boolean }>

/** The things to pick: one column of rows, each with the emoji of the thing, its name and a circle. */
export function PickRows({ label, rows, onToggle }: Readonly<{ label: string; rows: readonly PickRow[]; onToggle: (id: string) => void }>) {
  const tokens = usePaperTokens()
  return <View accessibilityLabel={label}>
    {rows.map((row) => {
      const emoji = LEADING_EMOJI.exec(row.label)
      const name = emoji ? row.label.slice(emoji[0].length) : row.label
      return <Press key={row.id} accessibilityRole="checkbox" accessibilityLabel={[name, row.description].filter(Boolean).join(', ')} accessibilityState={{ checked: row.selected, disabled: Boolean(row.disabled) }} disabled={row.disabled} onPress={() => onToggle(row.id)} style={styles.row}>
        <RowEmoji>{emoji?.[1] ?? ''}</RowEmoji>
        <View style={styles.words}>
          <Text style={[kitType.row, { color: tokens.fg1 }]}>{name}</Text>
          {row.description ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{row.description}</Text> : null}
        </View>
        <View accessible={false} style={[styles.circle, row.selected ? { backgroundColor: tokens.fg1 } : { borderColor: tokens.fg3, borderWidth: 2 }]}>
          {row.selected ? <Check size={16} strokeWidth={3.2} color={tokens.bg} accessible={false} /> : null}
        </View>
      </Press>
    })}
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  words: { flex: 1, minWidth: 0 },
  circle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
})
