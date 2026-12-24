import { INTERACTION_FILL_CLEARANCE, SPACING, motionSprings, resolveMotionPreset, typeRoles } from '@orbit/shared/theme'
import { SIZES } from '@/components/kit/sizes'
import { PersonalText } from '@/components/ui/personal-text'
import { useEffect, useState } from 'react'
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { useFlag } from '@/hooks/use-flag'
import { usePrefersReducedMotion } from '@/lib/motion'
import type { CheckRowProps } from '@orbit/shared/contracts/forms'
import { Pressable as NativePressable, StyleSheet, View, useWindowDimensions, type PressableProps, type TextStyle, type ViewStyle } from 'react-native'
import type { AnimatedStyle, SharedValue } from 'react-native-reanimated'
import { InsetFocusPressable as Pressable } from './inset-focus-pressable'
import { Checkbox } from './checkbox'
import { PressFill } from '@/components/motion/press-fill'
import { PressScale } from '@/components/motion/press-scale'
import { usePressColor, usePressValue } from '@/components/motion/press-value'
import { Check, CheckCircle, Circle } from './icons'
import { SkeletonFace } from './skeleton'
import { Text, type TextTone } from './text'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2, radius } from '@/lib/theme'

const BODY_LINE = typeRoles.body.size * typeRoles.body.lineHeight
const ROW_LINE = typeRoles.row.size * typeRoles.row.lineHeight

