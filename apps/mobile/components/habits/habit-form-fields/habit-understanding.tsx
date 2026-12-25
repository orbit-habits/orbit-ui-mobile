import { useHabitFormInteraction } from './habit-form-interaction'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { HabitUnderstandingProps, HabitRepeatIntervalProps } from '@orbit/shared/utils'
import { MAX_HABIT_INTERVAL_WEEKS } from '@orbit/shared/types/habit'
import { Minus, Plus } from '@/components/ui/icons'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { KIT_FONT_SCALE, kitType, createTokensV2, radius } from '@/lib/theme'
import { WeekdayPicker } from '@/components/ui/weekday-picker'
import { useAppTheme } from '@/lib/use-app-theme'

type AppTokens = ReturnType<typeof createTokensV2>

function createStyles(tokens: AppTokens) {
  return StyleSheet.create({
    week: { paddingTop: 24 },
    meta: { color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 12 },
    stepper: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    stepButton: {
      overflow: 'hidden',
      alignItems: 'center',
      backgroundColor: tokens.bgWell,
      borderColor: tokens.hairline,
      borderRadius: radius.full,
      borderWidth: 1,
      height: TOUCH_TARGET_MIN,
      justifyContent: 'center',
      width: TOUCH_TARGET_MIN,
    },
    quantity: {
      color: tokens.fg1,
      fontFamily: 'Geist_500Medium',
      fontSize: 20,
      minWidth: 28,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    disabled: { opacity: 0.4 },
  })
}

interface ScheduleCorrectionProps extends Pick<HabitUnderstandingProps, 'days' | 'daily' | 'dayOptions' | 'quantity' | 'scheduleLocked' | 'onToggleDay' | 'onQuantityChange' | 'labels' | 'proposed'> {
  hidden?: boolean
  showCount: boolean
  tokens: AppTokens
  styles: ReturnType<typeof createStyles>
}

function ScheduleCorrections({ hidden = false, proposed = false, days, daily = false, dayOptions, quantity, showCount, scheduleLocked = false, onToggleDay, onQuantityChange, labels, tokens, styles }: Readonly<ScheduleCorrectionProps>) {
  const { disabled } = useHabitFormInteraction()
  scheduleLocked = scheduleLocked || disabled
  if (hidden) return null
  return (
    <>
      <View style={styles.week}><WeekdayPicker label={labels.days} days={days} daily={daily} dayOptions={dayOptions} proposed={proposed} scheduleLocked={scheduleLocked} onToggleDay={onToggleDay} /></View>
      {showCount ? (
        <View style={styles.stepper}>
          <Pressable accessibilityRole="button" accessibilityLabel={labels.less} disabled={scheduleLocked} style={[styles.stepButton, scheduleLocked ? styles.disabled : null]} onPress={() => onQuantityChange(Math.max(1, quantity - 1))}>
            <Minus size={20} strokeWidth={2} color={tokens.fg2} />
          </Pressable>
          <Text style={[styles.quantity, proposed ? { color: tokens.fg3 } : null]}>{quantity}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={labels.more} disabled={scheduleLocked} style={[styles.stepButton, scheduleLocked ? styles.disabled : null]} onPress={() => onQuantityChange(quantity + 1)}>
            <Plus size={20} strokeWidth={2} color={tokens.fg2} />
          </Pressable>
          <Text numberOfLines={1} style={styles.meta}>{labels.count(quantity)}</Text>
        </View>
      ) : null}
    </>
  )
}

/** The weekday picker and the count stepper of a repeat, with the tokens of the current theme. The repeat step of the guided flow hosts them. */
export function HabitScheduleCorrections(props: Readonly<Omit<ScheduleCorrectionProps, 'tokens' | 'styles'>>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const styles = useMemo(() => createStyles(tokens), [tokens])
  return <ScheduleCorrections {...props} tokens={tokens} styles={styles} />
}

export function HabitRepeatInterval({ visible, intervalWeeks, scheduleLocked = false, onIntervalWeeksChange, labels }: Readonly<HabitRepeatIntervalProps>) {
  const { disabled } = useHabitFormInteraction()
  const locked = scheduleLocked || disabled
  const tokens = usePaperTokens()
  if (!visible) return null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginHorizontal: -SPACING.s12 }}>
      <Press accessibilityRole="button" accessibilityLabel={labels.repeatLess} disabled={locked || intervalWeeks <= 1} onPress={() => onIntervalWeeksChange(Math.max(1, intervalWeeks - 1))}
        style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center', opacity: locked || intervalWeeks <= 1 ? 0.4 : 1 }}>
        <Minus size={20} strokeWidth={2} color={tokens.fg1} />
      </Press>
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.answer, { color: tokens.fg1 }]}>{labels.repeat(intervalWeeks)}</Text>
      <Press accessibilityRole="button" accessibilityLabel={labels.repeatMore} disabled={locked || intervalWeeks >= MAX_HABIT_INTERVAL_WEEKS} onPress={() => onIntervalWeeksChange(Math.min(MAX_HABIT_INTERVAL_WEEKS, intervalWeeks + 1))}
        style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center', opacity: locked || intervalWeeks >= MAX_HABIT_INTERVAL_WEEKS ? 0.4 : 1 }}>
        <Plus size={20} strokeWidth={2} color={tokens.fg1} />
      </Press>
    </View>
  )
}
