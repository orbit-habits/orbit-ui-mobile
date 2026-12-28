import { useMemo, useRef } from 'react'
import { StyleSheet, type LayoutChangeEvent } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { motionDurations } from '@orbit/shared/theme'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { usePaperTokens } from './paper'

/** Says when the big title of a page went under its bar. `onBlockLayout` goes to the part that starts with the title, and `onTitleLayout` to the title. */
export function usePassedTitle() {
  const passed = useSharedValue(false)
  const place = useRef({ top: 0, height: Number.POSITIVE_INFINITY, passed: false })
  return useMemo(() => ({
    passed,
    onScrollTo: (y: number) => {
      const next = y > place.current.top + place.current.height
      if (next === place.current.passed) return
      place.current.passed = next
      passed.value = next
    },
    onBlockLayout: (event: LayoutChangeEvent) => { place.current.top = event.nativeEvent.layout.y },
    onTitleLayout: (event: LayoutChangeEvent) => { place.current.height = event.nativeEvent.layout.height },
  }), [passed])
}

export type PassedTitle = ReturnType<typeof usePassedTitle>

/** The name of a page in its bar. It shows only after the big title went under the bar, and a screen reader skips it, because the title already says it. */
export function PassedName({ passed, children }: Readonly<{ passed: SharedValue<boolean>; children: string }>) {
  const tokens = usePaperTokens()
  const still = usePrefersReducedMotion()
  const shown = useAnimatedStyle(() => ({ opacity: withTiming(passed.value ? 1 : 0, { duration: still ? 0 : motionDurations.fast }) }))
  return <Animated.Text testID="passed-name" numberOfLines={1} maxFontSizeMultiplier={KIT_FONT_SCALE} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[kitType.section, styles.name, { color: tokens.fg1 }, shown]}>{children}</Animated.Text>
}

const styles = StyleSheet.create({ name: { flex: 1, minWidth: 0 } })
