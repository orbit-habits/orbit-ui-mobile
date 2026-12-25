"use client"

import type { CalendarHeaderNavigationProps } from '@orbit/shared/utils/calendar-navigation'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { addDays } from 'date-fns'
import { ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { SentenceScreen } from '@/components/kit/screens'
import { FlowScreen } from '@/components/ui/flow-screen'
import { TopBar } from '@/components/kit/top-bar'
import { Desk } from '@/components/kit/desk'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { DayMark } from '@/components/calendar/day-mark'
import { getDateTimeFormat, formatAPIDate, formatCalendarMonthHeading, formatLocaleDate, parseAPIDate, resolveCalendarJumpPhrase, type CalendarDayMark } from '@orbit/shared/utils'

interface CalendarTurnProps extends CalendarHeaderNavigationProps {
  onSelectDate?: (date: string) => void
}

/** The name of the shown period, with the way back and the way on. The name is also the way back to today. */
export function CalendarTurn({ currentMonth, todayKey, isTodaySelected = false, previousMonthLabel, nextMonthLabel, onPreviousMonth, onNextMonth, onCurrentMonth, period }: Readonly<CalendarTurnProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const heading = formatCalendarMonthHeading(currentMonth, todayKey, locale)
  const longMonth = getDateTimeFormat(locale, { month: 'long' }).format(currentMonth)
  const monthTitle = longMonth.charAt(0).toUpperCase() + longMonth.slice(1)
  const monthName = [monthTitle, heading.year].filter(Boolean).join(' ')
  const returnToToday = () => { if (!isTodaySelected) (period?.onCurrent ?? onCurrentMonth)() }
  const label = period ? t('calendar.period.goToCurrent', { period: period.label }) : `${monthName}, ${t('dates.goToToday')}`
  return (
    <div data-testid={period ? `calendar-${period.view === 'agenda' ? 'week' : period.view}-navigation` : 'calendar-month-navigation'} className="k-turn">
      <button type="button" className="k-big whitespace-nowrap" aria-label={label} aria-disabled={isTodaySelected} onClick={returnToToday} data-calendar-month-title={period ? undefined : ''} data-calendar-period-title={period ? '' : undefined}>
        {period ? period.label : <>{monthTitle}{heading.year ? <span style={{ display: 'inline', color: 'var(--fg-3)' }}> {heading.year}</span> : null}</>}
      </button>
      <span className="k-gap" />
      <button type="button" className="k-ib" aria-label={period?.previousLabel ?? previousMonthLabel} onClick={period?.onPrevious ?? onPreviousMonth}><ChevronLeft size={20} strokeWidth={2} aria-hidden="true" /></button>
      <button type="button" className="k-ib" aria-label={period?.nextLabel ?? nextMonthLabel} disabled={period?.nextDisabled} onClick={period?.onNext ?? onNextMonth}><ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></button>
    </div>
  )
}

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
  const t = useTranslations()
  const locale = useLocale()
  const [year, setYear] = useState(currentMonth.getFullYear())
  const [phrase, setPhrase] = useState('')
  const [unresolved, setUnresolved] = useState(false)
  const today = parseAPIDate(todayKey)
  const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1)
  const go = (choose: () => void) => { onClose(); choose() }
  const submit = () => {
    const date = resolveCalendarJumpPhrase(phrase, { monthStart: formatAPIDate(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1)), todayKey, locale, timeZone: null })
    if (date) go(() => onSelectDate?.(date))
    else setUnresolved(true)
  }
  const months = Array.from({ length: 12 }, (_, month) => ({ value: String(month), label: formatLocaleDate(new Date(year, month, 1), locale, { month: 'short' }) }))
  return (
    <FlowScreen label={t('calendar.monthPicker')} onDismiss={onClose}>
    <SentenceScreen
      top={<TopBar onBack={onClose} backLabel={t('common.goBack')} />}
      title={t('calendar.monthPickerQuestion')}
      scene={{ act: 'guide', options: { target: 'sky', size: 1.25, looks: [['answer', 0.4, 0.5, 1], [0, 0.05]] } }}
      desk={
        <Desk ways={<PillButton onClick={submit}>{t('calendar.monthPickerTypedSubmit')}</PillButton>}>
          <div data-testid="calendar-jump-question" className="flex flex-col gap-4">
            <Answers
              label={t('calendar.monthPickerQuestion')}
              options={[{ value: 'today', label: t('dates.today') }, { value: 'tomorrow', label: t('dates.tomorrow') }, { value: 'last', label: t('calendar.monthPickerLastMonth') }]}
              value={null}
              onChange={(value, via) => { if (via !== 'arrow') go(() => (value === 'today' ? onCurrentMonth() : value === 'tomorrow' ? onSelectDate?.(formatAPIDate(addDays(today, 1))) : onSelectMonth(lastMonth.getMonth(), lastMonth.getFullYear()))) }}
            />
            <div className="flex items-center gap-1">
              <button type="button" className="k-ib" aria-label={t('common.previous')} onClick={() => setYear(year - 1)}><ChevronLeft size={20} strokeWidth={2} aria-hidden="true" /></button>
              <span aria-live="polite" style={{ minWidth: '3.5em', textAlign: 'center' }}>{year}</span>
              <button type="button" className="k-ib" aria-label={t('common.next')} onClick={() => setYear(year + 1)}><ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></button>
            </div>
            <Answers label={t('calendar.monthPicker')} options={months} value={year === currentMonth.getFullYear() ? String(currentMonth.getMonth()) : null} onChange={(value, via) => { if (via !== 'arrow') go(() => onSelectMonth(Number(value), year)) }} />
            <Input label={t('calendar.monthPickerTyped')} value={phrase} placeholder={t('calendar.monthPickerTypedPlaceholder')} autoComplete="off"
              onChange={(value) => { setPhrase(value); setUnresolved(false) }} onSubmit={submit}
              error={unresolved ? t('calendar.monthPickerTypedUnresolved') : undefined} />
          </div>
        </Desk>
      }
    />
    </FlowScreen>
  )
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** What each circle of the month means. */
export function CalendarLegend({ loggableLabel, fullLabel, partialLabel, noneLabel }: Readonly<{ loggableLabel: string; fullLabel: string; partialLabel: string; noneLabel: string }>) {
  const items: ReadonlyArray<readonly [CalendarDayMark, string, string]> = [
    [{ kind: 'full', share: 1 }, fullLabel, 'full'], [{ kind: 'part', share: 0.6 }, partialLabel, 'partial'],
    [{ kind: 'none', share: 0 }, noneLabel, 'none'], [{ kind: 'now', share: 0 }, loggableLabel, 'loggable'],
  ]
  return (
    <div className="k-group">
      {items.map(([mark, text, outcome]) => (
        <div key={outcome} className="k-cell">
          <span aria-hidden="true" data-legend-outcome={outcome} className="k-day k-key"><DayMark mark={mark} /></span>
          <span className="k-txt"><b>{capitalise(text)}</b></span>
        </div>
      ))}
    </div>
  )
}
