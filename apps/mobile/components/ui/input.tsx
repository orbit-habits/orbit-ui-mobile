import { SPACING } from '@orbit/shared/theme'
import { FieldRevealGroup } from '@/components/ui/keyboard-reveal-group'
import { Proposed } from '@/components/ui/proposed'
import { TypedTextInput } from '@/components/ui/typed-text-input'
import type { InputProps } from '@orbit/shared/contracts/forms'
import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text, type TextInput, type NativeSyntheticEvent, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

type Tokens = ReturnType<typeof createTokensV2>
function getKeyboardType(kind: InputProps['kind'], inputMode: InputProps['inputMode']) {
  if (kind === 'email' || inputMode === 'email') return 'email-address'
  if (inputMode === 'decimal') return 'decimal-pad'
  if (kind === 'number' || inputMode === 'numeric') return 'number-pad'
  return 'default'
}

function Marks({ props, tokens }: Readonly<{ props: InputProps; tokens: Tokens }>) {
  const marks = props.multiline && 'marks' in props ? props.marks : undefined
  const label = props.multiline && 'marksLabel' in props ? props.marksLabel : undefined
  if (!marks?.length) return null
  return <View accessibilityRole="list" style={[styles.marks, { borderTopColor: tokens.hairline }]}>{label ? <Text accessible accessibilityLabel={label} style={styles.marksLabel}>{label}</Text> : null}{marks.map((mark) => <Text key={`${mark.start}-${mark.end}`} style={[styles.mark, { backgroundColor: tokens.bgWell, color: tokens.fg2 }]}>{props.value.slice(mark.start, mark.end)}</Text>)}</View>
}

function multilineControl(props: InputProps) {
  if (!props.multiline) return { inputProps: { textAlignVertical: 'center' as const }, style: null }
  const compact = props.rows === 1
  return { inputProps: { multiline: true, numberOfLines: compact ? undefined : props.rows, scrollEnabled: compact ? false : undefined, textAlignVertical: 'top' as const }, style: compact ? null : styles.multiline }
}

function restingHeightStyle(minimumHeight: number | undefined) {
  if (minimumHeight === undefined) return null
  const inner = minimumHeight - 2 * RESTING_BORDER_WIDTH
  return { minHeight: inner, paddingVertical: (inner - styles.input.lineHeight) / 2 }
}

function controlBorderStyle(focusedEnabled: boolean, error: string | undefined, proposed: boolean, tokens: Tokens) {
  if (focusedEnabled) return { borderColor: tokens.primary, borderWidth: 2 }
  if (error) return { borderColor: tokens.statusBad, borderWidth: 2 }
  return { borderColor: proposed ? 'transparent' : tokens.borderControl, borderWidth: RESTING_BORDER_WIDTH }
}

function Control({ props, tokens }: Readonly<{ props: InputProps; tokens: Tokens }>) {
  const { t } = useTranslation()
  const inputRef = useRef<TextInput>(null)
  const [focused, setFocused] = useState(false)
  const multiline = multilineControl(props)
  const focusedEnabled = focused && !props.disabled
  const isProposed = Boolean(props.proposed)
  const plainOutline = focusedEnabled || Boolean(props.error)
  useEffect(() => { if (props.focusRequest) inputRef.current?.focus() }, [props.focusRequest])
  const keyEvents = { onKeyDown: (event: NativeSyntheticEvent<{ key: string }>) => {
    if (event.nativeEvent.key === 'Escape' && props.onCancel) { event.stopPropagation(); props.onCancel() }
  } }
  return <Proposed keepMounted inset appearance={plainOutline ? 'plain' : undefined} proposed={isProposed} scope="field" label={props.proposed?.label ?? ''}><View {...keyEvents} testID="input-control" style={[styles.control, { borderRadius: props.radius ?? 12, backgroundColor: tokens.bgField, ...controlBorderStyle(focusedEnabled, props.error, isProposed, tokens) }, props.disabled ? styles.disabled : null]}>
    <TypedTextInput proposed={isProposed} ref={inputRef} value={props.value} onChangeText={props.onChange} placeholder={props.placeholder} placeholderTextColor={tokens.fg3} editable={!props.disabled} maxLength={props.maxLength} {...multiline.inputProps} keyboardType={getKeyboardType(props.kind, props.inputMode)} autoComplete={props.autoComplete === 'off' ? 'off' : props.autoComplete} autoCapitalize={props.kind === 'email' ? 'none' : 'sentences'} autoCorrect={props.kind !== 'email'} autoFocus={props.autoFocus} onSubmitEditing={props.onSubmit} returnKeyType={props.onSubmit ? 'done' : undefined} accessibilityLabel={props.label} accessibilityState={{ disabled: props.disabled }} accessibilityHint={[props.required ? t('common.required') : undefined, props.error, props.hint].filter(Boolean).join(' ') || undefined} onFocus={() => { setFocused(true); }} onBlur={() => { setFocused(false); props.onBlur?.() }} style={[styles.input, multiline.style, { color: tokens.fg1, paddingRight: props.trailing ? SPACING.s48 : SPACING.s16, fontFamily: props.mono ? 'GeistMono_400Regular' : 'Geist_400Regular' }, restingHeightStyle(props.multiline ? undefined : props.minimumHeight)]} />
    {props.trailing ? <View style={styles.trailing}>{props.trailing}</View> : null}
    <Marks props={props} tokens={tokens} />
  </View></Proposed>
}

function Captions({ error, hint, tokens }: Readonly<{ error?: string; hint?: string; tokens: Tokens }>) {
  return <>{error ? <Text accessibilityRole="alert" style={[styles.caption, { color: tokens.statusBadText }]}>{error}</Text> : null}{hint ? <Text style={[styles.caption, { color: tokens.fg2 }]}>{hint}</Text> : null}</>
}

export function Input(props: Readonly<InputProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  return <FieldRevealGroup style={styles.root} data-multiline={props.multiline ? '' : undefined} data-error={props.error ? '' : undefined}>{props.hideLabel ? null : <View style={styles.labelRow}>{props.labelIcon}<Text style={[styles.label, styles.labelWithIcon, { color: tokens.fg2 }]}>{props.label}</Text></View>}<Control props={props} tokens={tokens} /><Captions error={props.error} hint={props.hint} tokens={tokens} /></FieldRevealGroup>
}

const RESTING_BORDER_WIDTH = 1

const styles = StyleSheet.create({
  root: { width: '100%', gap: 8 },
  labelWithIcon: { flexShrink: 1 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontFamily: 'Geist_500Medium', fontSize: 14 },
  control: { borderRadius: 12, overflow: 'hidden', position: 'relative' },
  input: { width: '100%', minHeight: 54, paddingHorizontal: SPACING.s16, paddingVertical: SPACING.s12, fontSize: 16, lineHeight: 24 },
  multiline: { minHeight: 96 },
  trailing: { position: 'absolute', right: 16, top: 16 },
  disabled: { opacity: 0.6 },
  caption: { fontFamily: 'Geist_400Regular', fontSize: 12 },
  marks: { borderTopWidth: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: SPACING.s8 },
  marksLabel: { color: 'transparent', height: 1, overflow: 'hidden', position: 'absolute', width: 1 },
  mark: { borderRadius: 8, fontFamily: 'Geist_400Regular', fontSize: 12, paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s4 },
})
