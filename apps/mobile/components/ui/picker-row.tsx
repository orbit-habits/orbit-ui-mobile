import { FeedbackView, useRowPressFeedback, useSlotPressFeedback, useSurfaceFill, useSurfaceTint } from '@/hooks/use-row-feedback'
import { SPACING } from '@orbit/shared/theme'
import { useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { PressScale } from '@/components/motion/press-scale'
import * as Primitive from '@rn-primitives/toggle'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { Text } from '@/components/ui/text'
import { useThemeTokens } from '@/hooks/use-theme-tokens'

interface PickerRowProps {
  name: string
  selected: boolean
  proposed?: boolean
  disabled: boolean
  onToggle: () => void
  value: string
  valueHidden?: boolean
  children?: ReactNode
}

export function PickerRow({ name, selected, proposed = false, disabled, onToggle, value, valueHidden, children }: Readonly<PickerRowProps>) {
  const [clamped, setClamped] = useState(false)
  const tokens = useThemeTokens()
  const feedback = useRowPressFeedback(disabled)
  const slot = useSlotPressFeedback()
  const fill = useSurfaceFill(feedback.state, [slot.state], tokens.bgHover)
  const tint = useSurfaceTint(feedback.state, [slot.state], tokens)
  return (
    <View style={styles.row}>
      <FeedbackView pointerEvents="none" accessible={false} testID="picker-row-feedback" style={[StyleSheet.absoluteFill, { borderRadius: 12, outlineWidth: feedback.state.focused ? 2 : 0, outlineColor: tokens.fg1, outlineStyle: 'solid', outlineOffset: -2 }, fill]} />
      <Primitive.Root {...feedback.handlers} focusable={!disabled} pressed={selected} onPressedChange={onToggle} role={undefined} aria-checked={undefined} accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected, disabled }} disabled={disabled} style={[styles.rowMain, disabled ? styles.disabled : null]}>
        <PressScale pressed={feedback.state.pressed} disabled={disabled}>
          <PersonalText onClampedChange={setClamped} size="base" weight={400} tone={proposed ? 'fg3' : 'fg1'} pressTint={proposed ? tint : undefined}>{name}</PersonalText>
        </PressScale>
      </Primitive.Root>
      <View style={styles.rowActions}>
        <View accessibilityElementsHidden={valueHidden} importantForAccessibility={valueHidden ? 'no-hide-descendants' : 'auto'} style={styles.rowValue}>
          <Text role="meta" tone="fg2" fit="label">{value}</Text>
        </View>
        <View testID="picker-row-controls" {...slot.handlers} style={styles.rowControls}>
          <PersonalTextDetails iconOnly clamped={clamped}>{name}</PersonalTextDetails>
          {children}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { borderRadius: 12, minWidth: 0, paddingHorizontal: SPACING.s12, paddingVertical: SPACING.s8 },
  rowActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 48 },
  rowControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowValue: { flex: 1, minWidth: 0 },
  rowMain: { overflow: 'hidden', borderRadius: 12, minHeight: 48, minWidth: 0, paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s4, justifyContent: 'center' },
  disabled: { opacity: 0.4 },
})
