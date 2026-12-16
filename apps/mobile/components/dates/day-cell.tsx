import { DayFocusReport, MovingDaySelection } from './month-selection'
import { DayColumnContent } from './day-column-content'
import { DAY_NUMERAL_FONT_SIZE, useDayCircle } from './day-circle-size'
import { MONTH_GRID_TARGET_MIN, motionDurations, motionEasings } from '@orbit/shared/theme'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DayCellProps, DayOutcome } from '@orbit/shared/contracts/dates'
import { buildDayCellAccessibleName, resolveDayCellOutcome } from '@orbit/shared/utils'
import {
  // react-doctor-disable-next-line rn-prefer-reanimated -- WHY: RN Animated supports SVG stroke props while the pinned Reanimated ABI awaits https://github.com/thomasluizon/orbit-ui-mobile/issues/243.
  Animated,
  Pressable, StyleSheet, Text, View, type AccessibilityState,
} from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import Reanimated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { usePressValue } from '@/components/motion/press-value'
import { useFlag } from '@/hooks/use-flag'
import { toAnimatedEasing, usePrefersReducedMotion } from '@/lib/motion'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

type Tokens = ReturnType<typeof createTokensV2>

const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const PressView = Reanimated.createAnimatedComponent(View)

function PartialArc({ size, stroke, fraction, color }: Readonly<{ size: number; stroke: number; fraction: number; color: string }>) {
  const guided = useFlag('orbit_guided_flows')
  const reducedMotion = usePrefersReducedMotion()
  const still = !guided || reducedMotion
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const target = circumference * (1 - fraction)
  const [offset] = useState(() => new Animated.Value(target))
  const shown = useRef(target)
  useEffect(() => {
    if (shown.current === target) return undefined
    shown.current = target
    offset.stopAnimation()
    if (still) {
      offset.setValue(target)
      return undefined
    }
    const sweep = Animated.timing(offset, { toValue: target, duration: motionDurations.slow, easing: toAnimatedEasing(motionEasings.standard), useNativeDriver: false })
    sweep.start()
    return () => sweep.stop()
  }, [offset, still, target])
  return <AnimatedCircle testID="day-arc" cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={color} strokeDasharray={[circumference, circumference]} strokeDashoffset={offset}
    strokeLinecap="round" strokeWidth={stroke} rotation={-90} origin={`${size / 2}, ${size / 2}`} />
}

type Down = Readonly<{ held: boolean; press: SharedValue<boolean> | undefined }>
type ContentsProps = Readonly<{ props: DayCellProps; outcome: DayOutcome; size: number; numeralScaleLimit: number; tokens: Tokens; down: Down }>

const takesDown = ({ held, press }: Down) => held || press !== undefined

function useDownColor({ held, press }: Down, rest: string, pressed: string) {
  return useAnimatedStyle(() => ({ backgroundColor: held || press?.value ? pressed : rest }))
}

function PressFill({ size, tokens, down }: Readonly<{ size: number; tokens: Tokens; down: Down }>) {
  const paint = useDownColor(down, 'transparent', tokens.bgHover)
  return <PressView pointerEvents="none" testID="day-press-fill" style={[styles.pressFill, { borderRadius: size / 2 }, paint]} />
}

function DayCellContents({ props, outcome, size, numeralScaleLimit, tokens, down }: ContentsProps) {
  const stroke = 2
  const radius = (size - stroke) / 2
  const fraction = props.scheduled && props.done !== undefined ? Math.max(0, Math.min(1, props.done / props.scheduled)) : 0.5
  const fill = outcome === 'full' ? tokens.fg1 : 'transparent'
  const borderColor = outcome === 'none' ? tokens.statusEmpty : 'transparent'
  const textColor = outcome === 'full' ? tokens.bg : tokens.fg2

  return (
    <View testID="day-disc" style={[styles.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill, borderColor, borderWidth: borderColor === 'transparent' ? 0 : 2 }]}>
      {outcome === 'full' && takesDown(down) ? <PressFill size={size} tokens={tokens} down={down} /> : null}
      {outcome === 'partial' ? (
        <Svg width="100%" height="100%" viewBox={`0 0 ${size} ${size}`} style={styles.arc}>
          <Circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={tokens.statusEmpty} strokeWidth={stroke} />
          <PartialArc key={size} size={size} stroke={stroke} fraction={fraction} color={tokens.primary} />
        </Svg>
      ) : null}
      <Text maxFontSizeMultiplier={numeralScaleLimit} style={[styles.numeral, { color: textColor, fontWeight: props.today ? '500' : '400' }]}>{props.day}</Text>
    </View>
  )
}

function HabitHistoryContents({ props, outcome, size, numeralScaleLimit, tokens, down }: ContentsProps) {
  const missed = outcome === 'none' || outcome === 'partial'
  const dimmed = outcome === 'not-scheduled'
  let textColor = tokens.fg2
  if (outcome === 'full') textColor = tokens.bg
  else if (missed) textColor = tokens.fg2
  return (
    <View testID="day-disc" style={[styles.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: outcome === 'full' ? tokens.fg1 : 'transparent', opacity: dimmed ? 0.4 : 1 }]}>
      {outcome === 'full' && takesDown(down) ? <PressFill size={size} tokens={tokens} down={down} /> : null}
      <Text maxFontSizeMultiplier={numeralScaleLimit} style={[styles.numeral, { color: textColor, fontWeight: props.today ? '500' : '400' }]}>{props.day}</Text>
      {missed ? <View style={[styles.missedDot, { backgroundColor: tokens.statusEmpty }]} /> : null}
    </View>
  )
}

