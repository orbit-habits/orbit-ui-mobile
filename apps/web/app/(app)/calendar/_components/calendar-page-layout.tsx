import type { ReactNode } from 'react'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'

export function calendarPageLayout(view: CalendarView, profileReady: boolean, profileHasError: boolean, hasDataError: boolean, header: ReactNode, guided: boolean) {
  const hasError = profileReady ? hasDataError : profileHasError
  const fillsPage = (view === 'week' && !hasError) || (guided && hasError)
  return {
    viewportProps: { 'data-page-viewport': fillsPage ? '' : undefined },
    pageClass: fillsPage ? `relative flex h-full min-h-0 flex-col${view === 'week' ? ' max-lg:h-auto' : ''}` : 'relative',
    contentClass: fillsPage ? 'relative z-[1] flex min-h-0 flex-1 flex-col' : 'relative z-[1]',
    header: <div className="shrink-0">{header}</div>,
  }
}
