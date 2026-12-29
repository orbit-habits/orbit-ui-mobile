import { getHabitCheckLabelKeys } from '@orbit/shared/utils'
import { HABIT_CHECK_SIZE } from '@orbit/shared/utils/habit-row-status'
import { InsetFocusPressable as Pressable } from '@/components/ui/inset-focus-pressable'
import { View } from 'react-native'
import { PressScale } from '@/components/motion/press-scale'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreVertical } from '@/components/ui/icons'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { createTokensV2 } from '@/lib/theme'
import * as Menu from '@/components/ui/dropdown-menu'
import { HabitCheck } from './habit-check'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { CheckCircle } from './habit-row-check-circle'
import type { HabitRowActions } from './habit-row'
import { styles } from './habit-row-styles'
import { MotionPressable } from '@/components/ui/motion-pressable'

interface HabitRowTrailingProps {
  habit: NormalizedHabit
  hasChildren: boolean
  childrenDone: number
  childrenTotal: number
  isDoneForRange: boolean
  canLog: boolean
  dotState: HabitStatus
  hasMenuActions: boolean
  actions: HabitRowActions
  tokens: ReturnType<typeof createTokensV2>
  onToggleStatus: () => void
  completionReadOnly: boolean
  completionReason?: string
  completionStatusUnavailable: boolean
}

function completionRingLabel(unavailable: boolean, status: string | undefined, action: string, title: string): string {
  return unavailable || !status ? `${action}: ${title}` : `${status}, ${action}: ${title}`
}

function showParentRing(hasChildren: boolean, childrenTotal: number, unavailable: boolean): boolean {
  return hasChildren && childrenTotal > 0 && !unavailable
}

function InteractiveParentRing({
  habit, childrenDone, childrenTotal, isDoneForRange, dotState, onToggleStatus,
  completionReadOnly, completionReason, completionStatusUnavailable,
}: Readonly<HabitRowTrailingProps>) {
  const { t } = useTranslation()
  const [hovered, setHovered] = useState(false)
  const keys = getHabitCheckLabelKeys(habit.isBadHabit, dotState, isDoneForRange)
  const statusName = keys.statusKey ? t(keys.statusKey) : undefined
  const toggleLabel = t(keys.actionKey)
  const completionLabel = completionRingLabel(completionStatusUnavailable, statusName, toggleLabel, habit.title)
  return (
    <Pressable focusInset={(48 - HABIT_CHECK_SIZE) / 2} focusOffset={2} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} onPress={onToggleStatus} accessibilityRole="button" disabled={completionReadOnly}
      accessibilityState={{ disabled: completionReadOnly }}
      accessibilityHint={completionReadOnly ? completionReason : undefined}
      accessibilityLabel={`${completionLabel}, ${childrenDone}/${childrenTotal}`}
      style={[
        styles.parentRingButton,
        completionReadOnly ? { opacity: 0.4 } : null,
      ]}>
      {({ press }) => <PressScale pressed={press} disabled={completionReadOnly}>
        <HabitCheck status={dotState} slipped={habit.isBadHabit ? isDoneForRange : undefined} progress={{ done: childrenDone, total: childrenTotal }}
          feedback={hovered && !completionReadOnly} press={press} pressDisabled={completionReadOnly} />
      </PressScale>}
    </Pressable>
  )
}

/** The check of a row: a ring with the progress for a parent, a round check for the others. */
export function HabitRowCompletion(props: Readonly<HabitRowTrailingProps>) {
  const { t } = useTranslation()
  if (showParentRing(props.hasChildren, props.childrenTotal, props.completionStatusUnavailable)) {
    return <InteractiveParentRing {...props} />
  }
  const keys = getHabitCheckLabelKeys(props.habit.isBadHabit, props.dotState, props.isDoneForRange)
  const statusName = keys.statusKey ? t(keys.statusKey) : undefined
  const toggleLabel = t(keys.actionKey)
  const completionLabel = completionRingLabel(props.completionStatusUnavailable, statusName, toggleLabel, props.habit.title)
  return <CheckCircle state={props.dotState} slipped={props.habit.isBadHabit ? props.isDoneForRange : undefined} unavailable={props.completionStatusUnavailable}
    onToggle={props.onToggleStatus}
    disabled={props.completionReadOnly || (!props.canLog && !props.isDoneForRange)}
    accessibilityLabel={completionLabel}
    accessibilityHint={props.completionReadOnly ? props.completionReason : undefined} />
}

// react-doctor-disable-next-line no-many-boolean-props -- private row-internal cluster; the flags are independent render inputs from the parent row, not a combinatorial public API https://github.com/orbit-habits/orbit-ui-mobile/issues/243
export function HabitRowTrailing(props: Readonly<HabitRowTrailingProps & { leadCheck?: boolean }>) {
  const {
  actions,
  hasMenuActions,
  tokens,
  leadCheck = false,
  } = props
  const { t } = useTranslation()
  const [menuHovered, setMenuHovered] = useState(false)
  return (
    <View style={styles.trailing}>
      {leadCheck ? null : <HabitRowCompletion {...props} />}
      {hasMenuActions && (leadCheck || actions.onLongPressCard) ? (
        <Menu.Trigger asChild>
          <MotionPressable focusInset
            onHoverIn={() => setMenuHovered(true)}
            onHoverOut={() => setMenuHovered(false)}
            accessibilityRole="button"
            accessibilityLabel={t('habits.actions.more')}
            style={({ pressed }) => [
              styles.menuButton,
              menuHovered ? { backgroundColor: tokens.bgHover } : null,
              pressed ? { backgroundColor: tokens.bgHover } : null,
            ]}
          >
            <MoreVertical
              size={20}
              color={tokens.fg3}
              strokeWidth={2}
            />
          </MotionPressable>
        </Menu.Trigger>
      ) : null}
    </View>
  )
}
