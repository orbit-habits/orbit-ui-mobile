import { ShellContent } from '@/components/shell/shell-content'
import { useState, type ReactNode } from 'react'
import { SPACING, TOUCH_TARGET_MIN, typeRoles } from '@orbit/shared/theme'
import { MAX_BULK_OPERATION_SIZE } from '@orbit/shared/api'
import { useTranslation } from 'react-i18next'
import { StyleSheet, Text, View } from 'react-native'
import Animated, { type SharedValue } from 'react-native-reanimated'
import { Touchable, type TouchableProps } from 'react-native-gesture-handler'
import { PressFill } from '@/components/motion/press-fill'
import { PressScale } from '@/components/motion/press-scale'
import { usePressColor, usePressValue } from '@/components/motion/press-value'
import { CheckCircle2, FastForward, ArrowsMove, Trash2, X } from '@/components/ui/icons'
import { createTokensV2, radius } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { insetHairlineRing } from '@/components/ui/inset-hairline-ring'

interface SelectionTrayProps {
  count: number
  skippableCount?: number
  allSelected: boolean
  onSelectAll: () => void
  onDeselectAll: () => void
  onLog: () => void
  onSkip: () => void
  onMove: () => void
  onDelete: () => void
  onClose: () => void
  countSuffixLabel: string
  selectAllLabel: string
  deselectAllLabel: string
  logLabel: string
  skipLabel: string
  moveLabel: string
  deleteLabel: string
  closeLabel: string
  completionReadOnly?: boolean
  completionReason?: string
}

// WHY: The gesture handler `Pressable` keeps `pressed` in state on every press, so this takes the `Touchable` under it https://github.com/software-mansion/react-native-gesture-handler/blob/v3.3.0/packages/react-native-gesture-handler/src/v3/components/PressableWithTouchable.tsx
function TrayPressable({ disabled = false, children, ...props }: Readonly<Omit<TouchableProps, 'children' | 'onPressIn' | 'onPressOut'> & { children: (press: SharedValue<boolean>) => ReactNode }>) {
  const press = usePressValue()
  return (
    <PressScale pressed={press.pressed} disabled={Boolean(disabled)}>
      <Touchable {...props} accessible disabled={disabled} onPressIn={press.onPressIn} onPressOut={press.onPressOut}>
        {children(press.pressed)}
      </Touchable>
    </PressScale>
  )
}

function ActionFill({ press, rest, down }: Readonly<{ press: SharedValue<boolean>; rest: string; down: string }>) {
  return <PressFill press={press} restStyle={{ backgroundColor: rest }} pressedStyle={{ backgroundColor: down }} pointerEvents="none" accessible={false} data-press-fill="" style={styles.actionFill} />
}

function SelectAllFace({ press, label }: Readonly<{ press: SharedValue<boolean>; label: string }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const tint = usePressColor(press, tokens.fg2, tokens.fg1)
  return (
    <>
      <PressFill
        press={press}
        restStyle={{ opacity: 0 }}
        pressedStyle={{ opacity: 1 }}
        testID="selection-all-fill"
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.selectAllFill, { backgroundColor: tokens.bgHoverOpaque }]}
      />
      <Animated.Text style={[styles.selectAllText, { color: tokens.fg2 }, tint]}>{label}</Animated.Text>
    </>
  )
}

function SelectionAction({
  label, hint, disabled, onPress, pressedFill, children,
}: Readonly<{
  label: string
  hint?: string
  disabled: boolean
  onPress: () => void
  pressedFill: string
  children: ReactNode
}>) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)

  return (
    <TrayPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(!disabled)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(!disabled)}
      onBlur={() => setFocused(false)}
      style={[styles.actionBtn, disabled ? styles.disabled : null]}
    >
      {(press) => (
        <>
          <ActionFill press={press} rest={(hovered || focused) && !disabled ? pressedFill : 'transparent'} down={disabled ? 'transparent' : pressedFill} />
          {children}
        </>
      )}
    </TrayPressable>
  )
}

/**
 * Bulk actions on a solid sheet surface, rendered in the shell composer slot
 * while select mode is active.
 */
