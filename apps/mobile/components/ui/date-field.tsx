import { useSheetTokens } from '@/components/kit/paper'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { PressFill } from '@/components/ui/press-fill'
import { PressSwap, PressTonedText } from '@/components/motion/press-toned'
import { SelectionRing } from '@/components/ui/inset-focus-pressable'
import { SPACING, TOUCH_TARGET_MIN, MONTH_GRID_TARGET_MIN } from '@orbit/shared/theme'
import { useState, useMemo, useCallback, useEffect, useRef } from 'react'
import {
  AccessibilityInfo,
  useWindowDimensions,
  View,
  Text,
  StyleSheet,
} from 'react-native'
import {
  addMonths,
  subMonths,
  setYear,
  addDays,
  startOfMonth,
  startOfWeek,
  format,
  isSameMonth,
  isSameDay,
  parseISO,
} from 'date-fns'
import { Calendar, ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { formatLocaleDate, getAccountDay, splitMonthYear } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { createTokensV2, radius } from '@/lib/theme'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useAppTheme } from '@/lib/use-app-theme'
import { YearPicker } from '@/components/ui/year-picker'
import { Sheet, useSheetHost } from '@/components/ui/sheet'

type AppTokens = ReturnType<typeof createTokensV2>

interface DateFieldProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label?: string
  focusRequest?: number
  appearance?: 'normal' | 'proposed'
  disabled?: boolean
  minDate?: string
}

interface DatePickerMonthNavProps {
  pickerMode: 'days' | 'years'
  monthLead: string
  yearLabel: string
  onPrevMonth: () => void
  onNextMonth: () => void
  onToggleMode: () => void
  tokens: AppTokens
  styles: ReturnType<typeof createStyles>
}

function DatePickerMonthNav({
  pickerMode,
  monthLead,
  yearLabel,
  onPrevMonth,
  onNextMonth,
  onToggleMode,
  tokens,
  styles,
}: Readonly<DatePickerMonthNavProps>) {
  const { t } = useTranslation()

  return (
    <View style={styles.monthNav}>
      <MotionPressable
        onPress={onPrevMonth}
        accessibilityRole="button"
        accessibilityLabel={t('common.previousMonth')}
        disabled={pickerMode === 'years'}
        style={({ pressed }) => [
          styles.monthNavButton,
          pickerMode === 'years' ? styles.navHidden : null,
          pressed && pickerMode !== 'years' ? { backgroundColor: tokens.bgHover } : null,
        ]}
      >
        <ChevronLeft size={20} strokeWidth={2} color={tokens.fg3} />
      </MotionPressable>

      <View style={styles.monthLabelGroup}>
        {monthLead ? (
          <Text style={styles.monthLabel}>{monthLead}</Text>
        ) : null}
        <MotionPressable
          onPress={onToggleMode}
          accessibilityRole="button"
          accessibilityLabel={t('common.selectYear')}
          accessibilityState={{ expanded: pickerMode === 'years' }}
          style={({ pressed }) => [styles.yearButton, pressed ? { backgroundColor: tokens.bgHover } : null]}
        >
          <Text
            style={[
              styles.yearLabel,
              pickerMode === 'years' && { color: tokens.fg1 },
            ]}
          >
            {yearLabel}
          </Text>
        </MotionPressable>
      </View>

      <MotionPressable
        onPress={onNextMonth}
        accessibilityRole="button"
        accessibilityLabel={t('common.nextMonth')}
        disabled={pickerMode === 'years'}
        style={({ pressed }) => [
          styles.monthNavButton,
          pickerMode === 'years' ? styles.navHidden : null,
          pressed && pickerMode !== 'years' ? { backgroundColor: tokens.bgHover } : null,
        ]}
      >
        <ChevronRight size={20} strokeWidth={2} color={tokens.fg3} />
      </MotionPressable>
    </View>
  )
}

interface DatePickerDayProps {
  day: Date
  isSelected: boolean
  isToday: boolean
  isCurrentMonth: boolean
  locale: string
  disabled: boolean
  onSelectDay: (day: Date) => void
  tokens: AppTokens
  styles: ReturnType<typeof createStyles>
}

