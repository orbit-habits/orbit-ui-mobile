import { Fact, Facts } from '@/components/kit/facts'

export interface CalendarStat {
  key: string
  value: string | number
  label: string
}

interface CalendarStatsProps {
  stats: readonly [CalendarStat, CalendarStat, CalendarStat]
  loading?: boolean
}

/** Three numbers of the shown period, with their names. */
export function CalendarStats({ stats, loading }: Readonly<CalendarStatsProps>) {
  return (
    <div data-testid="calendar-stats" aria-hidden={loading || undefined}>
      <Facts>{stats.map((stat) => <Fact key={stat.key} value={String(stat.value)} label={stat.label} />)}</Facts>
    </div>
  )
}
