'use client'

import { MONTH_GRID_TARGET_MIN } from '@orbit/shared/theme'

import { useState, useEffect, useId, useRef, useCallback, useMemo } from 'react'
import {
  addMonths,
  subMonths,
  setYear,
  startOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  format,
  isSameMonth,
  isSameDay,
  parseISO,
} from 'date-fns'
import { Calendar, ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { useTranslations, useLocale } from 'next-intl'
import { formatLocaleDate, getAccountDay, splitMonthYear } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { YearPicker } from '@/components/ui/year-picker'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'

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

function placeholderInk(displayValue: string): string | undefined {
  return displayValue ? undefined : 'text-[var(--fg-3)]'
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
  const t = useTranslations()
  const locale = useLocale()
  const { profile } = useProfile()
  const weekStartsOn: 0 | 1 = profile?.weekStartDay ?? 0
  const [isOpen, setIsOpen] = useState(false)
  const [pickerMode, setPickerMode] = useState<'days' | 'years'>('days')
  const [today, setToday] = useState(() => new Date())
  const [viewDate, setViewDate] = useState(() => (value ? parseISO(value) : today))
  const openPicker = () => {
    const accountTodayStr = getAccountDay(new Date(), profile?.timeZone ?? undefined)
    const accountToday = parseISO(accountTodayStr)
    const firstOpen = minDate && minDate > accountTodayStr ? parseISO(minDate) : accountToday
    setToday(accountToday)
    setViewDate(value ? parseISO(value) : firstOpen)
    setIsOpen(true)
  }
  const triggerRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (focusRequest) triggerRef.current?.focus() }, [focusRequest])
  const dialogLabelId = useId()
  const gridRef = useRef<HTMLTableElement>(null)
  const initialFocusRef = useRef<HTMLButtonElement>(null)
  const [focusedDate, setFocusedDate] = useState<Date | null>(null)

  const selectedDate = value ? parseISO(value) : null

  const { lead: monthLead, year: yearLabel } = splitMonthYear(viewDate, locale)

  const weekDays = useMemo(() => {
    const sundayFirst = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    const keys = weekStartsOn === 1
      ? [...sundayFirst.slice(1), sundayFirst[0]]
      : sundayFirst
    return keys.map((key) => ({
      key,
      label: t(`dates.daysShort.${key}`).charAt(0),
    }))
    // react-doctor-disable-next-line exhaustive-deps -- weekStartsOn is derived from profile.weekStartDay every render and already listed; no staleness possible https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  }, [weekStartsOn, t])

  const calendarDays = useMemo(() => {
    const calStart = startOfWeek(startOfMonth(viewDate), { weekStartsOn })
    return Array.from({ length: 42 }, (_, index) => addDays(calStart, index))
    // react-doctor-disable-next-line exhaustive-deps -- weekStartsOn is derived from profile.weekStartDay every render and already listed; no staleness possible https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  }, [viewDate, weekStartsOn])

  const calendarWeeks = (() => {
    const weeks: Date[][] = []
    for (let index = 0; index < calendarDays.length; index += 7) {
      weeks.push(calendarDays.slice(index, index + 7))
    }
    return weeks
  })()

  const rovingDay = useMemo(() => {
    const allowed = (day: Date) => minDate === undefined || format(day, 'yyyy-MM-dd') >= minDate
    if (focusedDate && isSameMonth(focusedDate, viewDate) && allowed(focusedDate)) return focusedDate
    if (selectedDate && isSameMonth(selectedDate, viewDate) && allowed(selectedDate)) return selectedDate
    const firstOpen = minDate && format(today, 'yyyy-MM-dd') < minDate ? parseISO(minDate) : today
    if (isSameMonth(firstOpen, viewDate) && allowed(firstOpen)) return firstOpen
    const monthStart = startOfMonth(viewDate)
    if (allowed(monthStart)) return monthStart
    return minDate && isSameMonth(parseISO(minDate), viewDate) ? parseISO(minDate) : monthStart
  }, [focusedDate, minDate, selectedDate, today, viewDate])

  function prevMonth() {
    setViewDate((d) => subMonths(d, 1))
  }

  function nextMonth() {
    setViewDate((d) => addMonths(d, 1))
  }

  function selectYear(year: number) {
    setViewDate((d) => setYear(d, year))
    setPickerMode('days')
  }

  const { sheetRef, closeSheet } = useSheetHost()

  const hidePicker = useCallback(() => {
    setIsOpen(false)
    setFocusedDate(null)
    setPickerMode('days')
  }, [])

  const closePicker = useCallback(() => closeSheet(), [closeSheet])

  function selectDay(day: Date) {
    closeSheet(() => {
      hidePicker()
      onChange(format(day, 'yyyy-MM-dd'))
    })
  }

  const displayValue = value ? formatLocaleDate(value, locale) : ''
  const emptyPrompt = !label && placeholder ? placeholder : t('common.selectDate')
  const selectionLabel = displayValue ? t('common.selectedDate', { date: displayValue }) : emptyPrompt

  function focusDayButton(day: Date) {
    setFocusedDate(day)
    if (!isSameMonth(day, viewDate)) setViewDate(day)
    requestAnimationFrame(() => {
      gridRef.current
        ?.querySelector<HTMLButtonElement>(`button[data-day="${format(day, 'yyyy-MM-dd')}"]`)
        ?.focus()
    })
  }

  function handleGridKeyDown(e: React.KeyboardEvent) {
    const anchor = rovingDay
    let next: Date | null = null
    if (e.key === 'ArrowLeft') next = addDays(anchor, -1)
    else if (e.key === 'ArrowRight') next = addDays(anchor, 1)
    else if (e.key === 'ArrowUp') next = addDays(anchor, -7)
    else if (e.key === 'ArrowDown') next = addDays(anchor, 7)
    else if (e.key === 'Home') next = startOfWeek(anchor, { weekStartsOn })
    else if (e.key === 'End') next = endOfWeek(anchor, { weekStartsOn })
    else if (e.key === 'PageUp') next = subMonths(anchor, 1)
    else if (e.key === 'PageDown') next = addMonths(anchor, 1)
    if (!next || (minDate !== undefined && format(next, 'yyyy-MM-dd') < minDate)) return
    e.preventDefault()
    focusDayButton(next)
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={label ? `${label}, ${selectionLabel}` : selectionLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        data-appearance={appearance}
        style={{ color: appearance === 'proposed' ? 'var(--fg-3)' : 'var(--fg-1)' }}
        className="press-hit-layer k-press w-full min-h-[54px] border-0 border-b-[1.5px] border-solid border-[var(--hairline-strong)] bg-transparent rounded-none py-3 px-0 text-base text-left flex items-center justify-between focus-visible:border-[var(--fg-1)] focus-visible:outline-none"
        onClick={() => (isOpen ? closePicker() : openPicker())}
      >
        <span className={placeholderInk(displayValue)}>{displayValue || placeholder || t('common.selectDate')}</span>
        <Calendar size={20} strokeWidth={2} className="text-[var(--fg-3)]" />
      </button>

      {isOpen ? <Sheet ref={sheetRef} open title={t('common.selectDate')} initialFocus={initialFocusRef} onClose={hidePicker} minimumBodyWidth={7 * MONTH_GRID_TARGET_MIN} virtualizedBody={pickerMode === 'years'}>
        <div className="flex shrink-0 items-center justify-between mb-2">
          <button
            type="button"
            className={`press-hit-layer p-3 rounded-sm transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] motion-safe:active:scale-[0.96] ${pickerMode === 'years' ? 'invisible' : ''}`}
            aria-label={t('common.previousMonth')}
            onClick={prevMonth}
          >
            <ChevronLeft size={20} strokeWidth={2} className="text-[var(--fg-3)]" />
          </button>
          <span id={dialogLabelId} className="flex items-center gap-1" aria-live="polite">
            {monthLead && (
              <span className="text-xs font-medium text-[var(--fg-1)]">{monthLead}</span>
            )}
            <button
              type="button"
              aria-label={t('common.selectYear')}
              aria-expanded={pickerMode === 'years'}
              onClick={() => setPickerMode((mode) => (mode === 'years' ? 'days' : 'years'))}
              className="press-hit-layer inline-flex min-h-[var(--touch-min)] min-w-[var(--touch-min)] items-center justify-center text-xs font-medium rounded-sm px-1 py-1 hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] motion-safe:active:scale-[0.96] transition-[background-color,color,scale] duration-[var(--dur-hover-control),var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-standard),var(--ease-out)]"
              style={{ color: 'var(--fg-1)' }}
            >
              {yearLabel}
            </button>
          </span>
          <button
            type="button"
            className={`press-hit-layer p-3 rounded-sm transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] motion-safe:active:scale-[0.96] ${pickerMode === 'years' ? 'invisible' : ''}`}
            aria-label={t('common.nextMonth')}
            onClick={nextMonth}
          >
            <ChevronRight size={20} strokeWidth={2} className="text-[var(--fg-3)]" />
          </button>
        </div>

        {pickerMode === 'years' ? (
          <YearPicker
            selectedYear={viewDate.getFullYear()}
            onSelectYear={selectYear}
          />
        ) : (
          <table
            ref={gridRef}
            role="grid"
            className="w-full border-separate border-spacing-0"
            onKeyDown={handleGridKeyDown}
          >
            <thead aria-hidden="true">
              <tr>
                {weekDays.map((day) => (
                  <th
                    key={day.key}
                    scope="col"
                    className="py-1 text-center text-xs font-normal text-[var(--fg-3)]"
                    style={{
                      fontFamily: 'var(--font-sans)',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {day.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {calendarWeeks.map((week) => (
                <tr key={week[0]?.toISOString()}>
                  {week.map((day) => {
                    const isSelected = selectedDate && isSameDay(day, selectedDate)
                    const isToday = isSameDay(day, today)
                    const isCurrentMonth = isSameMonth(day, viewDate)

                    const isRoving = isSameDay(day, rovingDay)

                    return (
                      <td key={day.toISOString()} className="p-0">
                        <button
                          ref={isRoving ? initialFocusRef : undefined}
                          type="button"
                          data-day={format(day, 'yyyy-MM-dd')}
                          style={{ width: '100%' }}
                          tabIndex={isRoving ? 0 : -1}
                          disabled={minDate !== undefined && format(day, 'yyyy-MM-dd') < minDate}
                          aria-label={formatLocaleDate(day, locale, {
                            month: 'long',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                          aria-pressed={!!isSelected}
                          aria-current={isToday ? 'date' : undefined}
                          className="press-hit-layer group flex min-h-[var(--month-grid-touch-min)] items-center justify-center rounded-full transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)]"
                          onClick={() => selectDay(day)}
                        >
                          <span
                            className={`flex size-8 items-center justify-center rounded-full text-xs transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] ${
                              isCurrentMonth
                                ? 'text-[var(--fg-1)]'
                                : 'text-[var(--fg-2)]'
                            } ${
                              isSelected
                                ? 'bg-[var(--primary)] text-[var(--fg-on-primary)] group-hover:bg-[var(--primary-hover)]'
                                : ''
                            } ${
                              isToday && !isSelected
                                ? '[box-shadow:inset_0_0_0_1px_var(--primary)] group-focus-visible:[box-shadow:none]'
                                : ''
                            }`}
                          >
                            {format(day, 'd')}
                          </span>
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Sheet> : null}
    </div>
  )
}
