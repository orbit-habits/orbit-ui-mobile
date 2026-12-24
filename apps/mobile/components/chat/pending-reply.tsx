import { useTranslation } from 'react-i18next'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { StyleSheet, View, Text } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated'
import { motionDurations, motionEasings, skeletonPulseIterations } from '@orbit/shared/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'

export interface PendingReplyHandle {
  setVisible: (visible: boolean) => void
}

export function PendingReply({ ref }: Readonly<{ ref: Ref<PendingReplyHandle> }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const reducedMotion = usePrefersReducedMotion()
  const remainingPulseTime = useRef(motionDurations.slow * 4 * skeletonPulseIterations)
  const visible = useRef(true)
  const updatePulseRef = useRef<(visible: boolean) => void>(() => {})
  const opacity = useSharedValue(1)
  const pulseStyle = useAnimatedStyle(() => ({ opacity: opacity.value }))
  useImperativeHandle(ref, () => ({
    setVisible(nextVisible) {
      if (visible.current === nextVisible) return
      visible.current = nextVisible
      updatePulseRef.current(nextVisible)
    },
  }), [])
  // react-doctor-disable-next-line effect-needs-cleanup -- FP: the cleanup calls stopPulse, which clears the settle timer; RD does not follow a timer armed in a callback that the effect also stores in a ref. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | undefined
    let started: number | null = null
    const stopPulse = () => {
      clearTimeout(settle)
      if (started !== null) {
        remainingPulseTime.current = Math.max(0, remainingPulseTime.current - (Date.now() - started))
        started = null
      }
      cancelAnimation(opacity)
    }
    const updatePulse = (visible: boolean) => {
      stopPulse()
      opacity.value = 1
      if (reducedMotion || !visible || remainingPulseTime.current <= 0) return
      started = Date.now()
      settle = setTimeout(() => {
        remainingPulseTime.current = 0
        cancelAnimation(opacity)
        opacity.value = 1
      }, remainingPulseTime.current)
      const timing = { duration: motionDurations.slow * 2, easing: Easing.bezier(...motionEasings.standard) }
      opacity.value = withRepeat(withSequence(withTiming(0.6, timing), withTiming(1, timing)), skeletonPulseIterations)
    }
    updatePulseRef.current = updatePulse
    updatePulse(visible.current)
    return () => {
      updatePulseRef.current = () => {}
      stopPulse()
    }
  }, [opacity, reducedMotion])
  const { t } = useTranslation()
  const dots = <Text style={{ color: tokens.fg1, fontSize: 15, lineHeight: 22 }}>{t('chat.trace.unknown')}</Text>
  return <View testID="astra-pending" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={styles.row}>
    {reducedMotion ? <View style={styles.dots}>{dots}</View> : <Animated.View style={[styles.dots, pulseStyle]}>{dots}</Animated.View>}
  </View>
}

const styles = StyleSheet.create({
  row: { height: 24, justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 4, height: 4, borderRadius: 2 },
})
