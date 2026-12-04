'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { CalendarHeaderNavigationProps } from '@orbit/shared/utils/calendar-navigation'
import { formatCalendarMonthHeading } from '@orbit/shared/utils'
import { ChevronDown, ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { IconButton } from '@/components/ui/icon-button'

export const controlButton = 'inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center border-0 text-[var(--fg-2)] cursor-pointer transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)]'
export const titleButton = `${controlButton} rounded-[12px] bg-transparent`

const monthTitleStyle = { padding: 'var(--orbit-space-8)', flexShrink: 0, maxWidth: '100%', fontFamily: 'var(--font-display)', fontSize: '1.375rem', lineHeight: 1.2, fontWeight: 500, color: 'var(--fg-1)', fontVariantNumeric: 'tabular-nums' } as const
const periodTitleStyle = { padding: 'var(--orbit-space-8) var(--orbit-space-16)', flexShrink: 1, maxWidth: '100%', fontFamily: 'var(--font-mono)', fontSize: '0.875rem', lineHeight: 1.4, fontWeight: 400, color: 'var(--fg-2)', fontVariantNumeric: 'tabular-nums' } as const

function CalendarNavigationTitle({ currentMonth, todayKey, isTodaySelected, period, pickerId, pickerOpen, onReturn, onOpenPicker }: Readonly<Pick<CalendarHeaderNavigationProps, 'currentMonth' | 'todayKey' | 'isTodaySelected' | 'period'> & { pickerId: string; pickerOpen: boolean; onReturn: () => void; onOpenPicker: () => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const heading = formatCalendarMonthHeading(currentMonth, todayKey, locale)
  const monthName = [heading.month, heading.year].filter(Boolean).join(' ')
  return <div className="flex max-w-full min-w-0 flex-wrap items-center justify-center" style={period ? undefined : { gap: 8, paddingInlineEnd: 4 }}>
        <button type="button" data-calendar-period-title={period ? '' : undefined} data-calendar-month-title={period ? undefined : ''}
          className={`${titleButton} transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] aria-disabled:cursor-default aria-disabled:hover:bg-transparent aria-disabled:active:bg-transparent aria-disabled:focus-visible:bg-transparent ${period ? 'orbit-calendar-span-title' : ''}`}
          style={period ? periodTitleStyle : monthTitleStyle}
          aria-label={period ? t('calendar.period.goToCurrent', { period: period.label }) : `${monthName}, ${t('dates.goToToday')}`}
          aria-disabled={isTodaySelected} onClick={onReturn}>
          {period ? <span>{period.label}</span> : <span className="min-w-0 whitespace-normal break-words">{heading.month}{heading.year ? <> <span style={{ color: 'var(--fg-2)' }}>{heading.year}</span></> : null}</span>}
        </button>
        {!period ? <button type="button" className={`${titleButton} orbit-calendar-picker-control relative`} style={{ minWidth: 32, minHeight: 48 }}
          aria-label={`${monthName}, ${t('calendar.monthPicker')}`} aria-haspopup="dialog" aria-expanded={pickerOpen} aria-controls={pickerId}
          onClick={onOpenPicker}>
          <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
        </button> : null}
      </div>
}

type MonthTitleRowProps = Pick<CalendarHeaderNavigationProps, 'currentMonth' | 'todayKey' | 'isTodaySelected' | 'period' | 'previousMonthLabel' | 'nextMonthLabel' | 'onPreviousMonth' | 'onNextMonth'>
  & { pickerId: string; pickerOpen: boolean; onReturn: () => void; onOpenPicker: () => void }

export function CalendarMonthTitleRow({ period, previousMonthLabel, nextMonthLabel, onPreviousMonth, onNextMonth, ...title }: Readonly<MonthTitleRowProps>) {
  return <div data-testid={period ? `calendar-${period.view === 'agenda' ? 'week' : period.view}-navigation` : 'calendar-month-navigation'} className="flex min-h-12 flex-wrap items-center justify-center gap-2 px-4">
    <IconButton borderless={false} label={period?.previousLabel ?? previousMonthLabel} onClick={period?.onPrevious ?? onPreviousMonth}><ChevronLeft size={20} strokeWidth={2} aria-hidden="true" /></IconButton>
    <CalendarNavigationTitle period={period} {...title} />
    <IconButton borderless={false} label={period?.nextLabel ?? nextMonthLabel} onClick={period?.onNext ?? onNextMonth} disabled={period?.nextDisabled}><ChevronRight size={20} strokeWidth={2} aria-hidden="true" /></IconButton>
  </div>
}

export function CalendarHeaderGroup({ children }: Readonly<{ children: ReactNode }>) {
  return <div data-testid="calendar-header-group" className="flex flex-col gap-4 pt-3 pb-6">{children}</div>
}

export function CalendarViewRow({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="px-4">{children}</div>
}
