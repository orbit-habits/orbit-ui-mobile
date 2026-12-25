import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { HABIT_CHECK_PATH, HABIT_CHECK_PERIMETER, HABIT_CHECK_SIZE, HABIT_CHECK_STROKE, habitCheckProgress } from '@orbit/shared/utils/habit-row-status'
import { useEffect, useState } from 'react'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import { motionDurations, motionEasings, motionSprings, resolveMotionPreset } from '@orbit/shared/theme'
import { toCssTransition, usePrefersReducedMotion } from '@/lib/motion'
import { StyleSheet, View, type ViewProps } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { Check, Plus, X } from '@/components/ui/icons'
import { useListBulk, useListScope } from '@/components/motion/list-scope'
import { PressFill } from '@/components/motion/press-fill'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

interface HabitCheckProps {
  status: HabitStatus
  label?: string
  unavailable?: boolean
  feedback?: boolean
  press?: SharedValue<boolean>
  pressDisabled?: boolean
  progress?: { done: number; total: number }
  slipped?: boolean
}

function SlipMark({ slipped, tokens }: Readonly<{ slipped: boolean; tokens: ReturnType<typeof createTokensV2> }>) {
  return <View testID={slipped ? 'habit-check-slip-logged' : 'habit-check-slip-open'}>
    {slipped ? <X size={16} strokeWidth={2} color={tokens.fg1} /> : <Plus size={16} strokeWidth={2} color={tokens.fg2} />}
  </View>
}

function ringColor(status: HabitStatus, hasProgress: boolean, slipped: boolean | undefined, tokens: ReturnType<typeof createTokensV2>): string {
  if (hasProgress) return tokens.trackEmpty
  if (status === 'bad') return slipped ? tokens.fg1 : tokens.statusEmpty
  return { empty: tokens.statusEmpty, done: tokens.fg1, overdue: tokens.statusOverdue }[status]
}

function useCompletionSettle(done: boolean, reduced: boolean) {
  const scope = useListScope()
  const bulk = useListBulk()
  const [previous, setPrevious] = useState({ done, scope })
  const [logged, setLogged] = useState(false)
  if (done !== previous.done || scope !== previous.scope) {
    setPrevious({ done, scope })
    setLogged(done && scope === previous.scope && !bulk)
  }
  const settleScale = useSharedValue(1)
  const settleStyle = useAnimatedStyle(() => ({ transform: [{ scale: settleScale.value }] }))
  useEffect(() => {
    if (!logged || reduced) return
    settleScale.value = resolveMotionPreset('success-feedback').scaleFrom
    settleScale.value = withSpring(1, { ...motionSprings.completion, overshootClamping: true })
    return () => {
      cancelAnimation(settleScale)
      settleScale.value = 1
    }
  }, [logged, reduced, settleScale])
  return settleStyle
}

function useCheckFill(done: boolean, feedback: boolean, press: SharedValue<boolean> | undefined, disabled: boolean, reduced: boolean, tokens: ReturnType<typeof createTokensV2>) {
  const rest = done ? tokens.fg1 : feedback ? tokens.bgHover : 'transparent'
  const down = done ? tokens.fg1 : tokens.bgHover
  // WHY: the tick has the canvas colour, so a fill that fades in hides it on the first frames https://web.dev/articles/rail
  const duration = reduced || done ? motionDurations.instant : motionDurations.press
  const animated = useAnimatedStyle((): { backgroundColor?: string } => press
    ? { backgroundColor: withTiming(press.value && !disabled ? down : rest, { duration, easing: Easing.bezier(...motionEasings.standard) }) }
    : {})
  return [{ backgroundColor: rest, transition: press ? undefined : toCssTransition(['background-color'], duration) }, animated] as const
}

export function HabitCheck({ status, label, unavailable = false, feedback = false, press, pressDisabled = false, progress, slipped = status === 'bad' ? true : undefined }: Readonly<HabitCheckProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const reduced = usePrefersReducedMotion()
  const ratio = habitCheckProgress(progress)
  const done = status === 'done' || (status !== 'bad' && progress !== undefined && ratio === 1)
  const settleStyle = useCompletionSettle(done, reduced)
  const accessibilityRole = label ? 'image' : undefined
  const [fill, pressedFill] = useCheckFill(done, feedback, press, pressDisabled, reduced, tokens)
  if (unavailable) return (
    <View testID="unavailable-status-dot"
      accessibilityRole={accessibilityRole} accessibilityLabel={label}
      style={{ width: HABIT_CHECK_SIZE, height: HABIT_CHECK_SIZE, borderRadius: HABIT_CHECK_SIZE / 2, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
        backgroundColor: tokens.bgWell, borderWidth: 0 }} />
  )
  const color = ringColor(status, progress !== undefined, slipped, tokens)
  return (
    <Animated.View testID="habit-check"
      accessibilityRole={accessibilityRole} accessibilityLabel={label}
      style={[{ width: HABIT_CHECK_SIZE, height: HABIT_CHECK_SIZE, borderRadius: HABIT_CHECK_SIZE / 2, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
        ...fill,
        borderWidth: done ? 0 : HABIT_CHECK_STROKE, borderColor: color }, settleStyle, pressedFill]}>
      {done ? <CompletedCheck feedback={feedback} press={pressDisabled ? undefined : press} fill={tokens.bgHoverOpaque} color={tokens.bg} /> : null}
      {slipped === undefined ? null : <SlipMark slipped={slipped} tokens={tokens} />}
      {!done && ratio > 0 ? <Svg width={HABIT_CHECK_SIZE} height={HABIT_CHECK_SIZE} style={{ position: 'absolute', top: -HABIT_CHECK_STROKE, left: -HABIT_CHECK_STROKE }}>
        <Path d={HABIT_CHECK_PATH} fill="none" stroke={tokens.primary}
          strokeWidth={HABIT_CHECK_STROKE} strokeDasharray={`${ratio * HABIT_CHECK_PERIMETER} ${HABIT_CHECK_PERIMETER}`} strokeLinecap="round" />
      </Svg> : null}
    </Animated.View>
  )
}

function CompletedCheck({ feedback, press, fill, color }: Readonly<{ feedback: boolean; press: SharedValue<boolean> | undefined; fill: string; color: string }>) {
  const layer: ViewProps = { testID: 'habit-check-feedback', pointerEvents: 'none', accessible: false, style: [StyleSheet.absoluteFill, { borderRadius: HABIT_CHECK_SIZE / 2, backgroundColor: fill }] }
  return <>
    {press ? <PressFill {...layer} press={press} restStyle={{ opacity: feedback ? 1 : 0 }} pressedStyle={{ opacity: 1 }} />
      : feedback ? <View {...layer} /> : null}
    <Check size={16} strokeWidth={2.5} color={color} />
  </>
}
