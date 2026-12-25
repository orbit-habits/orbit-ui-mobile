import { useSheetTokens } from '@/components/kit/paper'
import { TypedTextInput } from '@/components/ui/typed-text-input'
import { INTERACTION_FILL_CLEARANCE, SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { useEffect, useRef, useState } from 'react'
import { InsetFocusPressable } from './inset-focus-pressable'
import { PressScale } from '@/components/motion/press-scale'
import { useSharedValue, useAnimatedStyle } from 'react-native-reanimated'
import { MotionPressable } from '@/components/ui/motion-pressable'
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useTranslation } from 'react-i18next'
import { GestureDetector, GestureHandlerRootView, useNativeGesture, useTapGesture, type NativeGesture } from 'react-native-gesture-handler'
import type { TimeFieldProps } from '@orbit/shared/contracts/forms'
import {
  DAY_PERIODS,
  resolveHourCycle,
  changeTimeFieldInput,
  commitTimeFieldPickerDraft,
  initialTimeFieldPickerDraft,
  presentTimeFieldValue,
  parseTypedTimeFieldValue,
  reconcileTimeFieldInput,
  selectTimeFieldHour,
  selectTimeFieldMinute,
  selectTimeFieldPeriod,
  HOURS_12,
  HOURS_24,
  MINUTES,
  padTimePart,
  to12Hour,
  type DayPeriod,
} from '@orbit/shared/utils'
import { Clock3, X } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { Proposed } from '@/components/ui/proposed'
import { RadioGroup, RadioItem } from '@/components/ui/radio-group'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useProfile } from '@/hooks/use-profile'

const ROW_HEIGHT = TOUCH_TARGET_MIN
const COLUMN_HEIGHT = 220

type Tokens = ReturnType<typeof createTokensV2>

type MobileTimeFieldProps = TimeFieldProps & {
  containerStyle?: StyleProp<ViewStyle>
}

interface TimeColumnProps {
  values: readonly (number | string)[]
  selected: number | string
  formatValue: (value: number | string) => string
  label: string
  tokens: Tokens
  onSelect: (value: number | string) => void
}

function useHeldByPressOrTouch() {
  const held = useSharedValue(false)
  const holders = useRef({ press: false, touch: false })
  function hold(holder: 'press' | 'touch', down: boolean) {
    holders.current[holder] = down
    held.value = holders.current.press || holders.current.touch
  }
  return { held, hold }
}

function TimeOption({
  formattedValue,
  onSelect,
  selected,
  scrollGesture,
  tokens,
}: Readonly<{
  formattedValue: string
  onSelect: () => void
  selected: boolean
  scrollGesture: NativeGesture
  tokens: Tokens
}>) {
  const { held, hold } = useHeldByPressOrTouch()
  const restFill = selected ? tokens.bgHover : 'transparent'
  const heldFill = tokens.bgHover
  const fillStyle = useAnimatedStyle(() => ({ backgroundColor: held.value ? heldFill : restFill }))
  const tapGesture = useTapGesture({
    maxDistance: 8,
    maxDuration: 2 ** 31 - 1,
    simultaneousWith: scrollGesture,
    runOnJS: true,
    onBegin: () => hold('touch', true),
    onDeactivate: (event) => { if (!event.canceled && !selected) onSelect() },
    onFinalize: () => hold('touch', false),
  })
  return (
    <GestureDetector gesture={tapGesture}><RadioItem selected={selected} onSelect={onSelect}>
      <InsetFocusPressable selectionRingWidth={2}
        focusColor={tokens.fg1}
        accessibilityLabel={formattedValue}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        onPressIn={() => hold('press', true)}
        onPressOut={() => hold('press', false)}
        style={[styles.option, fillStyle as ViewStyle]}
      >
        <PressScale pressed={held} disabled={false}>
          <Text
            style={[
              styles.optionLabel,
              { color: tokens.fg1 },
            ]}
          >
            {formattedValue}
          </Text>
        </PressScale>
      </InsetFocusPressable>
    </RadioItem></GestureDetector>
  )
}

