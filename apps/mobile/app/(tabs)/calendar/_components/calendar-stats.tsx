import { Fact, Facts } from '@/components/kit/facts'

export interface CalendarStat {
  key: string
  value: string | number
  label: string
}

interface CalendarStatsProps {
  stats: readonly [CalendarStat, CalendarStat, CalendarStat]
  state?: 'default' | 'loading' | 'empty'
  emptyLabel?: string
}

/** Three numbers of the shown period, with their names. A period with no data shows a word in their place. */
export function CalendarStats({ stats, state = 'default', emptyLabel }: Readonly<CalendarStatsProps>) {
  return <Facts>{stats.map((stat) => <Fact key={stat.key} value={state === 'empty' ? (emptyLabel ?? '') : String(stat.value)} label={stat.label} />)}</Facts>
}
