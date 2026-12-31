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

function circlePaint(tokens: ReturnType<typeof usePaperTokens>, checked: boolean, front: boolean) {
  if (checked) return { fill: tokens.fg1, color: tokens.bg, border: 0 }
  if (front) return { fill: tokens.primary, color: tokens.fgOnPrimary, border: 0 }
  return { fill: 'transparent', color: tokens.fg2, border: 2 }
}

function CheckCircle({ checked, front, small, slip }: Readonly<{ checked: boolean; front: boolean; small: boolean; slip: boolean }>) {
  const tokens = usePaperTokens()
  const { fill, color, border } = circlePaint(tokens, checked, front)
  const size = front ? 46 : small ? 20 : 24
  const mark = front ? 24 : 16
  const Slip = checked ? X : Plus
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill, borderColor: tokens.trackEmpty, borderWidth: border }]}>
      {slip ? <Slip size={mark} strokeWidth={3.2} color={color} /> : <CheckMark drawn={checked || front} size={mark} color={color} />}
    </View>
  )
}

/** The round check of a habit. The habit in front has a large orange one, and its mark is there before the press. With no `onPress` it only says "done". */
export function HabitCheck({ dial = false, checked, label, front = false, small = false, slip = false, disabled = false, onPress }: Readonly<HabitCheckProps & { dial?: boolean }>) {
  const circle = <CheckCircle checked={checked} front={front} small={small} slip={slip} />
  const target = dial && small ? [styles.target, { height: front ? 48 : 44 }] : styles.target
  if (!onPress) return <View accessible accessibilityRole="image" accessibilityLabel={label} style={target}>{circle}</View>
  return (
    <Press pressScale={0.78} hitSlop={dial ? undefined : { top: 4, bottom: 4 }} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled} onPress={onPress} style={[target, disabled ? styles.off : null]}>{circle}</Press>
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
