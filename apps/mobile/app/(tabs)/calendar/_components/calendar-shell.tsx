import { SPACING } from '@orbit/shared/theme'
import type { CalendarHeaderNavigationProps } from '@orbit/shared/utils/calendar-navigation'
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { InsetFocusPressable as Pressable } from '@/components/ui/inset-focus-pressable'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { createTokensV2, titleStyle } from '@/lib/theme'
import { TopTool } from '@/components/kit/top-bar'
import { formatCalendarMonthHeading } from '@orbit/shared/utils'

type Tokens = ReturnType<typeof createTokensV2>

interface CalendarHeaderProps extends Omit<CalendarHeaderNavigationProps, 'onSelectMonth'> {
  orbitLine?: ReactNode
  tokens: Tokens
}

/** The name of the shown period, with the way back and the way on. The name is also the way back to today. */
export function CalendarHeader({ currentMonth, todayKey, isTodaySelected = false, previousMonthLabel, nextMonthLabel, onPreviousMonth, onNextMonth, onCurrentMonth, period, orbitLine, tokens }: Readonly<CalendarHeaderProps>) {
  const { t, i18n } = useTranslation()
  const heading = formatCalendarMonthHeading(currentMonth, todayKey, i18n.language)
  const longMonth = new Intl.DateTimeFormat(i18n.language, { month: 'long' }).format(currentMonth)
  const monthTitle = longMonth.charAt(0).toUpperCase() + longMonth.slice(1)
  const returnToToday = () => { if (!isTodaySelected) (period?.onCurrent ?? onCurrentMonth)() }
  const styles = createStyles(tokens)
  const name = `${monthTitle}${heading.year ? ` ${heading.year}` : ''}`
  return <View testID="calendar-header-group">
    <View testID={period ? `calendar-${period.view === 'agenda' ? 'week' : period.view}-navigation` : 'calendar-month-navigation'} style={styles.navigation}>
      <Pressable accessibilityRole="button" accessibilityLabel={period ? t('calendar.period.goToCurrent', { period: period.label }) : `${name}, ${t('dates.goToToday')}`} accessibilityState={{ disabled: isTodaySelected }} onPress={returnToToday} style={styles.titleButton}>
        <Text numberOfLines={1} style={[titleStyle(30), { color: tokens.fg1 }]}>{period ? period.label : monthTitle}{!period && heading.year ? <Text style={{ color: tokens.fg3 }}> {heading.year}</Text> : null}</Text>
      </Pressable>
      <View style={styles.gap} />
      <TopTool label={period?.previousLabel ?? previousMonthLabel} onPress={period?.onPrevious ?? onPreviousMonth}><ChevronLeft size={20} color={tokens.fg2} strokeWidth={2} /></TopTool>
      <TopTool label={period?.nextLabel ?? nextMonthLabel} onPress={period?.onNext ?? onNextMonth}><ChevronRight size={20} color={period?.nextDisabled ? tokens.fg4 : tokens.fg2} strokeWidth={2} /></TopTool>
    </View>
    {orbitLine}
  </View>
}

interface CalendarLegendProps {
  loggableLabel: string
  fullLabel: string
  partialLabel: string
  noneLabel: string
  tokens: Tokens
}

export function CalendarLegend({ loggableLabel, fullLabel, partialLabel, noneLabel, tokens }: Readonly<CalendarLegendProps>) {
  const styles = createStyles(tokens)
  const items = [
    ['full', fullLabel, { width: 22, height: 22, borderRadius: 11, backgroundColor: tokens.fg1 }],
    ['partial', partialLabel, { width: 14, height: 14, borderRadius: 7, backgroundColor: tokens.fg1 }],
    ['none', noneLabel, { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: tokens.statusEmpty }],
    ['loggable', loggableLabel, { width: 22, height: 22, borderRadius: 11, backgroundColor: tokens.primary }],
  ] as const
  return <View style={styles.legend}>
    {items.map(([outcome, text, mark]) => <View key={outcome} style={styles.legendItem}><View style={styles.legendMark}><View testID={`calendar-legend-${outcome}`} style={mark} /></View><Text style={styles.legendLabel}>{text}</Text></View>)}
  </View>
}

function createStyles(tokens: Tokens) {
  return StyleSheet.create({
    gap: { flex: 1 },
    navigation: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
    titleButton: { maxWidth: '100%', minWidth: 48, minHeight: 48, paddingRight: SPACING.s16, paddingVertical: SPACING.s8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 12, overflow: 'hidden', backgroundColor: 'transparent' },
    legend: { gap: 16 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    legendLabel: { flex: 1, fontFamily: 'Geist_400Regular', fontSize: 16, color: tokens.fg2 },
    legendMark: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  })
}