function TimeColumn({
  values,
  selected,
  formatValue,
  label,
  tokens,
  onSelect,
}: Readonly<TimeColumnProps>) {
  const scrollGesture = useNativeGesture({
    shouldActivateOnStart: true,
    disallowInterruption: true,
    shouldCancelWhenOutside: false,
    runOnJS: true,
  })
  const listRef = useRef<ScrollView>(null)
  const viewportHeightRef = useRef(0)
  const selectedIndex = values.indexOf(selected)

  function revealSelected(height: number) {
    if (selectedIndex < 0 || height <= 0) return
    const contentHeight = values.length * ROW_HEIGHT + Math.max(0, values.length - 1) * INTERACTION_FILL_CLEARANCE + SPACING.s8
    const centeredOffset = SPACING.s4 + selectedIndex * (ROW_HEIGHT + INTERACTION_FILL_CLEARANCE) - height / 2 + ROW_HEIGHT / 2
    listRef.current?.scrollTo({
      y: Math.max(0, Math.min(centeredOffset, contentHeight - height)),
      animated: false,
    })
  }

  return (
    <RadioGroup accessibilityLabel={label} style={styles.column}>
      <GestureHandlerRootView style={styles.columnScroll}>
        <GestureDetector gesture={scrollGesture}>
          <ScrollView
            ref={listRef}
            contentContainerStyle={styles.columnContent}
            nestedScrollEnabled={false}
            overScrollMode="never"
            onLayout={(event) => {
              viewportHeightRef.current = event.nativeEvent.layout.height
              revealSelected(viewportHeightRef.current)
            }}
            onContentSizeChange={() => revealSelected(viewportHeightRef.current)}
            showsVerticalScrollIndicator
            style={styles.columnScroll}
          >
            {values.map((option) => (
              <TimeOption
                key={String(option)}
                formattedValue={formatValue(option)}
                selected={option === selected}
                scrollGesture={scrollGesture}
                tokens={tokens}
                onSelect={() => onSelect(option)}
              />
            ))}
          </ScrollView>
        </GestureDetector>
      </GestureHandlerRootView>
    </RadioGroup>
  )
}

interface TimeEntryProps {
  canClear: boolean
  clearLabel: string
  disabled: boolean
  error?: string
  focused: boolean
  hint?: string
  inputValue: string
  label: string
  onBlur: () => void
  onChange: (value: string) => void
  onClear?: () => void
  onFocus: () => void
  onOpenPicker: () => void
  onSubmit?: () => void
  placeholder?: string
  proposed?: { label: string }
  selectTimeLabel: string
  tokens: Tokens
  usesNumericKeyboard: boolean
}

function timeEntryBorderStyle(focused: boolean, error: string | undefined, proposed: boolean, tokens: Tokens) {
  if (focused) return { borderBottomColor: tokens.fg1 }
  if (error) return { borderBottomColor: tokens.statusBadText }
  return { borderBottomColor: proposed ? 'transparent' : tokens.hairlineStrong }
}

