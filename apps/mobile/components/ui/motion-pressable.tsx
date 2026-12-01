import { forwardRef, useMemo, useState, type ForwardedRef, type ReactElement, type ReactNode } from 'react'
import { useSharedValue } from 'react-native-reanimated'
import { Pressable, StyleSheet, type ColorValue, type PressableProps, type PressableStateCallbackType, type StyleProp, type View, type ViewStyle } from 'react-native'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { PressScale } from '@/components/motion/press-scale'
import { SelectionRing, focusRingInnerEdge } from './inset-focus-pressable'

type MotionPressState = Readonly<{ pressed: boolean; focused: boolean }>

const FOCUS_OFFSET = -4

const TARGET_KEYS: ReadonlySet<string> = new Set([
  'position', 'top', 'right', 'bottom', 'left', 'start', 'end', 'inset', 'insetBlock', 'insetBlockStart', 'insetBlockEnd', 'insetInline', 'insetInlineStart', 'insetInlineEnd', 'zIndex',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginStart', 'marginEnd', 'marginHorizontal', 'marginVertical',
  'marginBlock', 'marginBlockStart', 'marginBlockEnd', 'marginInline', 'marginInlineStart', 'marginInlineEnd',
  'alignSelf', 'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight', 'aspectRatio', 'display',
  'outlineColor', 'outlineOffset', 'outlineStyle', 'outlineWidth', 'cursor',
])

const CORNER_KEY = /^border.*(?:Radius|Curve)$/

function splitPressStyle(style: StyleProp<ViewStyle>): Readonly<{ target: ViewStyle; face: ViewStyle }> {
  const target: Record<string, unknown> = {}
  const face: Record<string, unknown> = {}
  for (const [key, value] of Object.entries({ ...StyleSheet.flatten(style) })) {
    if (CORNER_KEY.test(key)) {
      target[key] = value
      face[key] = value
    } else if (TARGET_KEYS.has(key)) target[key] = value
    else face[key] = value
  }
  return { target, face }
}

const REST_DEFAULTS: Readonly<Record<string, unknown>> = { backgroundColor: 'transparent', borderColor: 'transparent', opacity: 1 }
const PRESS_OWNED_KEYS: ReadonlySet<string> = new Set(['transform', 'transition'])

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

function usePressPatches(rest: ViewStyle, pressed: ViewStyle): Readonly<{ rest?: ViewStyle; pressed?: ViewStyle }> {
  const restValues: Record<string, unknown> = { ...rest }
  const pressedValues: Record<string, unknown> = { ...pressed }
  const changed = [...new Set([...Object.keys(restValues), ...Object.keys(pressedValues)])]
    .filter((key) => !PRESS_OWNED_KEYS.has(key) && !sameValue(restValues[key], pressedValues[key]))
  const [patchKeys, setPatchKeys] = useState<ReadonlySet<string>>(() => new Set(changed))
  const activeKeys = changed.some((key) => !patchKeys.has(key)) ? new Set([...patchKeys, ...changed]) : patchKeys
  if (activeKeys !== patchKeys) setPatchKeys(activeKeys)
  if (activeKeys.size === 0) return {}
  const restPatch: Record<string, unknown> = {}
  const pressedPatch: Record<string, unknown> = {}
  for (const key of activeKeys) {
    restPatch[key] = restValues[key] ?? REST_DEFAULTS[key]
    pressedPatch[key] = pressedValues[key] ?? REST_DEFAULTS[key]
  }
  return { rest: restPatch, pressed: pressedPatch }
}

interface MotionPressableProps extends Omit<PressableProps, 'children' | 'style'> {
  children?: ReactNode | ((state: MotionPressState) => ReactNode)
  style?: StyleProp<ViewStyle> | ((state: MotionPressState) => StyleProp<ViewStyle>)
  static?: boolean
  focusInset?: boolean
  focusOffset?: number
  focusColor?: ColorValue
  selectionRingWidth?: number
  selectionRingColor?: ColorValue
  selectionRingRestColor?: ColorValue
}

function useMotionPressableElement(
  { static: isStatic = false, focusInset = false, focusOffset = FOCUS_OFFSET, focusColor, selectionRingWidth, selectionRingColor, selectionRingRestColor,
    style, children, onPressIn, onPressOut, onFocus, onBlur, ...props }: Readonly<MotionPressableProps>,
  ref: ForwardedRef<View>,
  tokens: AppTokensV2,
): ReactElement {
  const pressed = useSharedValue(false)
  const [focused, setFocused] = useState(false)
  const reducedMotion = usePrefersReducedMotion()
  const selected = Boolean(props.accessibilityState?.selected || props.accessibilityState?.checked)
  const focusShown = focusInset && focused && !props.disabled
  const disabled = Boolean(props.disabled || props.accessibilityState?.disabled)
  const resting = splitPressStyle(typeof style === 'function' ? style({ pressed: false, focused }) : style)
  const held = typeof style === 'function' ? splitPressStyle(style({ pressed: true, focused })) : resting
  const { target, face } = resting
  const patches = usePressPatches(face, held.face)
  const focusStyle = focusShown ? { outlineWidth: 2, outlineOffset: focusOffset, outlineStyle: 'solid', outlineColor: focusColor ?? tokens.fg1 } as const : null
  const targetStyle = sameValue(target, held.target)
    ? [target, focusStyle]
    : ({ pressed: down }: PressableStateCallbackType) => [down ? held.target : target, focusStyle]
  const content = (pressedByPressable: boolean) => (
    <PressScale pressed={pressed} disabled={disabled} scaleEnabled={!isStatic} restStyle={patches.rest} pressedStyle={patches.pressed} style={[face, styles.face]}>
      {selectionRingWidth === undefined ? null : <SelectionRing shape={face} width={selectionRingWidth} color={selectionRingColor ?? tokens.primary} restColor={selectionRingRestColor} shown={selected}
        inset={focusShown ? focusRingInnerEdge(0, focusOffset, false) : 0} reducedMotion={reducedMotion} />}
      {typeof children === 'function' ? children({ pressed: pressedByPressable, focused }) : children}
    </PressScale>
  )

  return (
    <Pressable
      ref={ref}
      {...props}
      onFocus={(event) => { if (focusInset && event.target === event.currentTarget) setFocused(true); onFocus?.(event) }}
      onBlur={(event) => { if (focusInset && event.target === event.currentTarget) setFocused(false); onBlur?.(event) }}
      onPressIn={(event) => { if (!disabled) pressed.value = true; onPressIn?.(event) }}
      onPressOut={(event) => { pressed.value = false; onPressOut?.(event) }}
      style={targetStyle}
    >
      {typeof children === 'function' ? (state: PressableStateCallbackType) => content(state.pressed) : content(false)}
    </Pressable>
  )
}

export const MotionPressable = forwardRef<View, Readonly<MotionPressableProps>>(function MotionPressable(props, ref) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  return useMotionPressableElement(props, ref, tokens)
})

/** `MotionPressable` with caller tokens, for a control that renders without the app theme, such as the error screen's `ThemedButton`. */
export const ThemedMotionPressable = forwardRef<View, Readonly<MotionPressableProps & { tokens: AppTokensV2 }>>(function ThemedMotionPressable({ tokens, ...props }, ref) {
  return useMotionPressableElement(props, ref, tokens)
})

const styles = StyleSheet.create({
  face: { flexGrow: 1, flexShrink: 1, alignSelf: 'stretch' },
})
