import { useTranslations } from 'next-intl'
import type { TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import { isHabitDoneForRange } from '@orbit/shared/utils'
import { showsDayRow, todayMenuProps, todayTopOf } from '@/app/(app)/today-page-client'
import type { TodayView } from '@/app/(app)/use-today-page'
import { TodayDayRow } from '@/components/today/today-top'

/** The real day row of Today with its list menu, built from one bundle of props. */
export function TodayHeader(given: Readonly<Omit<TodayDateControlProps, 'rowDate'> & { rowDate?: TodayDateControlProps['rowDate']; done?: number; total?: number }>) {
  const props = { rowDate: { weekday: '', date: given.numericDate }, ...given }
  return <TodayDayRow nav={{ isTomorrow: false, ...props }} done={props.done ?? 0} total={props.total ?? 0} menu={props} />
}

/** The real top line and day row of Today, built from the view of the page, as the page builds them. */
export function TodayHeaderRegion({ view }: Readonly<{ view: TodayView }>) {
  const t = useTranslations()
  const menu = todayMenuProps(view, t)
  const roots = Array.from(view.data.habitsById.values()).filter((habit) => !habit.parentId)
  return <>
    {todayTopOf(view, menu)}
    {showsDayRow(view) ? <TodayDayRow nav={view.nav.dateNav} done={roots.filter((habit) => isHabitDoneForRange(habit)).length} total={roots.length} menu={menu} /> : null}
  </>
}

export type { TodayDateControlProps }