export function CheckRow({
  leading,
  label,
  placement = 'inset',
  textMode,
  variant,
  onOpenLabel,
  labelExpanded,
  checked,
  selection = false,
  proposed = false,
  wrapLabel = false,
  onChange,
  description,
  error,
  value,
  disabled = false,
  loading = false,
}: Readonly<CheckRowProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { fontScale } = useWindowDimensions()
  const press = usePressValue()
  const colors = checkRowTextColors(proposed, checked, false, Boolean(error), selection)
  const down = checkRowTextColors(proposed, checked, true, Boolean(error), selection)
  const labelTint = usePressColor(press.pressed, tokens[colors.label], tokens[down.label])
  const descriptionTint = usePressColor(press.pressed, tokens[colors.description], tokens[down.description])

  if (textMode === 'personal' && onOpenLabel) return <PersonalCheckRow leading={leading} selection={selection} placement={placement} label={label} variant={variant} onOpenLabel={onOpenLabel} labelExpanded={labelExpanded} checked={checked} onChange={onChange} description={description} error={error} value={value} disabled={disabled} loading={loading} tokens={tokens} />
  if (placement === 'column') return <ColumnCheckRow label={label} checked={checked} onChange={onChange} description={description} error={error} value={value} disabled={disabled} loading={loading} tokens={tokens} />

  return (
    <Pressable
      data-slot="list-row-body"
      focusOffset={-6}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      {...waitingControlProps(disabled, loading, checked, () => onChange(!checked))}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityHint={error ?? description}
      data-checked={checked ? '' : undefined}
      data-loading={loading ? '' : undefined}
      data-error={error ? '' : undefined}
      style={({ pressed }) => [
        styles.row,
        { minHeight: error || description ? 68 : SIZES.cell.height, alignItems: wrapLabel ? 'flex-start' : 'center' },
        pressed ? { backgroundColor: tokens.bgHover } : null,
        disabled ? styles.disabled : null,
      ]}
    >
      <View data-slot="check-row-control" style={{ justifyContent: 'center', minHeight: wrapLabel ? BODY_LINE * fontScale : undefined }}>
        <PressScale pressed={press.pressed} disabled={disabled || loading}><Checkbox checked={checked} onChange={onChange} error={Boolean(error)} loading={loading} as="span" /></PressScale>
      </View>
      <PressScale pressed={press.pressed} disabled={disabled || loading} style={styles.copy}>
        <CheckRowLabel personal={textMode === 'personal'} tone={colors.label} tint={labelTint} wrap={wrapLabel}>{label}</CheckRowLabel>
        {error || description ? <Text slot="check-row-description" role="secondary" tone={colors.description} pressTint={descriptionTint} fit="prose">{error ?? description}</Text> : null}
      </PressScale>
      {value !== undefined ? (
        <PressScale pressed={press.pressed} disabled={disabled || loading}><Text role="meta" tone="fg2" fit="label">{value}</Text></PressScale>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  columnRow: { width: '100%', minHeight: SIZES.cell.height, position: 'relative', flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: SPACING.s12 },
  columnFill: { position: 'absolute', top: 0, bottom: 0, left: -SPACING.s8, right: -SPACING.s8, borderRadius: 12 },
  labelFill: { position: 'absolute', top: 0, bottom: 0, left: -SPACING.s8, right: 0, borderRadius: 12, overflow: 'hidden' },
  calendarDayControlFill: { borderRadius: 24, top: -SPACING.s8, bottom: -SPACING.s8, left: -SPACING.s8, right: -SPACING.s8 },
  calendarDayControl: { width: 24, height: 24 },
  controlFill: { position: 'absolute', top: INTERACTION_FILL_CLEARANCE, bottom: INTERACTION_FILL_CLEARANCE, left: INTERACTION_FILL_CLEARANCE, right: INTERACTION_FILL_CLEARANCE, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', padding: SPACING.s8 },
  personalRow: { minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 0, paddingStart: SPACING.s16, paddingEnd: SPACING.s4, paddingVertical: SPACING.s0 },
  personalAction: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  personalCopy: { minWidth: 0, flex: 1, minHeight: 56, paddingVertical: SPACING.s12, justifyContent: 'center', gap: 4, borderRadius: 12 },
  calendarDayRow: { minHeight: 68, paddingVertical: SPACING.s0, paddingEnd: SPACING.s16, gap: SPACING.s16 },
  calendarDayCopy: { minHeight: 68, paddingVertical: SPACING.s12 },
  personalControl: { height: 56, width: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 12, },
  row: { width: '100%', minHeight: SIZES.cell.height, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SPACING.s16, paddingVertical: SPACING.s12, borderRadius: 12, overflow: 'hidden' },
  copy: { minWidth: 0, flex: 1, gap: 4 },
  disabled: { opacity: 0.6 },
  columnIndicator: { width: 16, height: 16, borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  calendarDayCircle: { width: 24, height: 24, borderRadius: radius.full, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
})

function waitingControlProps(disabled: boolean | undefined, loading: boolean | undefined, checked: boolean, activate: () => void) {
  return { disabled, onPress: loading ? undefined : activate, accessibilityState: { checked, disabled: Boolean(disabled || loading), busy: loading } }
}

function ColumnCheckRow({ label, checked, onChange, description, error, value, disabled, loading, tokens }: Readonly<CheckRowProps & { tokens: ReturnType<typeof createTokensV2> }>) {
  const { fontScale } = useWindowDimensions()
  return <PersonalControl tokens={tokens} fillStyle={styles.columnFill} hitSlop={{ left: 16, right: 16 }} {...waitingControlProps(disabled, loading, checked, () => onChange(!checked))} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityHint={error ?? description} style={[styles.columnRow, { minHeight: error || description ? 68 : SIZES.cell.height }, disabled ? styles.disabled : null]}>
    {({ press }) => <>
      <PressScale pressed={press} disabled={Boolean(disabled || loading)} style={[styles.copy, { minHeight: Math.max(28, ROW_LINE * fontScale), justifyContent: 'center' }]}>
        <Text role="row" tone="fg1" fit="label">{label}</Text>
        {error || description ? <Text role="secondary" tone={error ? 'statusBadText' : 'fg2'} fit="prose">{error ?? description}</Text> : null}
      </PressScale>
      {value !== undefined ? <PressScale pressed={press} disabled={Boolean(disabled || loading)}><Text role="meta" tone="fg2" fit="label">{value}</Text></PressScale> : null}
      <View data-slot="check-row-tick" importantForAccessibility="no-hide-descendants" style={{ width: 16, minHeight: Math.max(28, ROW_LINE * fontScale), alignItems: 'center', justifyContent: 'center' }}>
        <PressScale pressed={press} disabled={Boolean(disabled || loading)}><View data-slot="check-row-indicator" style={styles.columnIndicator}>
          {loading ? <SkeletonFace /> : null}
          {checked ? <Check size={16} color={tokens.fg1} strokeWidth={1.5} /> : null}
        </View></PressScale>
      </View>
    </>}
  </PersonalControl>
}

function getPersonalRowStyle(calendarDay: boolean, supportingText: boolean, placement: CheckRowProps['placement'], selection: boolean | undefined) {
  return [styles.personalRow, placement === 'column' ? { marginHorizontal: -SPACING.s16 } : null, calendarDay ? styles.calendarDayRow : { minHeight: supportingText ? 68 : SIZES.cell.height }, selection ? { alignItems: 'flex-start' as const } : null]
}

function getPersonalLabelFill(calendarDay: boolean) {
  return { ...styles.labelFill, ...(calendarDay ? { top: INTERACTION_FILL_CLEARANCE, bottom: INTERACTION_FILL_CLEARANCE } : {}) }
}

function getPersonalControlFill(calendarDay: boolean) {
  return calendarDay ? { ...styles.controlFill, ...styles.calendarDayControlFill } : styles.controlFill
}

function useCheckSettle(checked: boolean) {
  const guided = useFlag('orbit_guided_flows')
  const reducedMotion = usePrefersReducedMotion()
  const [shown, setShown] = useState(checked)
  const [logged, setLogged] = useState(false)
  if (checked !== shown) {
    setShown(checked)
    setLogged(checked)
  }
  const scale = useSharedValue(1)
  const settleStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  useEffect(() => {
    if (!logged || !guided || reducedMotion) return undefined
    scale.value = resolveMotionPreset('success-feedback').scaleFrom
    scale.value = withSpring(1, { ...motionSprings.completion, overshootClamping: true })
    return () => {
      cancelAnimation(scale)
      scale.value = 1
    }
  }, [guided, logged, reducedMotion, scale])
  return settleStyle
}

function CalendarDayCircle({ checked, loading, color }: Readonly<{ checked: boolean; loading: boolean; color: string }>) {
  const settleStyle = useCheckSettle(checked)
  const CircleIcon = checked ? CheckCircle : Circle
  return <View style={styles.calendarDayCircle}>
    {loading ? <SkeletonFace /> : null}
    <Animated.View testID="calendar-day-check" style={settleStyle}><CircleIcon data-slot="calendar-day-circle" size={24} strokeWidth={1.5} color={color} accessible={false} /></Animated.View>
  </View>
}

function PersonalCheckRowContent({ label, selection, checked, placement, variant, labelExpanded, error, description, value }: Readonly<Pick<CheckRowProps, 'selection' | 'checked' | 'label' | 'placement' | 'variant' | 'labelExpanded' | 'error' | 'description' | 'value'>>) {
  const calendarDay = variant === 'calendar-day'
  const { expanded, labelTone } = personalLabelPresentation(selection, placement, labelExpanded, checked)
  return (
      <View pointerEvents={expanded ? "box-none" : "none"} importantForAccessibility={expanded ? "auto" : "no-hide-descendants"} style={{ gap: 4 }}>
        <PersonalText expanded={expanded} size="base" weight={calendarDay ? 400 : 500} tone={labelTone} leading={calendarDay || selection ? 'readable' : undefined}>{label}</PersonalText>
        {error || description || value !== undefined ? <View pointerEvents="none" style={{ gap: 4 }}>
          {error || description ? <Text slot="check-row-description" role="secondary" tone={error ? 'statusBadText' : 'fg2'} fit="prose">{error ?? description}</Text> : null}
          {value !== undefined ? <Text role="meta" tone="fg2" fit="label">{value}</Text> : null}
        </View> : null}
      </View>
  )
}

function PersonalCheckRow({ leading, label, selection, placement, variant, onOpenLabel, labelExpanded, checked, onChange, description, error, value, disabled, loading, tokens }: Readonly<CheckRowProps & { tokens: ReturnType<typeof createTokensV2> }>) {
  const { fontScale } = useWindowDimensions()
  const calendarDay = variant === 'calendar-day'
  const control = <PersonalControl data-slot={selection ? 'check-row-control' : undefined} tokens={tokens} fillStyle={getPersonalControlFill(calendarDay)} containContent hitSlop={calendarDay ? SPACING.s16 : undefined} focusable={!disabled} {...waitingControlProps(disabled, loading, checked, () => onChange(!checked))} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityHint={error ?? description} data-loading={loading ? '' : undefined} style={[styles.personalControl, calendarDay ? styles.calendarDayControl : null, selection ? { minHeight: 22.4 * fontScale + SPACING.s12 * 2 } : null, disabled ? styles.disabled : null]}>
    {calendarDay ? <CalendarDayCircle checked={checked} loading={Boolean(loading)} color={tokens.fg1} /> : <Checkbox checked={checked} onChange={onChange} error={Boolean(error)} loading={loading} as="span" />}
  </PersonalControl>
  return (
    <View data-slot="list-row-body" style={getPersonalRowStyle(calendarDay, Boolean(error || description || value !== undefined), placement, selection)}>
      <View style={[styles.personalCopy, calendarDay ? styles.calendarDayCopy : null]}>
      <PersonalControl disabled={disabled} focusable={!disabled} tokens={tokens} fillStyle={getPersonalLabelFill(calendarDay)} hitSlop={{ left: 12 }} onPress={onOpenLabel} accessibilityRole="button" accessibilityLabel={label} accessibilityState={labelExpanded === undefined ? undefined : { expanded: labelExpanded }} style={styles.personalAction} />
      <PersonalLeading leading={leading}>
      <PersonalCheckRowContent selection={selection} checked={checked} label={label} placement={placement} variant={variant} labelExpanded={labelExpanded} error={error} description={description} value={value} />
      </PersonalLeading>
      </View>
      {control}
    </View>
  )
}

function PersonalLeading({ leading, children }: Readonly<{ leading: CheckRowProps['leading']; children: React.ReactNode }>) {
  if (!leading) return children
  return <View pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
    {leading}
    <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
  </View>
}

type PersonalControlState = Readonly<{ press: SharedValue<boolean> }>

function PersonalControl({ tokens, fillStyle, containContent = false, children, ...props }: Readonly<Omit<PressableProps, 'children'> & { children?: React.ReactNode | ((state: PersonalControlState) => React.ReactNode); tokens: ReturnType<typeof createTokensV2>; fillStyle: ViewStyle; containContent?: boolean }>) {
  const [focused, setFocused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const press = usePressValue()
  const fill = (down: boolean) => ({ backgroundColor: !props.disabled && (down || focused || hovered) ? tokens.bgHover : 'transparent' })
  const content = typeof children === 'function' ? children({ press: press.pressed }) : children
  return <NativePressable {...props} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} onPressIn={press.onPressIn} onPressOut={press.onPressOut}>
    <PressFill press={press.pressed} restStyle={fill(false)} pressedStyle={fill(true)} pointerEvents="none" accessible={false} data-press-fill="" style={[fillStyle, { outlineWidth: !props.disabled && focused ? 2 : 0, outlineOffset: -2, outlineStyle: 'solid', outlineColor: tokens.fg1 }]}>{containContent ? <PressScale pressed={press.pressed} disabled={Boolean(props.disabled || props.accessibilityState?.disabled)}>{content}</PressScale> : null}</PressFill>
    {containContent ? null : content}
  </NativePressable>
}

function checkRowTextColors(proposed: boolean, checked: boolean, pressed: boolean, error: boolean, selection: boolean): { label: TextTone; description: TextTone } {
  const description = error ? 'statusBadText' : proposed && !pressed ? 'fg3' : 'fg2'
  if (selection) return { label: checked ? 'fg1' : 'fg2', description }
  return {
    label: proposed ? (pressed ? 'fg2' : 'fg3') : checked ? (pressed ? 'fg2' : 'fg3') : 'fg1',
    description,
  }
}

function CheckRowLabel({ personal, tone, tint, wrap, children }: Readonly<{ personal: boolean; tone: TextTone; tint: AnimatedStyle<TextStyle> | undefined; wrap: boolean; children: string }>) {
  return personal ? <PersonalText size="base" weight={500} tone={tone} pressTint={tint} leading={wrap ? 'readable' : undefined}>{children}</PersonalText> : <Text role="body" tone={tone} pressTint={tint} fit={wrap ? 'prose' : 'label'}>{children}</Text>
}

function personalLabelPresentation(selection: boolean | undefined, placement: CheckRowProps['placement'], labelExpanded: boolean | undefined, checked: boolean) {
  return { expanded: (selection || placement === 'column') && labelExpanded, labelTone: selection && !checked ? 'fg2' as const : 'fg1' as const }
}
