import { StyleSheet, Text, TextInput, View } from 'react-native'
import type { NumberStepperProps } from '@orbit/shared/contracts/kit'
import { Minus, Plus } from '@/components/ui/icons'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { SIZES } from './sizes'

function Step({ label, disabled, onPress, children }: Readonly<{ label: string; disabled: boolean; onPress: () => void; children: React.ReactNode }>) {
  const tokens = usePaperTokens()
  return <Press pressScale={0.86} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[styles.step, { backgroundColor: tokens.bgElev }, disabled ? styles.disabled : null]}>{children}</Press>
}

export function NumberStepper({ value, min = 1, max = Number.MAX_SAFE_INTEGER, unit, lessLabel, moreLabel, onChange, typing }: Readonly<NumberStepperProps>) {
  const tokens = usePaperTokens()
  return (
    <View style={styles.stepper}>
      <Step label={lessLabel} disabled={value <= min} onPress={() => onChange(value - 1)}><Minus size={24} strokeWidth={2} color={tokens.fg1} /></Step>
      {typing
        ? <TextInput maxFontSizeMultiplier={KIT_FONT_SCALE} accessibilityLabel={typing.label} keyboardType={typing.whole ? 'number-pad' : 'decimal-pad'} placeholder="0" placeholderTextColor={tokens.fg3} value={typing.text} onChangeText={typing.onText} onSubmitEditing={typing.onSubmit} selectionColor={tokens.primary} style={[kitType.number, styles.number, { color: tokens.fg1 }]} />
        : <Text maxFontSizeMultiplier={KIT_FONT_SCALE} accessibilityLiveRegion="polite" accessibilityLabel={[value, unit].filter(Boolean).join(' ')} style={[kitType.number, styles.number, { color: tokens.fg1 }]}>{value}</Text>}
      <Step label={moreLabel} disabled={value >= max} onPress={() => onChange(value + 1)}><Plus size={24} strokeWidth={2} color={tokens.fg1} /></Step>
      {unit ? <Text accessible={false} importantForAccessibility="no" style={[kitType.lead, styles.unit, { color: tokens.fg2 }]}>{unit}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SIZES.stepper.gap },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  number: { minWidth: 55, textAlign: 'center', fontVariant: ['tabular-nums'] },
  // WHY: a text that takes only its own width lost its last word on Android, because the drawn text is wider than the measured one. The text takes the rest of the row. https://reactnative.dev/docs/layout-props#flex
  unit: { flex: 1, marginLeft: SIZES.stepper.unit },
  disabled: { opacity: 0.4 },
})
