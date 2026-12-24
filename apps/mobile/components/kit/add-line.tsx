import { StyleSheet, Text, View } from 'react-native'
import type { AddLineProps } from '@orbit/shared/contracts/kit'
import { Plus } from '@/components/ui/icons'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'

/** A line that looks like an empty field and adds one more line to a list. */
export function AddLine({ label, disabled = false, onAdd }: Readonly<AddLineProps>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('plus', 0)
  return (
    <Press ref={anchor} collapsable={false} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onAdd}
      style={[styles.line, { borderBottomColor: tokens.hairlineStrong }, disabled ? styles.disabled : null]}>
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.lead, { color: tokens.fg3 }]}>{label}</Text>
      <View><Plus size={20} strokeWidth={1.5} color={tokens.fg3} /></View>
    </Press>
  )
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, borderBottomWidth: SIZES.field.line },
  disabled: { opacity: 0.5 },
})
