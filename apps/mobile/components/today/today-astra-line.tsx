import type { OrbitLookTarget } from '@orbit/shared/contracts/brand'
import { PADDING, SPACING, motionDurations, motionEasings } from '@orbit/shared/theme'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { usePressValue } from '@/components/motion/press-value'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { Skeleton } from '@/components/ui/skeleton'
import { useFlag } from '@/hooks/use-flag'
import { usePrefersReducedMotion } from '@/lib/motion'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const AnimatedView = Animated.createAnimatedComponent(View)

interface TodayAstraLineProps {
  text: string
  destination: string
  role?: 'button' | 'link'
  onPress?: () => void
  disabled?: boolean
  busy?: boolean
  announce?: boolean
  loading?: boolean
  mascotState?: 'parado' | 'pensando' | 'descansando'
  lookAt?: OrbitLookTarget | null
  turnKey?: string | number
  mascotRef?: RefObject<View | null>
}

function useSentenceFade(text: string, still: boolean) {
  const opacity = useSharedValue(1)
  const shown = useRef(text)
  useEffect(() => {
    if (shown.current === text) return undefined
    shown.current = text
    if (still) return undefined
    opacity.value = 0
    opacity.value = withTiming(1, { duration: motionDurations.micro, easing: Easing.bezier(...motionEasings.standard) })
    return () => {
      cancelAnimation(opacity)
      opacity.value = 1
    }
  }, [opacity, still, text])
  return useAnimatedStyle(() => ({ opacity: opacity.value }))
}

export function TodayAstraLine({ text, destination, role = 'button', onPress, disabled = false, busy = false, announce = false, loading = false, mascotState = 'parado', lookAt, turnKey, mascotRef }: Readonly<TodayAstraLineProps>) {
  const guided = useFlag('orbit_guided_flows')
  const { fontScale } = useWindowDimensions()
  const reducedMotion = usePrefersReducedMotion()
  const sentenceStyle = useSentenceFade(text, !guided || reducedMotion)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const type = guided ? styles.orbitLineText : styles.text
  const press = usePressValue()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const feedbackStyle = useAnimatedStyle(() => ({
    backgroundColor: hovered || press.pressed.value ? tokens.bgHoverOpaque : 'transparent',
  }))
  return (
    <View style={{ paddingBottom: PADDING.sectionGap * Math.max(0, fontScale - 1) }}>
      <Pressable
        testID="today-astra-slot"
        accessibilityRole={role}
        accessibilityLabel={text}
        accessibilityLiveRegion={announce ? 'polite' : undefined}
        accessibilityHint={destination}
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        style={[styles.line, { backgroundColor: loading ? 'transparent' : tokens.bgWell }, focused ? { outlineStyle: 'solid', outlineWidth: 2, outlineColor: tokens.fg1, outlineOffset: -2 } : null]}
        onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        onPress={onPress}
      >
        {!disabled ? <AnimatedView accessible={false} pointerEvents="none" style={[StyleSheet.absoluteFill, styles.feedback, feedbackStyle]} /> : null}
        <View ref={mascotRef} accessible={false} style={{ width: 48, flexShrink: 0, alignItems: 'center' }}>
          {guided ? <OrbitMascot size={48} live="withLead" state={mascotState} lookAt={lookAt} turnKey={turnKey} /> : <OrbitMascot size={48} live="withLead" />}
        </View>
        {loading ? <View testID="summary-skeleton" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.skeleton, { minHeight: styles.orbitLineText.lineHeight * 2 }]}>
          <View style={styles.placeholder}><Skeleton variant="fill" grouped /></View>
          <View style={[styles.placeholder, styles.placeholderShort]}><Skeleton variant="fill" grouped /></View>
        </View> : <Animated.View testID="today-astra-sentence" style={[styles.sentence, { minHeight: styles.orbitLineText.lineHeight * 2 }, sentenceStyle]}>
          <Text numberOfLines={2} ellipsizeMode="tail" style={[type, { color: tokens.fg2 }]}>
            {text}
          </Text>
        </Animated.View>}
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  line: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: SPACING.s8, paddingRight: SPACING.s16, paddingVertical: SPACING.s8, borderRadius: 12 },
  feedback: { borderRadius: 12 },
  skeleton: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 8 },
  placeholder: { height: 14, width: '100%' },
  placeholderShort: { width: '66.67%' },
  sentence: { minWidth: 0, flex: 1, justifyContent: 'center' },
  text: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 14 * 1.55 },
  orbitLineText: { fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 16 * 1.4 },
})
