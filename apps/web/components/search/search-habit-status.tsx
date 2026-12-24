import type { SearchHabitStatus } from '@orbit/shared/utils'
import { HabitCheck } from '@/components/habits/habit-check'

export function SearchHabitStatusLine({ status }: Readonly<{ status: SearchHabitStatus | null }>) {
  if (!status) return null
  return <small className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--fg-3)]">
    {status.kind === 'done' ? <span aria-hidden="true" className="flex"><HabitCheck status="done" /></span> : null}
    <span data-habit-row-meta-token="" className="shrink-0 whitespace-nowrap">{status.label}</span>
  </small>
}
