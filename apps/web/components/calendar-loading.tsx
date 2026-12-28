'use client'

import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { formatWeekdayLabels } from '@orbit/shared/utils'
import { resolveCalendarProfileSettings, type CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { useProfile } from '@/hooks/use-profile'
import { LongWait } from '@/components/kit/long-wait'
import { CalendarViewLoading, MonthLoading, SideLoading, TurnLoading } from '@/components/kit/page-skeleton'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { CalendarViewSelector } from '@/app/(app)/calendar/_components/calendar-view-selector'

export const CALENDAR_LOADING_SCENE = { act: 'busy', options: { target: 'title', fy: 0.5, size: 0.5 } } as const
const VIEW_SHAPE = { agenda: 'hours', week: 'week', range: 'range' } as const
const noop = () => {}

/** What the calendar shows in its body while the data waits. The page around it is the ready page, so the top line and the view switch never remount. */
export function CalendarLoadingBody({ label, view }: Readonly<{ label: string; view: CalendarView }>) {
  const locale = useLocale()
  const { profile } = useProfile()
  const { weekStartsOn } = resolveCalendarProfileSettings(profile)
  return (
    <>
      {view === 'month' ? <MonthLoading label={label} weekdays={formatWeekdayLabels(locale, weekStartsOn)} /> : <CalendarViewLoading shape={VIEW_SHAPE[view]} label={label} />}
      <span aria-hidden="true" data-scene="title" className="k-wait-seat pointer-events-none fixed top-16 h-20" style={{ left: '55%' }} />
      <LongWait />
    </>
  )
}

export { TurnLoading as CalendarLoadingTurn, SideLoading as CalendarLoadingSide }

/** The calendar waits inside its own page. The names of the views and the letters of the weekdays need no data, so they are real. Orbit works on the title. */
export function CalendarLoading({ label, top }: Readonly<{ label: string; top?: ReactNode }>) {
  const t = useTranslations()
  const asked = useSearchParams().get('view')
  const view = asked === 'week' || asked === 'range' || asked === 'agenda' ? asked : 'month'
  return (
    <div data-calendar-page="" className="contents">
      <PageScreen name={t('nav.calendar')} top={top ?? <TopBar views={<CalendarViewSelector view={view} onChange={noop} />} />} head={<TurnLoading />} scene={CALENDAR_LOADING_SCENE} side={<SideLoading />} scrollKey={view}>
        <CalendarLoadingBody label={label} view={view} />
      </PageScreen>
    </div>
  )
}
