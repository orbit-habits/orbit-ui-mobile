"use client"

import type { CalendarHeaderNavigationProps } from '@orbit/shared/utils/calendar-navigation'

import { useId, useRef, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { subMonths } from 'date-fns'
import { ChevronDown } from '@/components/ui/icons'
import { YearPicker } from '@/components/ui/year-picker'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { Input } from '@/components/ui/input'
import { OptionCard } from '@/components/ui/option-card'
import { PillButton } from '@/components/ui/pill-button'
import { formatAPIDate, formatLocaleDate, parseAPIDate, resolveCalendarJumpPhrase } from '@orbit/shared/utils'
import { CalendarMonthTitleRow, controlButton, titleButton } from './calendar-month-title-row'
import { CalendarHeaderGroup, CalendarViewRow } from './calendar-header-frame'

interface CalendarHeaderProps extends CalendarHeaderNavigationProps {
  viewSelector?: ReactNode
  orbitLine?: ReactNode
  guided?: boolean
  onSelectDate?: (date: string) => void
}

const pickerButton = `${controlButton} rounded-[12px] bg-[var(--bg-field)]`

function CalendarMonthPicker({ currentMonth, onSelectMonth, choosingYear, year, onSelectYear }: Readonly<Pick<CalendarHeaderProps, 'currentMonth' | 'onSelectMonth'> & { choosingYear: boolean; year: number; onSelectYear: (year: number) => void }>) {
  const locale = useLocale()
  return <div className="flex min-h-0 flex-col gap-4">
    {choosingYear ? <div className="flex min-h-0 flex-col"><YearPicker selectedYear={year} onSelectYear={onSelectYear} /></div> :
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 6em), 1fr))' }}>
        {Array.from({ length: 12 }, (_, month) => <button key={month} type="button"
          className={`${pickerButton} px-2`} aria-pressed={month === currentMonth.getMonth() && year === currentMonth.getFullYear()}
          style={{ boxShadow: month === currentMonth.getMonth() && year === currentMonth.getFullYear() ? 'inset 0 0 0 2px var(--fg-1)' : undefined }}
          onClick={() => onSelectMonth(month, year)}>{formatLocaleDate(new Date(year, month, 1), locale, { month: 'short' })}</button>)}
      </div>}
  </div>
}

interface CalendarJumpQuestionProps {
  currentMonth: Date
  todayKey: string
  onToday: () => void
  onMonth: (month: number, year: number) => void
  onDate: (date: string) => void
}

function CalendarJumpQuestion({ currentMonth, todayKey, onToday, onMonth, onDate }: Readonly<CalendarJumpQuestionProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const [phrase, setPhrase] = useState('')
  const [unresolved, setUnresolved] = useState(false)
  const lastMonth = subMonths(parseAPIDate(todayKey), 1)
  const submit = () => {
    const date = resolveCalendarJumpPhrase(phrase, { monthStart: formatAPIDate(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1)), todayKey, locale, timeZone: null })
    if (date) onDate(date)
    else setUnresolved(true)
  }
  return <div data-testid="calendar-jump-question" className="flex flex-col gap-6">
    <div data-option-group="" className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      <OptionCard label={t('dates.today')} onSelect={onToday} />
      <OptionCard label={t('calendar.monthPickerLastMonth')} onSelect={() => onMonth(lastMonth.getMonth(), lastMonth.getFullYear())} />
    </div>
    <div className="flex flex-col gap-3">
      <Input label={t('calendar.monthPickerTyped')} value={phrase} placeholder={t('calendar.monthPickerTypedPlaceholder')} autoComplete="off"
        onChange={(value) => { setPhrase(value); setUnresolved(false) }} onSubmit={submit}
        error={unresolved ? t('calendar.monthPickerTypedUnresolved') : undefined} />
      <div className="flex"><PillButton size="sm" variant="secondary" onClick={submit}>{t('calendar.monthPickerTypedSubmit')}</PillButton></div>
    </div>
  </div>
}

