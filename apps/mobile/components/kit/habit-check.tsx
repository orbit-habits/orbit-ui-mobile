import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import type { HabitCheckProps, PartDotsProps } from '@orbit/shared/contracts/kit'
import { Plus, X } from '@/components/ui/icons'
import { usePrefersReducedMotion } from '@/lib/motion'
import { usePaperTokens } from './paper'
import { Press } from './press'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const STROKE = 20
const DRAW = { duration: 300, easing: Easing.bezier(0.16, 1, 0.3, 1) }

function CheckMark({ drawn, size, color }: Readonly<{ drawn: boolean; size: number; color: string }>) {
  const still = usePrefersReducedMotion()
  const left = useSharedValue(drawn ? 0 : STROKE)
  useEffect(() => { left.value = drawn ? (still ? 0 : withTiming(0, DRAW)) : STROKE }, [drawn, left, still])
  const stroke = useAnimatedProps(() => ({ strokeDashoffset: left.value }))
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <AnimatedPath d="M5 12l5 5l10-10" fill="none" stroke={drawn ? color : 'transparent'} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={[STROKE, STROKE]} animatedProps={stroke} />
    </Svg>
  )
}

function SlipMark({ checked, size, color }: Readonly<{ checked: boolean; size: number; color: string }>) {
  const Mark = checked ? X : Plus
  return <Mark size={size} strokeWidth={3.2} color={color} />
}

function CircleMark({ checked, front, slip }: Readonly<{ checked: boolean; front: boolean; slip: boolean }>) {
  const tokens = usePaperTokens()
  const size = front ? 24 : 16
  const open = front ? tokens.fgOnPrimary : tokens.fg2
  const color = checked ? tokens.bg : open
  return slip ? <SlipMark checked={checked} size={size} color={color} /> : <CheckMark drawn={checked || front} size={size} color={color} />
}

/** The round check of a habit. The habit in front has a large orange one, and its mark is there before the press. With no `onPress` it only says "done". */
export function HabitCheck({ checked, label, front = false, small = false, slip = false, disabled = false, onPress }: Readonly<HabitCheckProps>) {
  const tokens = usePaperTokens()
  const size = front ? 46 : small ? 20 : 24
  const fill = checked ? tokens.fg1 : front ? tokens.primary : 'transparent'
  const circle = (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill, borderColor: tokens.trackEmpty, borderWidth: checked || front ? 0 : 2 }]}>
      <CircleMark checked={checked} front={front} slip={slip} />
    </View>
  )
  if (!onPress) return <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.target}>{circle}</View>
  return (
    <Press pressScale={0.78} hitSlop={{ top: 4, bottom: 4 }} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled} onPress={onPress} style={[styles.target, disabled ? styles.off : null]}>{circle}</Press>
  )
}

/** One dot for each sub-habit of a closed habit. The text next to it says the same number. */
export function PartDots({ done, total }: Readonly<PartDotsProps>) {
  const tokens = usePaperTokens()
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.dots}>
      {Array.from({ length: total }, (_, index) => <View key={index} style={[styles.dot, index < done ? { backgroundColor: tokens.fg2 } : { borderWidth: 1.5, borderColor: tokens.fg3 }]} />)}
    </View>
  )
}

const styles = StyleSheet.create({
  target: { width: 48, height: 52, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  circle: { alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
})