function DatePickerDay({ day, isSelected, isToday, isCurrentMonth, locale, disabled, onSelectDay, tokens, styles }: Readonly<DatePickerDayProps>) {
  const reducedMotion = usePrefersReducedMotion()
  return (
    <MotionPressable
      focusInset
      style={({ pressed }) => [
        styles.dayColumn,
        styles.dayTarget,
        disabled ? styles.dayDisabled : null,
        pressed ? { backgroundColor: tokens.bgHover } : null,
      ]}
      onPress={() => onSelectDay(day)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: isSelected, disabled }}
      accessibilityLabel={formatLocaleDate(day, locale, {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })}
    >{({ press, focused }) =>
      <View style={[styles.dayCell, isSelected && styles.dayCellSelected]}>
        {isToday && !isSelected ? <SelectionRing shape={styles.dayCell} width={1} color={tokens.primary} shown={!focused} reducedMotion={reducedMotion} /> : null}
        <PressTonedText
          press={press}
          downColor={!isCurrentMonth && !isSelected ? tokens.fg2 : undefined}
          style={[
            styles.dayText,
            !isCurrentMonth && { color: tokens.fg3 },
            isSelected && styles.dayTextSelected,
          ]}
        >
          {format(day, 'd')}
        </PressTonedText>
      </View>
    }</MotionPressable>
  )
}

interface DatePickerBodyProps {
  pickerMode: 'days' | 'years'
  viewDate: Date
  weekDays: { key: string; label: string }[]
  calendarWeeks: Date[][]
  selectedDate: Date | null
  locale: string
  onSelectYear: (year: number) => void
  onSelectDay: (day: Date) => void
  today: Date
  minDate?: string
  tokens: AppTokens
  styles: ReturnType<typeof createStyles>
}

function DatePickerBody({
  pickerMode,
  viewDate,
  weekDays,
  calendarWeeks,
  selectedDate,
  locale,
  onSelectYear,
  onSelectDay,
  today,
  minDate,
  tokens,
  styles,
}: Readonly<DatePickerBodyProps>) {
  if (pickerMode === 'years') {
    return (
      <YearPicker
        selectedYear={viewDate.getFullYear()}
        onSelectYear={onSelectYear}
        tokens={tokens}
      />
    )
  }

  return (
    <>
      <View style={styles.weekRow}>
        {weekDays.map((day) => (
          <View key={day.key} style={[styles.dayColumn, styles.dayTarget]}>
            <Text style={styles.weekDayText}>{day.label}</Text>
          </View>
        ))}
      </View>

      {calendarWeeks.map((week) => (
        <View key={week[0]?.toISOString()} style={styles.weekRow}>
          {week.map((day) => {
            const isSelected =
              selectedDate != null && isSameDay(day, selectedDate)
            const isToday = isSameDay(day, today)
            const isCurrentMonth = isSameMonth(day, viewDate)

            return (
              <DatePickerDay
                key={day.toISOString()}
                day={day}
                isSelected={isSelected}
                isToday={isToday}
                isCurrentMonth={isCurrentMonth}
                locale={locale}
                disabled={minDate !== undefined && format(day, 'yyyy-MM-dd') < minDate}
                onSelectDay={onSelectDay}
                tokens={tokens}
                styles={styles}
              />
            )
          })}
        </View>
      ))}
    </>
  )
}

