import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native'
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { nextVoiceBars, subscribeComposerVoiceLevel, voiceBarCount, voiceBarScale } from '@orbit/shared/hooks'
import { mobileMotion, usePrefersReducedMotion } from '@/lib/motion'

const BAR_TWEEN_MS = 150
const BAR_EASING = Easing.bezier(...mobileMotion.easings.standard)

type BarScales = Record<number, SharedValue<number>>

function VoiceBar({ index, scales, color }: Readonly<{ index: number; scales: React.RefObject<BarScales>; color: string }>) {
  const scale = useSharedValue(voiceBarScale(0))
  useEffect(() => {
    scales.current[index] = scale
    const registered = scales.current
    return () => { delete registered[index] }
  }, [index, scale, scales])
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: scale.value }] }))
  return <View style={styles.slot}><Reanimated.View testID="composer-voice-bar" style={[styles.bar, { backgroundColor: color }, style]} /></View>
}

/**
 * A row of thin bars that follows the voice level. Each sample writes shared values
 * from the subscription, so a sample renders nothing in React. React renders again
 * only when the measured width changes the bar count.
 */
export const VoiceWaveform = memo(function VoiceWaveform({ color }: Readonly<{ color: string }>) {
  const scales = useRef<BarScales>({})
  const reducedMotion = usePrefersReducedMotion()
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (count === 0) return
    let bars = Array<number>(count).fill(0)
    return subscribeComposerVoiceLevel((level) => {
      bars = nextVoiceBars(bars, level, count, reducedMotion)
      bars.forEach((value, index) => {
        const scale = scales.current[index]
        if (!scale) return
        const target = voiceBarScale(value)
        scale.value = reducedMotion ? target : withTiming(target, { duration: BAR_TWEEN_MS, easing: BAR_EASING })
      })
    })
  }, [count, reducedMotion])

  return (
    <View testID="composer-waveform" accessible={false} importantForAccessibility="no-hide-descendants" style={styles.host}
      onLayout={(event: LayoutChangeEvent) => setCount(voiceBarCount(event.nativeEvent.layout.width))}>
      <View style={styles.bars}>
        {Array.from({ length: count }, (_, index) => <VoiceBar key={index} index={index} scales={scales} color={color} />)}
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  host: { height: 48, minWidth: 0, flex: 1 },
  bars: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
  slot: { width: 6, height: 24, alignItems: 'flex-end', flexShrink: 0 },
  bar: { width: 3, height: 24, borderRadius: 2 },
})