function TimeEntry({
  canClear,
  clearLabel,
  disabled,
  error,
  focused,
  hint,
  inputValue,
  label,
  onBlur,
  onChange,
  onClear,
  onFocus,
  onOpenPicker,
  onSubmit,
  placeholder,
  proposed,
  selectTimeLabel,
  tokens,
  usesNumericKeyboard,
}: Readonly<TimeEntryProps>) {
  const isProposed = Boolean(proposed)
  const plainOutline = focused || Boolean(error)
  return (
    <>
      <Text style={[styles.label, { color: tokens.fg3 }]}>{label}</Text>
      <Proposed keepMounted inset appearance={plainOutline ? 'plain' : undefined} proposed={isProposed} scope="field" label={proposed?.label ?? ''}>
        <View
          style={[
            styles.inputRow,
            timeEntryBorderStyle(focused, error, isProposed, tokens),
            disabled ? styles.disabled : null,
          ]}
        >
          <TypedTextInput
            proposed={isProposed}
            value={inputValue}
            onChangeText={onChange}
            editable={!disabled}
            keyboardType={usesNumericKeyboard ? 'number-pad' : 'default'}
            placeholder={placeholder}
            accessibilityLabel={label}
            accessibilityHint={error ?? hint}
            accessibilityState={{ disabled }}
            onFocus={onFocus}
            onBlur={onBlur}
            onSubmitEditing={onSubmit}
            placeholderTextColor={tokens.fg3}
            selectionColor={tokens.primaryText}
            cursorColor={tokens.primaryText}
            style={[styles.input, { color: tokens.fg1 }]}
          />
          <MotionPressable
            onPress={onOpenPicker}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${selectTimeLabel}`}
            accessibilityState={{ disabled }}
            focusInset
            style={({ pressed }) => [styles.icon, pressed ? { backgroundColor: tokens.bgHover } : null]}
          >
            <Clock3 size={20} color={tokens.fg3} strokeWidth={2} />
          </MotionPressable>
          {canClear ? (
            <MotionPressable
              onPress={onClear}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={clearLabel}
              focusInset
              style={({ pressed }) => [styles.icon, pressed ? { backgroundColor: tokens.bgHover } : null]}
            >
              <X size={20} color={tokens.fg3} strokeWidth={2} />
            </MotionPressable>
          ) : null}
        </View>
      </Proposed>
      {error || hint ? (
        <Text
          accessibilityRole={error ? 'alert' : undefined}
          style={[styles.caption, { color: error ? tokens.statusBadText : tokens.fg3 }]}
        >
          {error ?? hint}
        </Text>
      ) : null}
    </>
  )
}

export function TimeField({
  label,
  proposed,
  value,
  onChange,
  onClear,
  onTyping,
  commitTypedClearOnBlur = false,
  commitOnBlur = false,
  placeholder,
  accessibilityLabel,
  hourCycle,
  hint,
  disabled = false,
  error,
  containerStyle,
}: Readonly<MobileTimeFieldProps>) {
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const sheetTokens = useSheetTokens()
  const { profile } = useProfile()
  const resolvedProfileHourCycle = resolveHourCycle(profile?.uses24HourClock, i18n.language)
  const resolvedHourCycle = hourCycle ?? resolvedProfileHourCycle
  const resolvedLabel = label ?? accessibilityLabel ?? placeholder ?? t('common.selectTime')
  const presentedValue = presentTimeFieldValue(value, resolvedHourCycle)
  const [focused, setFocused] = useState(false)
  const [inputDraft, setInputDraft] = useState<{ text: string; hourCycle: 'h23' | 'h12' } | null>(null)
  const previousHourCycle = useRef(resolvedHourCycle)
  const pendingCommit = useRef(false)
  if (inputDraft && inputDraft.hourCycle !== resolvedHourCycle) {
    const reconciledDraft = reconcileTimeFieldInput(inputDraft.text, inputDraft.hourCycle, resolvedHourCycle)
    setInputDraft({ text: reconciledDraft.draft, hourCycle: resolvedHourCycle })
  }
  const inputValue = inputDraft?.text ?? presentedValue

  useEffect(() => {
    if (previousHourCycle.current === resolvedHourCycle) return
    previousHourCycle.current = resolvedHourCycle
    const parsed = parseTypedTimeFieldValue(inputValue, resolvedHourCycle)
    if (!disabled && !commitOnBlur && parsed && parsed !== value) onChange(parsed)
  }, [resolvedHourCycle, inputValue, value, onChange, disabled, commitOnBlur])
  const [open, setOpen] = useState(false)
  const [pickerDraft, setPickerDraft] = useState({ hour24: 9, minute: 0 })
  const { sheetRef, closeSheet } = useSheetHost()

  const canClear = !disabled && value.length > 0 && onClear != null
  const { hour12, period } = to12Hour(pickerDraft.hour24)

  function handleChange(displayValue: string) {
    const change = changeTimeFieldInput(displayValue, inputValue, resolvedHourCycle)
    setInputDraft({ text: change.draft, hourCycle: resolvedHourCycle })
    pendingCommit.current = true
    onTyping?.()
    if (change.clear) {
      if (!commitTypedClearOnBlur) onClear?.()
      return
    }
    if (!commitOnBlur && change.parsed) onChange(change.parsed)
  }

  function finishTyping() {
    const parsed = parseTypedTimeFieldValue(inputValue, resolvedHourCycle)
    if (!disabled && commitOnBlur && pendingCommit.current && parsed) onChange(parsed)
    pendingCommit.current = false
    if (!disabled && commitTypedClearOnBlur && inputDraft?.text === '') onClear?.()
    setInputDraft(null)
  }

  function clearField() {
    pendingCommit.current = false
    if (inputDraft) setInputDraft({ text: '', hourCycle: resolvedHourCycle })
    onClear?.()
  }

  function openPicker() {
    const now = new Date()
    setPickerDraft(initialTimeFieldPickerDraft(value, now))
    setOpen(true)
  }

  function applyDraft() {
    closeSheet(() => {
      setOpen(false)
      pendingCommit.current = false
      setInputDraft(null)
      onChange(commitTimeFieldPickerDraft(pickerDraft))
    })
  }

  return (
    <View style={[styles.root, containerStyle]} data-error={error ? '' : undefined}>
      <TimeEntry
        canClear={canClear}
        clearLabel={t('common.clear')}
        disabled={disabled}
        error={error}
        focused={focused}
        hint={hint}
        inputValue={inputValue}
        label={resolvedLabel}
        onBlur={() => {
          setFocused(false)
          finishTyping()
        }}
        onSubmit={commitOnBlur ? finishTyping : undefined}
        onChange={handleChange}
        onClear={clearField}
        onFocus={() => {
            setFocused(true)
            setInputDraft({ text: presentedValue, hourCycle: resolvedHourCycle })
        }}
        onOpenPicker={openPicker}
        placeholder={placeholder}
        proposed={proposed}
        selectTimeLabel={t('common.selectTime')}
        tokens={tokens}
        usesNumericKeyboard={resolvedHourCycle === 'h23'}
      />
      {open ? (
        <Sheet
          ref={sheetRef}
          boundedBody
          open
          title={t('common.selectTime')}
          onClose={() => setOpen(false)}
          actions={<PillButton size="sm" onClick={applyDraft}>{t('common.done')}</PillButton>}
        >
          <View style={styles.columns}>
            <TimeColumn
              values={resolvedHourCycle === 'h23' ? HOURS_24 : HOURS_12}
              selected={resolvedHourCycle === 'h23' ? pickerDraft.hour24 : hour12}
              formatValue={(option) => padTimePart(Number(option))}
              label={t('common.hours')}
              tokens={sheetTokens}
              onSelect={(option) =>
                setPickerDraft((current) => selectTimeFieldHour(current, Number(option), resolvedHourCycle))
              }
            />
            <TimeColumn
              values={MINUTES}
              selected={pickerDraft.minute}
              formatValue={(option) => padTimePart(Number(option))}
              label={t('common.minutes')}
              tokens={sheetTokens}
              onSelect={(option) => setPickerDraft((current) => selectTimeFieldMinute(current, Number(option)))}
            />
            {resolvedHourCycle === 'h23' ? null : (
              <TimeColumn
                values={DAY_PERIODS}
                selected={period}
                formatValue={String}
                label={t('common.amPm')}
                tokens={sheetTokens}
                onSelect={(option) =>
                  setPickerDraft((current) => selectTimeFieldPeriod(current, option as DayPeriod))
                }
              />
            )}
          </View>
        </Sheet>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { width: '100%', gap: 8 },
  label: { fontFamily: 'Geist_400Regular', fontSize: 13 },
  inputRow: {
    alignItems: 'center',
    borderBottomWidth: 1.5,
    flexDirection: 'row',
    minHeight: 54,
    paddingRight: SPACING.s4,
    width: '100%',
  },
  input: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: 0,
    fontFamily: 'Geist_400Regular',
    fontSize: 17,
    fontVariant: ['tabular-nums'],
  },
  icon: { alignItems: 'center', justifyContent: 'center', height: TOUCH_TARGET_MIN, width: TOUCH_TARGET_MIN, borderRadius: TOUCH_TARGET_MIN / 2, overflow: 'hidden' },
  caption: { fontFamily: 'Geist_400Regular', fontSize: 12 },
  disabled: { opacity: 0.6 },
  columns: { flexDirection: 'row', gap: 8, height: COLUMN_HEIGHT, flexShrink: 1, minHeight: ROW_HEIGHT },
  column: { flex: 1 },
  columnScroll: { flex: 1 },
  columnContent: { paddingVertical: SPACING.s4, gap: INTERACTION_FILL_CLEARANCE },
  option: {
    alignItems: 'center',
    borderRadius: 12,
    overflow: 'hidden',
    height: ROW_HEIGHT,
    justifyContent: 'center',
  },
  optionLabel: { fontFamily: 'Geist_400Regular', fontSize: 16 },
})