export function DateField({
  value,
  onChange,
  placeholder,
  label,
  focusRequest,
  appearance = 'normal',
  disabled = false,
  minDate,
}: Readonly<DateFieldProps>) {
  const { fontScale } = useWindowDimensions()
  const triggerRef = useRef<View>(null)
  useEffect(() => {
    if (!focusRequest || !triggerRef.current) return
    triggerRef.current.setNativeProps({ hasTVPreferredFocus: true })
    AccessibilityInfo.sendAccessibilityEvent(triggerRef.current, 'focus')
  }, [focusRequest])
  const { t, i18n } = useTranslation()
  const { profile } = useProfile()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const sheetTokens = useSheetTokens()
  const weekStartsOn = profile?.weekStartDay ?? 0
  const locale = i18n.language
  const [isOpen, setIsOpen] = useState(false)
  const [pickerMode, setPickerMode] = useState<'days' | 'years'>('days')
  const [today, setToday] = useState(() => new Date())
  const [viewDate, setViewDate] = useState(() => (value ? parseISO(value) : today))

  const selectedDate = value ? parseISO(value) : null

  const { lead: monthLead, year: yearLabel } = splitMonthYear(viewDate, locale)
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const sheetStyles = useMemo(() => createStyles(sheetTokens), [sheetTokens])

  const weekDays = useMemo(() => {
    const sundayFirst = [
      'sunday',
      'monday',
      'tuesday',
      'wednesday',
      'thursday',
      'friday',
      'saturday',
    ]
    const keys =
      weekStartsOn === 1
        ? [...sundayFirst.slice(1), ...sundayFirst.slice(0, 1)]
        : sundayFirst
    return keys.map((key) => ({
      key,
      label: t(`dates.daysShort.${key}`).charAt(0),
    }))
    // react-doctor-disable-next-line exhaustive-deps -- weekStartsOn is the extracted profile.weekStartDay and already listed; the analyzer wants the qualified member path but the alias tracks it https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  }, [weekStartsOn, t])

  const calendarDays = useMemo(() => {
    const calStart = startOfWeek(startOfMonth(viewDate), { weekStartsOn })
    return Array.from({ length: 42 }, (_, index) => addDays(calStart, index))
    // react-doctor-disable-next-line exhaustive-deps -- weekStartsOn is the extracted profile.weekStartDay and already listed; the analyzer wants the qualified member path but the alias tracks it https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  }, [viewDate, weekStartsOn])

  const calendarWeeks = useMemo(() => {
    const weeks: Date[][] = []
    for (let index = 0; index < calendarDays.length; index += 7) {
      weeks.push(calendarDays.slice(index, index + 7))
    }
    return weeks
  }, [calendarDays])

  const prevMonth = useCallback(() => {
    setViewDate((d) => subMonths(d, 1))
  }, [])

  const nextMonth = useCallback(() => {
    setViewDate((d) => addMonths(d, 1))
  }, [])

  const selectYear = useCallback((year: number) => {
    setViewDate((d) => setYear(d, year))
    setPickerMode('days')
  }, [])

  const { sheetRef, closeSheet } = useSheetHost()

  const hidePicker = useCallback(() => {
    setIsOpen(false)
  }, [])

  const openPicker = () => {
    const accountTodayStr = getAccountDay(new Date(), profile?.timeZone ?? undefined)
    const accountToday = parseISO(accountTodayStr)
    const firstOpen = minDate && minDate > accountTodayStr ? parseISO(minDate) : accountToday
    setToday(accountToday)
    setViewDate(value ? parseISO(value) : firstOpen)
    setPickerMode('days')
    setIsOpen(true)
  }

  function selectDay(day: Date) {
    closeSheet(() => {
      hidePicker()
      onChange(format(day, 'yyyy-MM-dd'))
    })
  }

  const displayValue = value ? formatLocaleDate(value, locale) : ''
  const emptyPrompt = !label && placeholder ? placeholder : t('common.selectDate')
  const selectionLabel = displayValue ? t('common.selectedDate', { date: displayValue }) : emptyPrompt
  const toned = !displayValue || appearance === 'proposed'

  return (
    <>
      <MotionPressable
        disabled={disabled}
        accessibilityState={{ disabled }}
        ref={triggerRef}
        style={styles.trigger}
        focusInset
        focusOffset={-2}
        focusColor={tokens.primary}
        onPress={openPicker}
        accessibilityLabel={label ? `${label}, ${selectionLabel}` : selectionLabel}
        accessibilityRole="button"
      >{({ press }) => <>
        <PressFill pressed={press} color={tokens.bgHoverOpaque} />
        <PressTonedText
          press={press}
          downColor={toned ? tokens.fg2 : undefined}
          style={[styles.triggerText, toned ? { color: tokens.fg3 } : null]}
          numberOfLines={fontScale > 1.3 ? undefined : 1}
        >
          {displayValue || placeholder || t('common.selectDate')}
        </PressTonedText>
        <PressSwap press={press} rest={<Calendar size={20} strokeWidth={2} color={tokens.fg3} />} down={<Calendar size={20} strokeWidth={2} color={tokens.fg2} />} />
      </>}</MotionPressable>

      {isOpen ? (
        <Sheet ref={sheetRef} open title={t('common.selectDate')} onClose={hidePicker} minimumBodyWidth={7 * DAY_TARGET_SIZE} virtualizedBody={pickerMode === 'years'}>
            <DatePickerMonthNav
              pickerMode={pickerMode}
              monthLead={monthLead}
              yearLabel={yearLabel}
              onPrevMonth={prevMonth}
              onNextMonth={nextMonth}
              onToggleMode={() =>
                setPickerMode((mode) => (mode === 'years' ? 'days' : 'years'))
              }
              tokens={sheetTokens}
              styles={sheetStyles}
            />

            <DatePickerBody
              pickerMode={pickerMode}
              viewDate={viewDate}
              weekDays={weekDays}
              calendarWeeks={calendarWeeks}
              selectedDate={selectedDate}
              locale={locale}
              onSelectYear={selectYear}
              onSelectDay={selectDay}
              today={today}
              minDate={minDate}
              tokens={sheetTokens}
              styles={sheetStyles}
            />
        </Sheet>
      ) : null}
    </>
  )
}

const DAY_SIZE = 36
const DAY_TARGET_SIZE = MONTH_GRID_TARGET_MIN

function createStyles(tokens: AppTokens) {
  return StyleSheet.create({
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 56,
      overflow: 'hidden',
      borderRadius: 0,
      borderBottomWidth: 1.5,
      borderBottomColor: tokens.hairlineStrong,
      paddingVertical: SPACING.s8,
    },
    triggerText: {
      flex: 1,
      color: tokens.fg1,
      fontFamily: 'Geist_400Regular',
      fontSize: 16,
      marginRight: SPACING.s8,
    },
    monthNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: SPACING.s8,
      paddingHorizontal: SPACING.s4,
    },
    monthNavButton: {
      overflow: 'hidden',
      width: TOUCH_TARGET_MIN,
      height: TOUCH_TARGET_MIN,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    yearButton: {
      overflow: 'hidden',
      minWidth: TOUCH_TARGET_MIN,
      minHeight: TOUCH_TARGET_MIN,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    monthLabelGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    monthLabel: {
      color: tokens.fg1,
      fontFamily: 'Geist_500Medium',
      fontSize: 12,
    },
    yearLabel: {
      color: tokens.fg1,
      fontFamily: 'Geist_500Medium',
      fontSize: 12,
      fontVariant: ['tabular-nums'],
      paddingHorizontal: SPACING.s4,
      paddingVertical: SPACING.s0,
    },
    navHidden: {
      opacity: 0,
    },
    weekRow: {
      flexDirection: 'row',
      justifyContent: 'space-around',
    },
    weekDayText: {
      color: tokens.fg3,
      fontFamily: 'Geist_400Regular',
      fontSize: 12,
      fontVariant: ['tabular-nums'],
      textAlign: 'center',
    },
    dayColumn: {
      width: `${100 / 7}%`,
    },
    dayTarget: {
      overflow: 'hidden',
      minHeight: DAY_TARGET_SIZE,
      borderRadius: radius.full,
      justifyContent: 'center',
      alignItems: 'center',
    },
    dayDisabled: {
      opacity: 0.4,
    },
    dayCell: {
      width: DAY_SIZE,
      height: DAY_SIZE,
      borderRadius: radius.full,
      justifyContent: 'center',
      alignItems: 'center',
    },
    dayCellSelected: {
      backgroundColor: tokens.primary,
    },
    dayText: {
      color: tokens.fg1,
      fontFamily: 'Geist_400Regular',
      fontSize: 12,
    },
    dayTextSelected: {
      color: tokens.fgOnPrimary,
      fontFamily: 'Geist_500Medium',
    },
  })
}