function useYieldMovingSelection(yielding: boolean) {
  const reportFocus = useContext(DayFocusReport)
  useLayoutEffect(() => {
    if (!yielding) return undefined
    reportFocus(true)
    return () => reportFocus(false)
  }, [reportFocus, yielding])
}

function DayFocusRing({ size, tokens }: Readonly<{ size: number; tokens: Tokens }>) {
  return (
    <View pointerEvents="none" testID="day-focus-ring" style={[styles.pressFill, { borderRadius: size / 2, borderColor: tokens.fg1, borderWidth: 2 }]}>
      <View pointerEvents="none" testID="day-focus-band" style={[styles.pressFill, { borderRadius: size / 2 - 2, borderColor: tokens.bg, borderWidth: 2 }]} />
    </View>
  )
}

type MobileDayCellProps = DayCellProps & {
  accessibilityState?: AccessibilityState
  press?: SharedValue<boolean>
}

function DayCellBody({ props, outcome, size, numeralScaleLimit, tokens, down }: ContentsProps) {
  if (props.future) return <Text testID="day-future-numeral" maxFontSizeMultiplier={numeralScaleLimit} style={[styles.numeral, { color: tokens.fg2 }]}>{props.day}</Text>
  if (props.habitHistory) return <HabitHistoryContents props={props} outcome={outcome} size={size} numeralScaleLimit={numeralScaleLimit} tokens={tokens} down={down} />
  return <DayCellContents props={props} outcome={outcome} size={size} numeralScaleLimit={numeralScaleLimit} tokens={tokens} down={down} />
}

function DayCellCircle({ props, tokens, down, focused }: Readonly<{ props: DayCellProps; tokens: Tokens; down: Down; focused: boolean }>) {
  const { size, numeralScaleLimit } = useDayCircle()
  const moving = useContext(MovingDaySelection)
  const outcome = resolveDayCellOutcome(props)
  const contents = <DayCellBody props={props} outcome={outcome} size={size} numeralScaleLimit={numeralScaleLimit} tokens={tokens} down={down} />
  const restingFill = props.loggable || props.raised ? tokens.bgWell : 'transparent'
  const circlePaint = useDownColor(down, props.selected ? tokens.selectionBg : restingFill, props.selected ? tokens.selectionBg : 'transparent')
  const focusVisible = focused || Boolean(props.focused)
  const heldByMovingSelection = Boolean(props.selected) && moving
  useYieldMovingSelection(focusVisible && heldByMovingSelection)
  const positionRing = (props.today || props.selected) && !focusVisible && !heldByMovingSelection
    ? <View pointerEvents="none" testID={props.today ? 'day-today-ring' : 'day-selection-ring'} style={[styles.pressFill, { borderRadius: size / 2, borderColor: tokens.primary, borderWidth: 2 }]} />
    : null
  return <DayColumnContent><PressView testID="day-circle" style={[styles.container, { width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }, circlePaint]}>
    {!props.selected && takesDown(down) ? <PressFill size={size} tokens={tokens} down={down} /> : null}
    {contents}
    {positionRing}
    {focusVisible ? <DayFocusRing size={size} tokens={tokens} /> : null}
  </PressView></DayColumnContent>
}

export function DayCell(props: Readonly<MobileDayCellProps>) {
  const ownPress = usePressValue()
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const outcome = resolveDayCellOutcome(props)
  const size = props.size ?? MONTH_GRID_TARGET_MIN
  const interactive = Boolean(props.loggable) && !props.outsideMonth
  const containerStyle = [styles.container, { width: '100%' as const, minHeight: Math.max(size, MONTH_GRID_TARGET_MIN) }, props.outsideMonth ? styles.outsideMonth : null]
  const state = { ...props.accessibilityState, selected: props.selected, disabled: !props.loggable }
  const testID = `day-cell-${outcome}${props.outsideMonth ? '-outside-month' : ''}`
  const down = { held: hovered || Boolean(props.pressed), press: interactive ? ownPress.pressed : props.press }
  const circle = <DayCellCircle props={props} tokens={tokens} down={down} focused={focused} />

  if (interactive) {
    return <Pressable accessibilityRole="button" accessibilityLabel={buildDayCellAccessibleName(props, outcome)} accessibilityState={state}
      onPress={props.onPress} onPressIn={ownPress.onPressIn} onPressOut={ownPress.onPressOut} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      testID={testID} style={containerStyle}>{circle}</Pressable>
  }
  return <View accessibilityRole="image" accessibilityLabel={props.outsideMonth ? undefined : buildDayCellAccessibleName(props, outcome)} accessibilityState={state}
    accessibilityElementsHidden={props.outsideMonth} importantForAccessibility={props.outsideMonth ? 'no-hide-descendants' : 'auto'} testID={testID} style={containerStyle}>{circle}</View>
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center' },
  pressFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  disc: { alignItems: 'center', justifyContent: 'center' },
  arc: { position: 'absolute', top: 0, left: 0 },
  numeral: { fontFamily: 'GeistMono_400Regular', fontSize: DAY_NUMERAL_FONT_SIZE, fontVariant: ['tabular-nums'] },
  outsideMonth: { opacity: 0 },
  missedDot: { position: 'absolute', width: 3, height: 3, borderRadius: 2, bottom: 4 },
})