export function CalendarHeader({ currentMonth, todayKey, isTodaySelected = false, previousMonthLabel, nextMonthLabel, onPreviousMonth, onNextMonth, onCurrentMonth, onSelectMonth, period, viewSelector, orbitLine, guided = false, onSelectDate }: Readonly<CalendarHeaderProps>) {
  const pickerId = useId()
  const yearButtonRef = useRef<HTMLButtonElement>(null)
  const t = useTranslations()
  const [year, setYear] = useState(currentMonth.getFullYear())
  const [pickerOpen, setPickerOpen] = useState(false)
  const [choosingYear, setChoosingYear] = useState(false)
  const { sheetRef, closeSheet } = useSheetHost()
  const returnToToday = () => { if (!isTodaySelected) (period?.onCurrent ?? onCurrentMonth)() }
  const closePicker = (choose: () => void) => closeSheet(() => { setPickerOpen(false); choose() })
  const chooseMonth = (month: number, year: number) => closePicker(() => onSelectMonth(month, year))
  return <CalendarHeaderGroup>
    <CalendarMonthTitleRow currentMonth={currentMonth} todayKey={todayKey} isTodaySelected={isTodaySelected} period={period}
      previousMonthLabel={previousMonthLabel} nextMonthLabel={nextMonthLabel} onPreviousMonth={onPreviousMonth} onNextMonth={onNextMonth}
      pickerId={pickerId} pickerOpen={pickerOpen} onReturn={returnToToday}
      onOpenPicker={() => { setYear(currentMonth.getFullYear()); setChoosingYear(false); setPickerOpen(true) }} />
    {orbitLine}
    {viewSelector ? <CalendarViewRow>{viewSelector}</CalendarViewRow> : null}
    {pickerOpen ? <Sheet ref={sheetRef} open title={guided ? t('calendar.monthPickerQuestion') : undefined} accessibleTitle={guided ? undefined : t('calendar.monthPicker')} onClose={() => setPickerOpen(false)} virtualizedBody={choosingYear}
      headerAccessory={<button ref={yearButtonRef} type="button" className={`${titleButton} px-3`} aria-label={`${year}, ${t('common.selectYear')}`} aria-expanded={choosingYear} aria-controls={pickerId} onClick={() => setChoosingYear(!choosingYear)}>{year}<ChevronDown size={16} strokeWidth={2} aria-hidden="true" /></button>}>
      <div id={pickerId} className="flex min-h-0 flex-col gap-6">{guided && !choosingYear ? <CalendarJumpQuestion currentMonth={currentMonth} todayKey={todayKey}
        onToday={() => closePicker(onCurrentMonth)} onMonth={chooseMonth} onDate={(date) => closePicker(() => onSelectDate?.(date))} /> : null}<CalendarMonthPicker currentMonth={currentMonth} onSelectMonth={chooseMonth} choosingYear={choosingYear} year={year} onSelectYear={(nextYear) => { setYear(nextYear); setChoosingYear(false); yearButtonRef.current?.focus() }} /></div>
    </Sheet> : null}
  </CalendarHeaderGroup>
}

interface CalendarLegendProps {
  loggableLabel: string
  fullLabel: string
  partialLabel: string
  noneLabel: string
}

export function CalendarLegend({
  loggableLabel,
  fullLabel,
  partialLabel,
  noneLabel,
}: Readonly<CalendarLegendProps>) {
  return (
    <div
      className="flex flex-col"
      style={{ gap: 16 }}
    >
      <LegendItem outcome="full" label={fullLabel} />
      <LegendItem outcome="partial" label={partialLabel} />
      <LegendItem outcome="none" label={noneLabel} />
      <LegendItem outcome="loggable" label={loggableLabel} />
    </div>
  )
}

interface LegendItemProps {
  outcome: 'full' | 'partial' | 'none' | 'loggable'
  label: string
}

function LegendSwatch({ outcome }: Readonly<Pick<LegendItemProps, 'outcome'>>) {
  if (outcome === 'partial') {
    return <span aria-hidden="true" data-legend-outcome="partial" className="shrink-0 rounded-full" style={{ width: 14, height: 14, borderWidth: 1.5, borderStyle: 'solid', borderTopColor: 'var(--primary)', borderRightColor: 'var(--primary)', borderBottomColor: 'var(--status-empty)', borderLeftColor: 'var(--status-empty)' }} />
  }

  const style = outcome === 'full'
    ? { background: 'var(--fg-1)' }
    : outcome === 'loggable'
      ? { background: 'var(--bg-well)', boxShadow: 'inset 0 0 0 1px var(--hairline)' }
      : { boxShadow: 'inset 0 0 0 1.5px var(--status-empty)' }
  return <span aria-hidden="true" data-legend-outcome={outcome} className="rounded-full shrink-0" style={{ width: 14, height: 14, ...style }} />
}

function LegendItem({ outcome, label }: Readonly<LegendItemProps>) {
  return (
    <span className="inline-flex items-center" style={{ gap: 8 }}>
      <LegendSwatch outcome={outcome} />
      <span
        style={{
          fontFamily: 'var(--font-sans)',
          fontSize: '1rem',
          color: 'var(--fg-3)',
        }}
      >
        {label}
      </span>
    </span>
  )
}
