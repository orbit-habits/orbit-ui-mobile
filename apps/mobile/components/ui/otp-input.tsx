import type { OtpInputProps } from '@orbit/shared/contracts/forms'
import { useEffect, useMemo, useRef, useState } from 'react'
import { TypedTextInput } from './typed-text-input'
import { Platform, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native'
import { SIZES } from '@/components/kit/sizes'
import { createTokensV2, kitType } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export function OtpInput({
  label,
  value,
  onChange,
  onComplete,
  onBlur,
  focusRequest,
  error,
  hint,
  disabled = false,
  autoFocus = true,
  length = 6,
}: Readonly<OtpInputProps>) {
  const inputRef = useRef<TextInput>(null)
  const { fontScale } = useWindowDimensions()
  const [focused, setFocused] = useState(false)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const digits = value.slice(0, length).split('')
  const activeIndex = Math.min(value.length, length - 1)

  function handleChange(nextValue: string) {
    const sanitizedValue = nextValue.replace(/\D/g, '').slice(0, length)
    onChange(sanitizedValue)
    if (sanitizedValue.length === length) onComplete?.(sanitizedValue)
  }

  useEffect(() => {
    if (focusRequest === undefined && error) inputRef.current?.focus()
  }, [error, focusRequest])

  useEffect(() => {
    if (focusRequest) inputRef.current?.focus()
  }, [focusRequest])

  return (
    <View style={styles.root}>
      <View style={styles.cellRow}>
        <TypedTextInput
          ref={inputRef}
          value={value}
          onChangeText={handleChange}
          onFocus={() => { setFocused(true); }}
          onBlur={() => { setFocused(false); onBlur?.() }}
          editable={!disabled}
          keyboardType="number-pad"
          textContentType={Platform.OS === 'ios' ? 'oneTimeCode' : undefined}
          autoComplete={Platform.OS === 'android' ? 'email-otp' : undefined}
          autoFocus={autoFocus}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          accessibilityState={{ disabled }}
          mirrored
          style={styles.realInput}
        />
        {Array.from({ length }, (_, index) => (
          <View
            key={index}
            testID={`otp-cell-${index}`}
            data-active={focused && !disabled && index === activeIndex ? '' : undefined}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.cell,
              { borderBottomColor: error ? tokens.statusBadText : focused && !disabled && index === activeIndex ? tokens.primarySoft : tokens.hairlineStrong },
              fontScale > 1.3 && styles.resizableCell,
            ]}
          >
            <Text style={[styles.digit, { color: tokens.fg1 }]}>{digits[index] ?? ''}</Text>
          </View>
        ))}
      </View>
      {error || hint ? (
        <Text
          accessibilityRole={error ? 'alert' : undefined}
          accessibilityLiveRegion={error ? 'polite' : undefined}
          style={[styles.caption, { color: error ? tokens.statusBadText : tokens.fg3 }]}
        >
          {error ?? hint}
        </Text>
      ) : null}
    </View>
  )
}

// WHY: UIKit hit testing ignores alpha below 0.01 and float32 0.01 is 0.0099999998: https://developer.apple.com/documentation/uikit/uiview/hittest(_:with:)
const REAL_INPUT_OPACITY = 0.02

const styles = StyleSheet.create({
  root: { gap: 8 },
  cellRow: { position: 'relative', flexDirection: 'row', gap: SIZES.field.code },
  realInput: { ...StyleSheet.absoluteFill, zIndex: 1, opacity: REAL_INPUT_OPACITY },
  cell: { width: SIZES.field.codeWidth, height: SIZES.field.codeHeight, flexShrink: 1, borderBottomWidth: 3, alignItems: 'center', justifyContent: 'center' },
  resizableCell: { height: undefined, minHeight: 56, paddingVertical: 8 },
  digit: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 34, lineHeight: 44, fontVariant: ['tabular-nums'] },
  caption: kitType.note,
})
