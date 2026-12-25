import { StyleSheet, Text, View } from 'react-native'
import type { ChoiceRowProps } from '@orbit/shared/contracts/kit'
import { Check } from '@/components/ui/icons'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'

/** One line of a choice. The words stand at the left and a circle at the right shows the choice. */
export function ChoiceRow({ label, note, selected, multiple = false, personal = false, mark, disabled = false, onSelect }: Readonly<ChoiceRowProps>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('row', 0)
  return (
    <Press ref={anchor} collapsable={false} accessibilityRole={multiple ? 'checkbox' : 'radio'} accessibilityLabel={[label, note].filter(Boolean).join(', ')}
      accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={onSelect} style={[styles.row, disabled ? styles.disabled : null]}>
      {mark}
      <View style={styles.words}>
        <Text maxFontSizeMultiplier={KIT_FONT_SCALE} numberOfLines={personal ? 2 : undefined} style={[kitType.answer, { color: tokens.fg1 }]}>{label}</Text>
        {note ? <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.note, { color: tokens.fg3 }]}>{note}</Text> : null}
      </View>
      <View style={[styles.circle, selected ? { backgroundColor: tokens.fg1 } : { borderWidth: 2, borderColor: tokens.trackEmpty }]}>{selected ? <Check size={16} strokeWidth={3} color={tokens.bg} /> : null}</View>
    </Press>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.cell.gap, minHeight: SIZES.cell.height, paddingVertical: SIZES.cell.block },
  words: { flex: 1, minWidth: 0 },
  circle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
})
