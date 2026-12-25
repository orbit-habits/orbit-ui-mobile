import { PADDING, SPACING, motionDurations, motionEasings } from '@orbit/shared/theme'
import { useEffect, useRef } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { Skeleton } from '@/components/ui/skeleton'
import { Press } from '@/components/kit/press'
import { useFlag } from '@/hooks/use-flag'
import { usePrefersReducedMotion } from '@/lib/motion'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

interface TodayQuietLineProps {
  text: string
  destination: string
  role?: 'button' | 'link'
  onPress?: () => void
  disabled?: boolean
  busy?: boolean
  announce?: boolean
  loading?: boolean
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

/** What Orbit has to say about the day, as quiet text under the day row. Orbit itself stands in the scene. */
export function TodayQuietLine({ text, destination, role = 'button', onPress, disabled = false, busy = false, announce = false, loading = false }: Readonly<TodayQuietLineProps>) {
  const guided = useFlag('orbit_guided_flows')
  const { fontScale } = useWindowDimensions()
  const reducedMotion = usePrefersReducedMotion()
  const sentenceStyle = useSentenceFade(text, !guided || reducedMotion)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return (
    <View style={{ paddingBottom: PADDING.sectionGap * Math.max(0, fontScale - 1) }}>
      <Press
        pressScale={0.98}
        testID="today-astra-slot"
        accessibilityRole={role}
        accessibilityLabel={text}
        accessibilityLiveRegion={announce ? 'polite' : undefined}
        accessibilityHint={destination}
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        style={styles.line}
        onPress={onPress}
      >
        {loading ? <View testID="summary-skeleton" accessible={false} importantForAccessibility="no-hide-descendants" style={styles.skeleton}>
          <View style={styles.placeholder}><Skeleton variant="fill" grouped /></View>
        </View> : <Animated.View testID="today-astra-sentence" style={[styles.sentence, sentenceStyle]}>
          <Text numberOfLines={2} ellipsizeMode="tail" maxFontSizeMultiplier={1.3} style={[styles.text, { color: tokens.fg3 }]}>{text}</Text>
        </Animated.View>}
      </Press>
    </View>
  )
}

const SENTENCE_SIZE = 15
const SENTENCE_LINE = SENTENCE_SIZE * 1.4
// WHY: a one line sentence keeps the room of two lines, as the wait does, so the habit row below never moves when the sentence arrives https://github.com/thomasluizon/orbit-tickets/issues/3698
const SENTENCE_ROOM = SENTENCE_LINE * 2

const styles = StyleSheet.create({
  line: { minHeight: 44, justifyContent: 'center', paddingTop: SPACING.s16, paddingBottom: SPACING.s4 },
  skeleton: { minWidth: 0, minHeight: SENTENCE_ROOM, justifyContent: 'center' },
  placeholder: { height: 14, width: '66.67%' },
  sentence: { minWidth: 0, minHeight: SENTENCE_ROOM, justifyContent: 'center' },
  text: { fontFamily: 'Geist_400Regular', fontSize: SENTENCE_SIZE, lineHeight: SENTENCE_LINE },
})
