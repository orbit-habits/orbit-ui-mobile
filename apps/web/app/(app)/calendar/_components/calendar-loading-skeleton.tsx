'use client'

// WHY: A prefetch of a linked route loads its loading boundary, so each import here adds bytes to `/`. Draw boxes here and import no screen code. https://nextjs.org/docs/app/getting-started/linking-and-navigating#prefetching
import { useTranslations } from 'next-intl'
import { MONTH_GRID_TARGET_MIN, PADDING, SPACING } from '@orbit/shared/theme'
import { Skeleton } from '@/components/ui/skeleton'
import { CalendarHeaderGroup, CalendarViewRow } from './calendar-header-frame'

const COLUMNS = 7
const SEGMENT_COUNT = 4
const WEEKDAY_STYLE = { fontFamily: 'var(--font-mono)', fontSize: 12, fontVariantNumeric: 'tabular-nums', fontWeight: 500 } as const
const block = 'skeleton-pulse bg-[var(--bg-well)]'

/** The number of week rows that the month of `dayKey` fills, as the month grid counts them. */
export function calendarWeekRows(dayKey: string, weekStartsOn: 0 | 1): number {
  const [year, month] = dayKey.split('-').map(Number) as [number, number]
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return Math.ceil(((firstWeekday - weekStartsOn + 7) % 7 + dayCount) / COLUMNS)
}

export function CalendarHeaderSkeleton() {
  return (
    <div inert>
      <CalendarHeaderGroup>
        <div className="flex min-h-12 flex-wrap items-center justify-center gap-2 px-4">
          <span className={`${block} size-12 rounded-full`} />
          <span className={`${block} h-8 w-40 rounded-[12px]`} />
          <span className={`${block} size-12 rounded-full`} />
        </div>
        <CalendarViewRow>
          <div className={`${block} flex w-full gap-2 py-1 rounded-[12px]`}>
            {Array.from({ length: SEGMENT_COUNT }, (_, index) => <span key={index} className="min-h-[var(--touch-min)] min-w-[var(--touch-min)] grow" />)}
          </div>
        </CalendarViewRow>
      </CalendarHeaderGroup>
    </div>
  )
}

export function CalendarGridSkeleton({ rows }: Readonly<{ rows: number }>) {
  const t = useTranslations()
  const columns = { gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }
  return (
    <div data-testid="calendar-grid" className="orbit-calendar-grid-frame" style={{ padding: `${SPACING.s0}px ${PADDING.screenGutter}px ${SPACING.s8}px`, paddingInlineEnd: `var(--calendar-grid-end-inset, ${PADDING.screenGutter}px)` }}>
      <div data-testid="calendar-grid-card" className="orbit-calendar-grid-card">
        <fieldset className="min-w-0" style={{ display: 'grid', gap: 8 }}>
          <div aria-hidden="true" className="grid justify-items-center" style={{ ...columns, gap: 'var(--calendar-grid-gap)', opacity: 0 }}>
            {Array.from({ length: COLUMNS }, (_, index) => <span key={index} className="text-center" style={WEEKDAY_STYLE}>{'\u00a0'}</span>)}
          </div>
          <div role="progressbar" aria-label={t('calendar.loading')} aria-busy="true" data-testid="month-grid-days" className="grid justify-items-center" style={{ ...columns, alignContent: 'start', gap: 'var(--calendar-grid-gap)' }} data-cols={COLUMNS} data-rows={rows}>
            {Array.from({ length: rows * COLUMNS }, (_, index) => {
              const position = (index % COLUMNS) / (COLUMNS - 1)
              return <div key={index} className="flex justify-center" style={{ width: '100%', minHeight: MONTH_GRID_TARGET_MIN }}>
                <span className="inline-flex w-full items-center" style={{ maxWidth: MONTH_GRID_TARGET_MIN, minHeight: MONTH_GRID_TARGET_MIN }}>
                  <span style={{ flex: position }} /><span style={{ width: 34, flexShrink: 0 }}><Skeleton variant="grid" circular rows={1} cols={1} cell={34} gap={0} grouped /></span><span style={{ flex: 1 - position }} />
                </span>
              </div>
            })}
          </div>
        </fieldset>
      </div>
    </div>
  )
}
