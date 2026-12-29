import { useEffect, useRef } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import type { NumberStepperProps } from '@orbit/shared/contracts/kit'
import { Minus, Plus } from '@/components/ui/icons'
import { FieldRevealGroup } from '@/components/ui/keyboard-reveal-group'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { SIZES } from './sizes'
import { ErrorText } from './words'

function Step({ label, disabled, onPress, children }: Readonly<{ label: string; disabled: boolean; onPress: () => void; children: React.ReactNode }>) {
  const tokens = usePaperTokens()
  return <Press pressScale={0.86} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={[styles.step, { backgroundColor: tokens.bgElev }, disabled ? styles.disabled : null]}>{children}</Press>
}

export function NumberStepper({ value, min = 1, max = Number.MAX_SAFE_INTEGER, unit, lessLabel, moreLabel, onChange, typing }: Readonly<NumberStepperProps>) {
  const tokens = usePaperTokens()
  const fieldRef = useRef<TextInput>(null)
  const focusRequest = typing?.focusRequest
  useEffect(() => { if (focusRequest) fieldRef.current?.focus() }, [focusRequest])
  const error = typing?.error
  return (
    <FieldRevealGroup style={styles.root}>
      <View style={styles.stepper}>
        <Step label={lessLabel} disabled={value <= min} onPress={() => onChange(value - 1)}><Minus size={24} strokeWidth={2} color={tokens.fg1} /></Step>
        {typing
          ? <TextInput ref={fieldRef} testID="stepper-number" maxFontSizeMultiplier={KIT_FONT_SCALE} accessibilityLabel={typing.label} accessibilityHint={error} returnKeyType={typing.enterKeyHint} keyboardType={typing.whole ? 'number-pad' : 'decimal-pad'} submitBehavior={typing.onSubmit ? 'submit' : undefined} placeholder="0" placeholderTextColor={tokens.fg3} value={typing.text} onChangeText={typing.onText} onSubmitEditing={typing.onSubmit} selectionColor={tokens.primary} style={[kitType.number, styles.number, { color: tokens.fg1 }]} />
          : <Text maxFontSizeMultiplier={KIT_FONT_SCALE} accessibilityLiveRegion="polite" accessibilityLabel={[value, unit].filter(Boolean).join(' ')} style={[kitType.number, styles.number, { color: tokens.fg1 }]}>{value}</Text>}
        <Step label={moreLabel} disabled={value >= max} onPress={() => onChange(value + 1)}><Plus size={24} strokeWidth={2} color={tokens.fg1} /></Step>
        {unit ? <Text accessible={false} importantForAccessibility="no" style={[kitType.lead, styles.unit, { color: tokens.fg2 }]}>{unit}</Text> : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </FieldRevealGroup>
  )
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: SIZES.stepper.gap },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  number: { minWidth: 55, textAlign: 'center', fontVariant: ['tabular-nums'] },
  unit: { flex: 1, marginLeft: SIZES.stepper.unit },
  disabled: { opacity: 0.4 },
})
