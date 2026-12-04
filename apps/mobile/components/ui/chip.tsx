import { useState, type ReactNode } from 'react'
import { SPACING, TOUCH_TARGET_MIN, typeRoles } from '@orbit/shared/theme'
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native'
import { SelectionRing } from '@/components/ui/inset-focus-pressable'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { usePrefersReducedMotion } from '@/lib/motion'
import { createTokensV2, radius, tintFromPrimary } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

interface ChipProps {
  children: ReactNode
  active?: boolean
  onPress?: () => void
  leading?: ReactNode
  accessibilityLabel?: string
  variant?: 'default' | 'period'
  disabled?: boolean
  whole?: boolean
  wrap?: boolean
}

const CHIP_GAP = 8

function idleChipBackground(tokens: ReturnType<typeof createTokensV2>, isPeriod: boolean, active: boolean) {
  if (active) return isPeriod ? tokens.primaryDim : tokens.selectionBg
  return isPeriod ? tokens.bgWell : tokens.bgElev
}

function useWholeLayout(whole: boolean, hasLeading: boolean) {
  const [labelWidth, setLabelWidth] = useState<number>()
  const [leadingWidth, setLeadingWidth] = useState(0)
  const minWidth = labelWidth === undefined ? undefined : Math.max(TOUCH_TARGET_MIN, SPACING.s16 * 2 + Math.ceil(labelWidth) + (hasLeading ? leadingWidth + CHIP_GAP : 0))
  return {
    style: whole ? [styles.whole, minWidth === undefined ? null : { minWidth }] : null,
    onLabelLayout: (event: LayoutChangeEvent) => setLabelWidth(event.nativeEvent.layout.width),
    onLeadingLayout: whole ? (event: LayoutChangeEvent) => setLeadingWidth(event.nativeEvent.layout.width) : undefined,
  }
}

/** Kit pill chip: bg-elev well with a hairline ring; active fills selection-bg
 *  with a primary ring and primary text. A whole chip measures its label on one line in a hidden absolute copy,
 *  because Yoga limits an in-flow label to the container width. Its minimum width then holds that label, as web `w-max` does.
 *  A wrap chip shrinks to its container and wraps a long label on more than one line.
 *  A chip with no press is read-only text. Its box takes no `accessible` prop, because Android makes an accessible view a
 *  keyboard focus stop, so the accessible name sits on the label.
 *  https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/views/view/ReactViewManager.kt */
export function Chip({
  children,
  active = false,
  onPress,
  leading,
  accessibilityLabel,
  variant = 'default',
  disabled = false,
  whole = false,
  wrap = false,
}: Readonly<ChipProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const reducedMotion = usePrefersReducedMotion()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const isPeriod = variant === 'period'
  const labelStyle = [styles.label, isPeriod ? styles.periodLabel : null, wrap ? styles.wrapLabel : null, { color: active ? tokens.fg1 : tokens.fg2 }]
  const wholeLayout = useWholeLayout(whole, Boolean(leading))
  const readOnly = !onPress && !disabled
  const idleBackground = idleChipBackground(tokens, isPeriod, active)
  const ringWidth = isPeriod ? 1.5 : 1
  const ringColor = isPeriod ? tokens.primary : tintFromPrimary(tokens, 0.45)
  const content = (
    <>
      {leading ? (
        <View
          style={styles.leading}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={wholeLayout.onLeadingLayout}
        >
          {leading}
        </View>
      ) : null}
      <Text style={labelStyle} numberOfLines={whole || wrap ? undefined : 1} accessibilityLabel={readOnly ? accessibilityLabel : undefined}>
        {children}
      </Text>
      {whole ? (
        <Text
          style={[labelStyle, styles.wholeSizer]}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={wholeLayout.onLabelLayout}
        >
          {children}
        </Text>
      ) : null}
    </>
  )

  if (readOnly) {
    return (
      <View style={[styles.chip, wholeLayout.style, wrap ? styles.wrap : null, { backgroundColor: idleBackground }]}>
        <SelectionRing shape={styles.chip} width={ringWidth} color={ringColor} restColor={tokens.hairline} shown={active} reducedMotion={reducedMotion} />
        {content}
      </View>
    )
  }

  return (
    <Pressable
      focusInset
      selectionRingWidth={ringWidth}
      selectionRingColor={ringColor}
      selectionRingRestColor={tokens.hairline}
      disabled={disabled}
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={disabled ? { selected: active, disabled: true } : { selected: active }}
      style={({ pressed }) => [
        styles.chip,
        wholeLayout.style,
        wrap ? styles.wrap : null,
        { backgroundColor: pressed && !disabled ? tokens.bgHover : idleBackground },
        disabled ? styles.disabled : null,
      ]}
    >
      {content}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  chip: {
    minHeight: TOUCH_TARGET_MIN,
    minWidth: TOUCH_TARGET_MIN,
    paddingVertical: SPACING.s8,
    paddingHorizontal: SPACING.s16,
    borderRadius: radius.full,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    gap: CHIP_GAP,
  },
  whole: {
    flexShrink: 0,
  },
  wrap: {
    flexShrink: 1,
    maxWidth: '100%',
  },
  wrapLabel: {
    flexShrink: 1,
    textAlign: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
  wholeSizer: {
    position: 'absolute',
    opacity: 0,
  },
  leading: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  label: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
  },
  periodLabel: {
    fontSize: typeRoles.secondary.size,
  },
})