export function SelectionTray({
  count,
  skippableCount = count,
  allSelected,
  onSelectAll,
  onDeselectAll,
  onLog,
  onSkip,
  onMove,
  onDelete,
  onClose,
  countSuffixLabel,
  selectAllLabel,
  deselectAllLabel,
  logLabel,
  skipLabel,
  moveLabel,
  deleteLabel,
  closeLabel,
  completionReadOnly = false,
  completionReason,
}: Readonly<SelectionTrayProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const { t } = useTranslation()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const disabled = count === 0
  const completionDisabled = disabled || completionReadOnly
  const moveLimitReason = count > MAX_BULK_OPERATION_SIZE
    ? t('habits.bulkBar.moveLimit', { limit: MAX_BULK_OPERATION_SIZE }) : undefined
  const moveDisabled = disabled || Boolean(moveLimitReason)

  return (
    <ShellContent><View
      testID="selection-tray-bar"
      style={[
        styles.bar,
        {
          backgroundColor: tokens.bgSheet,
          outlineColor: tokens.hairline,
        },
      ]}
    >
      <View testID="selection-tray-caption" style={styles.captionRow}>
        <Text style={[styles.countLine, { color: tokens.fg3 }]}>
          <Text
            style={[styles.countValue, { color: tokens.fg1 }]}
          >
            {count}
          </Text>
          {' '}
          {countSuffixLabel}
        </Text>
        <TrayPressable
          accessibilityRole="button"
          onPress={allSelected ? onDeselectAll : onSelectAll}
          style={styles.selectAllBtn}
        >
          {(press) => <SelectAllFace press={press} label={allSelected ? deselectAllLabel : selectAllLabel} />}
        </TrayPressable>
      </View>
      <View style={styles.actions}>
        <SelectionAction
          label={logLabel}
          disabled={completionDisabled}
          hint={completionReadOnly ? completionReason : undefined}
          onPress={onLog}
          pressedFill={tokens.bgHoverOpaque}
        >
          <CheckCircle2 size={20} color={tokens.fg1} strokeWidth={2} />
        </SelectionAction>
        {skippableCount > 0 || disabled ? <SelectionAction
          label={skipLabel}
          disabled={skippableCount === 0 || completionReadOnly}
          hint={completionReadOnly ? completionReason : undefined}
          onPress={onSkip}
          pressedFill={tokens.bgHoverOpaque}
        >
          <FastForward size={20} color={tokens.fg3} strokeWidth={2} />
        </SelectionAction> : null}
        <SelectionAction
          label={moveLabel}
          disabled={moveDisabled}
          hint={moveLimitReason}
          onPress={onMove}
          pressedFill={tokens.bgHoverOpaque}
        >
          <ArrowsMove size={20} color={tokens.fg2} strokeWidth={2} />
        </SelectionAction>
        <SelectionAction
          label={deleteLabel}
          disabled={disabled}
          onPress={onDelete}
          pressedFill={tokens.bgHoverOpaque}
        >
          <Trash2 size={20} color={tokens.statusBad} strokeWidth={2} />
        </SelectionAction>
        <View style={styles.spacer} />
        <TrayPressable
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
          onPress={onClose}
          style={styles.actionBtn}
        >
          {(press) => (
            <>
              <ActionFill press={press} rest="transparent" down={tokens.bgHoverOpaque} />
              <X size={20} color={tokens.fg2} strokeWidth={2} />
            </>
          )}
        </TrayPressable>
      </View>
      {skippableCount > 0 && skippableCount < count ? <Text style={[styles.moveLimit, { color: tokens.fg2 }]}>{t('habits.bulkBar.skipEligible', { count: skippableCount })}</Text> : null}
      {moveLimitReason ? <Text style={[styles.moveLimit, { color: tokens.fg2 }]}>{moveLimitReason}</Text> : null}
    </View></ShellContent>
  )
}

const styles = StyleSheet.create({
  bar: {
    borderRadius: radius.xl,
    ...insetHairlineRing,
    paddingHorizontal: SPACING.s16,
    paddingVertical: SPACING.s12,
    gap: 8,
  },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  countLine: {
    fontFamily: 'GeistMono_400Regular',
    fontSize: 12,
    letterSpacing: 0.24,
  },
  countValue: {
    fontFamily: 'GeistMono_500Medium',
    fontVariant: ['tabular-nums'],
  },
  selectAllBtn: {
    minHeight: TOUCH_TARGET_MIN,
    minWidth: TOUCH_TARGET_MIN,
    borderRadius: 999,
    overflow: 'hidden',
    justifyContent: 'center',
    paddingVertical: SPACING.s4,
    paddingHorizontal: SPACING.s4,
  },
  selectAllFill: {
    position: 'absolute',
    inset: 0,
    borderRadius: 999,
  },
  selectAllText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 12,
    textDecorationLine: 'underline',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  actionBtn: {
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
    borderRadius: 999,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionFill: {
    position: 'absolute',
    inset: 0,
    borderRadius: 999,
  },
  disabled: {
    opacity: 0.45,
  },
  spacer: {
    flex: 1,
  },
  moveLimit: {
    fontFamily: 'Geist_400Regular',
    fontSize: typeRoles.secondary.size,
    lineHeight: typeRoles.secondary.size * typeRoles.secondary.lineHeight,
  },
})
