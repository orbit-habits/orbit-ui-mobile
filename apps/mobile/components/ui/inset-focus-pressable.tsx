import { useMemo, useState, type ReactNode, type Ref } from 'react'
import { Pressable, StyleSheet, View, type ColorValue, type PressableProps, type PressableStateCallbackType, type ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { selectionSettleTransition } from '@/components/motion/selection-settle'
import { usePressPatches } from '@/components/motion/press-patches'

const AnimatedRing = Animated.createAnimatedComponent(View)
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)
const RESTING_RING_WIDTH = 1
const FOCUS_CONTRAST_WIDTH = 4

type InsetFocusPressState = PressableStateCallbackType & Readonly<{ focused: boolean; press: SharedValue<boolean> }>

export interface InsetFocusPressableProps extends Omit<PressableProps, 'children'> {
  children?: ReactNode | ((state: InsetFocusPressState) => ReactNode)
  ref?: Ref<View>
  focusInset?: number
  focusOffset?: number
  focusColor?: ColorValue
  focusContrastColor?: ColorValue
  /** Draws the selection ring of a selected or checked control at this width. */
  selectionRingWidth?: number
  selectionRingColor?: ColorValue
  /** The ring colour at rest, such as a chip's hairline; transparent by default. */
  selectionRingRestColor?: ColorValue
}

function cornerRadius(radius: ViewStyle['borderRadius'], inset: number) {
  return typeof radius === 'number' ? Math.max(0, radius - inset) : radius
}

function cornerRadii(shape: ViewStyle | undefined, inset = 0) {
  return {
    borderRadius: cornerRadius(shape?.borderRadius, inset),
    borderTopLeftRadius: cornerRadius(shape?.borderTopLeftRadius, inset),
    borderTopRightRadius: cornerRadius(shape?.borderTopRightRadius, inset),
    borderBottomLeftRadius: cornerRadius(shape?.borderBottomLeftRadius, inset),
    borderBottomRightRadius: cornerRadius(shape?.borderBottomRightRadius, inset),
  }
}

/** The inner edge of a focus ring that sits `focusInset` inside the target with an outline at `focusOffset` and an optional contrast band. */
export function focusRingInnerEdge(focusInset: number, focusOffset: number, contrastBand: boolean): number {
  return Math.max(0, focusInset - focusOffset, contrastBand ? focusInset + FOCUS_CONTRAST_WIDTH : 0)
}

/**
 * The selection ring of a ringed control: one inset ring of the control's own `width` inside its shape, as the web
 * inset ring is. It takes no layout, and its colour settles on the selection preset. While focus shows, `inset` moves
 * it directly inside the focus ring, so a focused option keeps its selected cue.
 */
export function SelectionRing({ shape, width, color, restColor = 'transparent', shown, inset = 0, reducedMotion }: Readonly<{ shape: ViewStyle | undefined; width: number; color: ColorValue; restColor?: ColorValue; shown: boolean; inset?: number; reducedMotion: boolean }>) {
  return (
    <AnimatedRing
      testID="selection-ring"
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        cornerRadii(shape, inset),
        { top: inset, right: inset, bottom: inset, left: inset },
        { borderWidth: shown ? width : RESTING_RING_WIDTH, borderColor: shown ? color : restColor, transition: selectionSettleTransition('border-color', shown, reducedMotion) },
      ]}
    />
  )
}

// WHY: React Compiler takes no getter inside a component, so this stays outside one https://github.com/facebook/react/blob/main/compiler/packages/babel-plugin-react-compiler/src/HIR/BuildHIR.ts
function renderAtRest(render: (state: InsetFocusPressState) => ReactNode, focused: boolean, press: SharedValue<boolean>) {
  const reads = { pressed: false }
  const still = render({ get pressed() { reads.pressed = true; return false }, focused, press })
  return { still, readsPressed: reads.pressed }
}

/**
 * The press target with an inset focus ring. A function `style` runs once at rest and once pressed, and a shared press
 * value paints the keys that differ on the UI thread, so a press renders nothing. A function child that paints from
 * `press` renders nothing either. One that reads `pressed` still renders on each press.
 */
export function InsetFocusPressable({
  style,
  onFocus,
  onBlur,
  onPressIn,
  onPressOut,
  children,
  focusInset = 0,
  focusOffset = -4,
  focusColor,
  focusContrastColor,
  selectionRingWidth,
  selectionRingColor,
  selectionRingRestColor,
  ...props
}: Readonly<InsetFocusPressableProps>) {
  const [focused, setFocused] = useState(false)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const reducedMotion = usePrefersReducedMotion()
  const selected = Boolean(props.accessibilityState?.selected || props.accessibilityState?.checked)
  const focusShown = focused && !props.disabled
  const press = useSharedValue(false)
  const disabled = Boolean(props.disabled || props.accessibilityState?.disabled)
  const restingStyle = typeof style === 'function' ? style({ pressed: false }) : style
  const shape = StyleSheet.flatten<ViewStyle | undefined>(restingStyle)
  const held = typeof style === 'function' ? StyleSheet.flatten<ViewStyle | undefined>(style({ pressed: true })) : shape
  const patches = usePressPatches({ ...shape }, { ...held })
  const pressStyle = useAnimatedStyle(() => ({ ...(press.value && !disabled ? patches.pressed : patches.rest) }))
  const content = (state: InsetFocusPressState) => <>
    {selectionRingWidth === undefined ? null : <SelectionRing shape={shape} width={selectionRingWidth} color={selectionRingColor ?? tokens.primary} restColor={selectionRingRestColor} shown={selected}
      inset={focusShown ? focusRingInnerEdge(focusInset, focusOffset, Boolean(focusContrastColor)) : 0} reducedMotion={reducedMotion} />}
    {typeof children === 'function' ? children(state) : children}
    {focusShown ? <View
      pointerEvents="none"
      accessible={false}
      focusable={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        cornerRadii(shape),
        {
          top: focusInset,
          right: focusInset,
          bottom: focusInset,
          left: focusInset,
          outlineWidth: 2,
          outlineOffset: focusOffset,
          outlineStyle: 'solid',
          outlineColor: focusColor ?? tokens.fg1,
          ...(focusContrastColor ? { borderWidth: 4, borderColor: focusContrastColor } : {}),
        },
      ]}
    /> : null}
  </>
  // WHY: Pressable keeps `pressed` in state for any function child, so it gets one only when the child reads that key https://swr.vercel.app/docs/advanced/performance#dependency-collection
  const { still, readsPressed } = renderAtRest(content, focused, press)
  return (
    <AnimatedPressable
      {...props}
      onFocus={(event) => { if (event.target === event.currentTarget) setFocused(true); onFocus?.(event) }}
      onBlur={(event) => { if (event.target === event.currentTarget) setFocused(false); onBlur?.(event) }}
      onPressIn={(event) => { if (!disabled) press.value = true; onPressIn?.(event) }}
      onPressOut={(event) => { press.value = false; onPressOut?.(event) }}
      style={[restingStyle, pressStyle]}
    >
      {readsPressed ? ({ pressed }: PressableStateCallbackType) => content({ pressed, focused, press }) : still}
    </AnimatedPressable>
  )
}
