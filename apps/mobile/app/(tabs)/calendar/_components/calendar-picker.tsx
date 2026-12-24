import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { addDays, subMonths } from 'date-fns'
import { formatAPIDate, formatLocaleDate, parseAPIDate, resolveCalendarJumpPhrase } from '@orbit/shared/utils'
import { SentenceScreen } from '@/components/kit/screens'
import { FlowScreen } from '@/components/ui/flow-screen'
import { TopBar, TopTool } from '@/components/kit/top-bar'
import { Desk } from '@/components/kit/desk'
import { Answers } from '@/components/kit/answers'
import { useSheetTokens } from '@/components/kit/paper'
import { ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { kitType } from '@/lib/theme'

interface CalendarPickerProps {
  currentMonth: Date
  todayKey: string
  onCurrentMonth: () => void
  onSelectMonth: (month: number, year: number) => void
  onSelectDate?: (date: string) => void
  onClose: () => void
}

/** Where to go: a day by name, a month of a year, or a day in the words of the person. It is a page of its own. */
export function CalendarPicker({ currentMonth, todayKey, onCurrentMonth, onSelectMonth, onSelectDate, onClose }: Readonly<CalendarPickerProps>) {
  const { t, i18n } = useTranslation()
  const desk = useSheetTokens()
  const [year, setYear] = useState(currentMonth.getFullYear())
  const [phrase, setPhrase] = useState('')
  const [unresolved, setUnresolved] = useState(false)
  const today = parseAPIDate(todayKey)
  const lastMonth = subMonths(today, 1)
  const go = (choose: () => void) => { onClose(); choose() }
  const submit = () => {
    const date = resolveCalendarJumpPhrase(phrase, { monthStart: formatAPIDate(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1)), todayKey, locale: i18n.language, timeZone: null })
    if (date) go(() => onSelectDate?.(date))
    else setUnresolved(true)
  }
  const months = Array.from({ length: 12 }, (_, month) => ({ value: String(month), label: formatLocaleDate(new Date(year, month, 1), i18n.language, { month: 'short' }) }))
  return (
    <FlowScreen label={t('calendar.monthPicker')} onDismiss={onClose}>
    <SentenceScreen
      top={<TopBar onBack={onClose} backLabel={t('common.goBack')} />}
      title={t('calendar.monthPickerQuestion')}
      scene={{ act: 'guide', options: { target: 'sky', size: 1.25, looks: [['answer', 0.4, 0.5, 1], [0, 0.05]] } }}
      desk={
        <Desk ways={<PillButton onClick={submit}>{t('calendar.monthPickerTypedSubmit')}</PillButton>}>
          <View testID="calendar-jump-question" style={styles.question}>
            <Answers
              label={t('calendar.monthPickerQuestion')}
              options={[{ value: 'today', label: t('dates.today') }, { value: 'tomorrow', label: t('dates.tomorrow') }, { value: 'last', label: t('calendar.monthPickerLastMonth') }]}
              value={null}
              onChange={(value) => go(() => (value === 'today' ? onCurrentMonth() : value === 'tomorrow' ? onSelectDate?.(formatAPIDate(addDays(today, 1))) : onSelectMonth(lastMonth.getMonth(), lastMonth.getFullYear())))}
            />
            <View style={styles.year}>
              <TopTool label={t('common.previous')} onPress={() => setYear(year - 1)}><ChevronLeft size={20} color={desk.fg2} strokeWidth={2} /></TopTool>
              <Text accessibilityLiveRegion="polite" style={[kitType.row, styles.yearName, { color: desk.fg1 }]}>{year}</Text>
              <TopTool label={t('common.next')} onPress={() => setYear(year + 1)}><ChevronRight size={20} color={desk.fg2} strokeWidth={2} /></TopTool>
            </View>
            <Answers label={t('calendar.monthPicker')} options={months} value={year === currentMonth.getFullYear() ? String(currentMonth.getMonth()) : null} onChange={(value) => go(() => onSelectMonth(Number(value), year))} />
            <Input label={t('calendar.monthPickerTyped')} value={phrase} placeholder={t('calendar.monthPickerTypedPlaceholder')} autoComplete="off"
              onChange={(value) => { setPhrase(value); setUnresolved(false) }} onSubmit={submit}
              error={unresolved ? t('calendar.monthPickerTypedUnresolved') : undefined} />
          </View>
        </Desk>
      }
    />
    </FlowScreen>
  )
}

const styles = StyleSheet.create({
  question: { gap: 16 },
  year: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  yearName: { minWidth: 56, textAlign: 'center' },
})
