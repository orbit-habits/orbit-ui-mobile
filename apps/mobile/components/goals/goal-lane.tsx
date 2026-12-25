import { useEffect, useEffectEvent, useRef } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import type { Goal } from '@orbit/shared/types/goal'
import { getProgressGoalLabelKey, goalNumber } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { usePressValue } from '@/components/motion/press-value'
import { PersonalText } from '@/components/ui/personal-text'
import { usePrefersReducedMotion } from '@/lib/motion'
import { kitType } from '@/lib/theme'
import { useGoalDrag } from '@/components/progress/use-goal-drag'
import { useDeadlineWords } from './use-deadline-words'

const SWEEP_MS = 900
const FLAG = { pole: 22, cloth: 11, half: 5 }

type GoalTranslate = ReturnType<typeof useTranslation>['t']

function goalAccessibilityLabel(goal: Goal, labelKey: ReturnType<typeof getProgressGoalLabelKey>, position: string, t: GoalTranslate, locale: string) {
  const state = t(labelKey ?? 'goals.status.active')
  if (goal.status === 'Abandoned') return t('progressScreen.goals.accessibleLabelWithoutProgress', { title: goal.title, state, position })
  return t('progressScreen.goals.accessibleLabel', { title: goal.title, state, progress: t('progressScreen.goals.progress', { current: goalNumber(goal.currentValue, locale), target: goalNumber(goal.targetValue, locale), unit: goal.unit }), position })
}

/** The flag at the end of a line. */
export function LaneFlag() {
  const tokens = usePaperTokens()
  return <View style={[styles.pole, { borderLeftColor: tokens.fg3 }]}><View style={[styles.cloth, { borderLeftColor: tokens.primarySoft }]} /></View>
}

function Lane({ goal, index, sweepFrom, onSwept }: Readonly<{ goal: Goal; index: number; sweepFrom: number | null; onSwept?: () => void }>) {
  const tokens = usePaperTokens()
  const reduced = usePrefersReducedMotion()
  const anchor = useSceneAnchor('lane', index)
  const go = Math.max(0, Math.min(1, goal.progressPercentage / 100))
  const fill = useSharedValue(sweepFrom === null ? go : Math.max(0, Math.min(1, sweepFrom / 100)))
  const swept = useEffectEvent(() => onSwept?.())
  useEffect(() => {
    fill.value = reduced ? go : withTiming(go, { duration: SWEEP_MS, easing: Easing.bezier(0.16, 1, 0.3, 1) })
    swept()
  }, [fill, go, reduced])
  const grown = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }))
  return (
    <View ref={anchor} collapsable={false} testID={`goal-lane-${goal.id}`} style={[styles.lane, { backgroundColor: tokens.bgElev2 }]}>
      <Animated.View style={[styles.fill, { backgroundColor: tokens.fg1 }, grown]} />
      <LaneFlag />
    </View>
  )
}

interface GoalLaneProps {
  goal: Goal
  index: number
  total: number
  canReorder: boolean
  isDragging: boolean
  sweepFrom: number | null
  onSwept?: () => void
  onDrag?: () => void
  onMove: (goalId: string, target: number) => void
  onOpen: () => void
  onRegister: (goalId: string, instance: View | null) => void
}

/** A goal as a line to its flag. A press opens the goal, a drag or the move actions of a screen reader order it. */
export function GoalLane({ goal, index, total, canReorder, isDragging, sweepFrom, onSwept, onDrag, onMove, onOpen, onRegister }: Readonly<GoalLaneProps>) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const tokens = usePaperTokens()
  const { suppressPress, ...gesture } = useGoalDrag(canReorder ? onDrag : undefined)
  const focusRef = useRef<View>(null)
  const press = usePressValue()
  const anchor = useSceneAnchor('goal', index)
  const deadline = useDeadlineWords(goal)
  const held = useAnimatedStyle(() => ({ opacity: isDragging ? 0.5 : press.pressed.value ? 0.6 : 1 }))
  useEffect(() => {
    onRegister(goal.id, focusRef.current)
    return () => onRegister(goal.id, null)
  }, [goal.id, onRegister])
  const labelKey = getProgressGoalLabelKey(goal)
  const abandoned = goal.status === 'Abandoned'
  const progress = t('progressScreen.goals.progress', { current: goalNumber(goal.currentValue, locale), target: goalNumber(goal.targetValue, locale), unit: goal.unit })
  const move = (name: string) => { if (name === 'decrement') onMove(goal.id, index - 1); if (name === 'increment') onMove(goal.id, index + 1) }
  return (
    <Pressable ref={focusRef} testID={`goal-card-${goal.id}`} accessible accessibilityRole="button" accessibilityLabel={goalAccessibilityLabel(goal, labelKey, t('progressScreen.goals.position', { position: index + 1, total }), t, locale)}
      accessibilityHint={canReorder ? t('progressScreen.goals.reorderHint') : undefined}
      accessibilityActions={canReorder ? [{ name: 'decrement', label: t('progressScreen.goals.moveUp') }, { name: 'increment', label: t('progressScreen.goals.moveDown') }] : undefined}
      onAccessibilityAction={canReorder ? (event) => move(event.nativeEvent.actionName) : undefined}
      {...gesture} onPressIn={press.onPressIn} onPressOut={press.onPressOut} onPress={() => { if (!suppressPress()) onOpen() }} style={styles.goal}>
      <Animated.View ref={anchor} collapsable={false} style={[styles.body, held]}>
        <View style={index === 0 && !abandoned ? styles.first : null}><PersonalText size="md" weight={600} leading="readable" tone={abandoned ? 'fg3' : 'fg1'}>{goal.title}</PersonalText></View>
        {abandoned ? null : <Lane goal={goal} index={index} sweepFrom={sweepFrom} onSwept={onSwept} />}
        <View style={styles.small}>
          <Text style={[kitType.note, { color: tokens.fg3 }]}>{abandoned ? t(labelKey ?? 'goals.status.abandoned') : progress}</Text>
          {abandoned || !deadline ? null : <Text style={[kitType.note, { color: tokens.fg3 }]}>{deadline}</Text>}
        </View>
      </Animated.View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  goal: { minHeight: 48, justifyContent: 'center' },
  body: { gap: 12 },
  first: { paddingBottom: 32 },
  lane: { height: 4, borderRadius: 2, marginRight: 16 },
  fill: { height: 4, borderRadius: 2 },
  pole: { position: 'absolute', right: -12, bottom: 0, width: 14, height: FLAG.pole, borderLeftWidth: 2 },
  cloth: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, borderTopWidth: FLAG.half, borderBottomWidth: FLAG.half, borderLeftWidth: FLAG.cloth, borderTopColor: 'transparent', borderBottomColor: 'transparent' },
  small: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
})
