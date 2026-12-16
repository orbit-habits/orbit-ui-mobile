'use client'

import { INTERACTION_FILL_CLEARANCE, SPACING } from '@orbit/shared/theme'


import { useAccountClockSeed } from '@/lib/account-clock'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { format } from 'date-fns'
import type { Locale } from 'date-fns'
import { useTranslations } from 'next-intl'
import type { CalendarDayEntry } from '@orbit/shared/types/calendar'
import { calendarEntryOutcome, formatCalendarWeekday, getAccountDateTime, isCalendarGridScrollMovement, nowDate, orderCalendarDayEntries, resolveCalendarGridOpeningScroll } from '@orbit/shared/utils'

import { X } from '@/components/ui/icons'
import { PersonalText } from '@/components/ui/personal-text'
import { StatusRing } from '@/components/ui/status-ring'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { CalendarEntryDetails } from './calendar-entry-details'

const HOUR_HEIGHT = 48
const BLOCK_HEIGHT = 72
const BLOCK_MIN_WIDTH = 48
const BLOCK_HORIZONTAL_INSET = 4
const MIN_LANE_WIDTH = 96
const MIN_COLUMN_WIDTH = 192
const HEADER_HEIGHT = 52
const HOURS = Array.from({ length: 24 }, (_, h) => h)
const SCROLLER_VARIABLES = { '--time-grid-tail': '8rem' }

const CARD_BG = 'var(--bg-card)'
const pinnedPaneBackground = {
  backgroundColor: 'var(--bg-elev)',
} as const

function readGridScroll(node: HTMLDivElement, previous: Readonly<{ top: number; left: number; columnWidth: number }>) {
  const columnWidth = node.querySelector('[data-testid="time-grid-col-header"]')?.getBoundingClientRect().width ?? 0
  const resnappedHorizontally = previous.columnWidth > 0 && columnWidth !== previous.columnWidth
    && Math.abs(node.scrollLeft - previous.left * columnWidth / previous.columnWidth) <= 1
  const movedVertically = isCalendarGridScrollMovement(node.scrollTop, previous.top, node.scrollHeight - node.clientHeight)
  const clampedTop = !movedVertically && node.scrollTop < previous.top
  return {
    moved: movedVertically || (!resnappedHorizontally && isCalendarGridScrollMovement(node.scrollLeft, previous.left, node.scrollWidth - node.clientWidth)),
    position: { top: clampedTop ? previous.top : node.scrollTop, left: node.scrollLeft, columnWidth },
  }
}

export interface TimeGridColumn {
  date: Date
  dateStr: string
  isToday: boolean
  isFuture: boolean
}

interface CalendarTimeGridProps {
  columns: ReadonlyArray<TimeGridColumn>
  dayMap: Map<string, CalendarDayEntry[]>
  onSelectDay: (dateStr: string) => void
  displayTime: (time: string) => string
  dateFnsLocale: Locale
  allDayLabel: string
  nowLabel: string
  timeZone: string | null
  isLoading?: boolean
}

interface PlacedEntry {
  entry: CalendarDayEntry
  hour: number
  top: number
  lane: number
  laneCount: number
}

function parseMinutes(time: string | null): number | null {
  if (!time) return null
  const match = /^(\d{1,2}):(\d{2})/.exec(time)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null
  return Math.min(hours * 60 + minutes, 24 * 60 - 1)
}

function layoutTimed(entries: CalendarDayEntry[]): PlacedEntry[] {
  const timed = entries
    .map((entry) => ({ entry, minutes: parseMinutes(entry.dueTime) }))
    .filter((item): item is { entry: CalendarDayEntry; minutes: number } => item.minutes !== null)
    .sort((a, b) => a.minutes - b.minutes)

  const placed: PlacedEntry[] = []
  let cluster: { entry: CalendarDayEntry; minutes: number }[] = []
  let clusterEnd = -Infinity

  const flush = () => {
    const laneEnds: number[] = []
    const local: PlacedEntry[] = []
    for (const item of cluster) {
      const top = (item.minutes / 60) * HOUR_HEIGHT
      let lane = laneEnds.findIndex((end) => end <= top)
      if (lane === -1) {
        lane = laneEnds.length
        laneEnds.push(0)
      }
      laneEnds[lane] = top + BLOCK_HEIGHT + 4
      local.push({ entry: item.entry, hour: Math.floor(item.minutes / 60), top, lane, laneCount: 0 })
    }
    for (const block of local) {
      block.laneCount = laneEnds.length
      placed.push(block)
    }
  }

  for (const item of timed) {
    const top = (item.minutes / 60) * HOUR_HEIGHT
    if (cluster.length > 0 && top >= clusterEnd) {
      flush()
      cluster = []
      clusterEnd = -Infinity
    }
    cluster.push(item)
    clusterEnd = Math.max(clusterEnd, top + BLOCK_HEIGHT + 4)
  }
  if (cluster.length > 0) flush()

  return placed
}

function TimedBlock({
  block,
  displayTime,
  onSelect,
  isFuture,
}: Readonly<{
  block: PlacedEntry
  displayTime: (time: string) => string
  onSelect: () => void
  isFuture: boolean
}>) {
  const t = useTranslations()
  const outcome = calendarEntryOutcome(block.entry)
  return (
    <button
      type="button"
      data-testid="time-grid-event"
      data-hour={block.hour}
      onClick={onSelect}
      aria-label={t('calendar.entryLabel', { title: block.entry.title, time: displayTime(block.entry.dueTime!), status: t(outcome.labelKey) })}
      className="group group/time-block absolute flex overflow-hidden border-0 bg-transparent p-0 text-left cursor-pointer"
      style={{
        top: `${block.top / 16}rem`,
        minHeight: 48,
        height: '4.5rem',
        left: `calc(${(block.lane / block.laneCount) * 100}% + ${BLOCK_HORIZONTAL_INSET / 2}px)`,
        width: `calc(${100 / block.laneCount}% - ${BLOCK_HORIZONTAL_INSET}px)`,
        minWidth: BLOCK_MIN_WIDTH,
        borderRadius: 8,
        appearance: 'none',
      }}
    >
      <span
        data-slot="press-surface"
        data-press-fill=""
        className={`flex min-w-0 flex-1 flex-col items-start justify-between gap-1 overflow-hidden rounded-[inherit] group-hover/time-block:bg-[var(--bg-hover-opaque)] group-active/time-block:bg-[var(--bg-hover-opaque)] transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] motion-safe:group-active/time-block:scale-[0.96] ${isFuture ? 'bg-transparent' : 'bg-[var(--bg-well)]'}`}
        style={{ padding: SPACING.s4, boxShadow: `inset 0 0 0 1px var(${isFuture ? '--hairline-ghost' : '--hairline'})` }}
      >
        <PersonalText data-testid="time-grid-event-name" size="xs" leading="readable" tone="fg1" fill>{block.entry.title}</PersonalText>
        <span className="flex w-full min-w-0 items-center gap-1">
        <span aria-hidden="true" className="relative inline-flex shrink-0">
          <StatusRing status={outcome.status} size={24} label={t(outcome.labelKey)} />
          {outcome.status === 'bad' ? <span className="absolute inset-0 flex items-center justify-center"><X size={16} color="var(--status-bad)" strokeWidth={1.5} /></span> : null}
        </span>
        <span className="truncate text-[var(--fg-3)] group-hover:text-[var(--fg-2)] group-active:text-[var(--fg-2)]" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', lineHeight: 1.4 }}>{displayTime(block.entry.dueTime!)}</span>
        </span>
      </span>
    </button>
  )
}

function AllDayChip({ label, accessibilityLabel, onSelect, more = false }: Readonly<{ label: string; accessibilityLabel: string; onSelect: () => void; more?: boolean }>) {
  return <button type="button" data-testid={more ? 'time-grid-all-day-more' : 'time-grid-all-day-event'} onClick={onSelect} aria-label={accessibilityLabel}
    className="flex min-w-0 items-center bg-transparent cursor-pointer rounded-[8px] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]"
    style={{ minHeight: 48, height: '2.8rem', minWidth: 48, padding: SPACING.s0, border: 0 }}>
    <span className="flex w-full min-w-0 items-center" style={{ height: '1.75rem', paddingInline: SPACING.s8, borderRadius: 8, background: 'var(--bg-well)', boxShadow: 'inset 0 0 0 1px var(--hairline)', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', lineHeight: 1.4, color: 'var(--fg-2)' }}>
      <span className="truncate">{label}</span>
    </span>
  </button>
}

/** Google-Calendar-style time grid: a day column per entry in `columns`, an
 *  untimed all-day band on top, and timed habits placed as blocks by dueTime.
 *  Day columns keep a readable minimum width and scroll horizontally, with the
 *  time gutter and the header/all-day rows pinned, so labels never
 *  compress. Shared by the week view (7 columns) and custom-range view (N). */
export function CalendarTimeGrid({
  columns,
  dayMap,
  onSelectDay,
  displayTime,
  dateFnsLocale,
  allDayLabel,
  nowLabel,
  timeZone,
  isLoading = false,
}: Readonly<CalendarTimeGridProps>) {
  const t = useTranslations()
  const [disclosure, setDisclosure] = useAccountScopedState<{ entries: CalendarDayEntry[]; title: string } | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [isPanePinned, setIsPanePinned] = useState(true)
  const [scrollGeometry, setScrollGeometry] = useState({ snapMargin: 0, trailingSpace: 0 })
  const accountClockSeed = useAccountClockSeed()
  const [now, setNow] = useState<Date>(() => accountClockSeed ? new Date(accountClockSeed.now) : nowDate())
  const nowMinutes = getAccountDateTime(now, timeZone).minutes

  useEffect(() => {
    const hydrationTimer = setTimeout(() => setNow(nowDate()), 0)
    const interval = setInterval(() => setNow(nowDate()), 60_000)
    return () => {
      clearTimeout(hydrationTimer)
      clearInterval(interval)
    }
  }, [])

  const perColumn = useMemo(
    () =>
      columns.map((column) => {
        const entries = orderCalendarDayEntries(dayMap.get(column.dateStr) ?? [])
        return {
          column,
          allDay: entries.filter((entry) => !entry.dueTime),
          timed: layoutTimed(entries),
        }
      }),
    [columns, dayMap],
  )

  const maxLaneCount = Math.max(
    1,
    ...perColumn.flatMap(({ timed }) => timed.map(({ laneCount }) => laneCount)),
  )
  const minColumnWidth = Math.max(MIN_COLUMN_WIDTH, maxLaneCount * MIN_LANE_WIDTH)
  const longestHourLabel = Math.max(...HOURS.map((hour) => displayTime(`${String(hour).padStart(2, '0')}:00`).length))
  const gutterWidth = `max(96px, calc(${longestHourLabel}ch + 16px))`
  const columnMinWidth = `${minColumnWidth / 16}rem`
  const columnSnapStyle = { scrollSnapAlign: 'start', scrollMarginInlineEnd: scrollGeometry.snapMargin } as const
  const columnTrack = `minmax(${columnMinWidth}, 1fr)`
  const gridTemplate = `${gutterWidth} repeat(${columns.length}, ${columnTrack}) ${scrollGeometry.trailingSpace}px`
  const gridMinWidth = `calc(${gutterWidth} + ${columns.length} * ${columnMinWidth} + ${scrollGeometry.trailingSpace}px)`

  const hasMovedGrid = useRef(false)
  const openingScroll = useRef({ top: 0, left: 0, columnWidth: 0 })
  useLayoutEffect(() => {
    const node = bodyRef.current
    if (!node) return
    const open = () => {
      const scroll = readGridScroll(node, openingScroll.current)
      hasMovedGrid.current ||= scroll.moved
      openingScroll.current = hasMovedGrid.current ? scroll.position : { ...scroll.position, top: node.scrollTop }
      const paneHeight = node.firstElementChild?.clientHeight ?? 0
      const shouldPin = paneHeight <= node.clientHeight / 2
      if (shouldPin !== isPanePinned) {
        setIsPanePinned(shouldPin)
        return
      }
      const pinnedHeight = isPanePinned ? paneHeight : 0
      const hourLabels = node.querySelectorAll<HTMLElement>('[data-testid="time-grid-hour-label"]')
      const measuredHour = hourLabels[1]!.offsetTop - hourLabels[0]!.offsetTop
      const scale = measuredHour > 0 ? measuredHour / HOUR_HEIGHT : 1
      const bodyHeight = Math.max(0, node.clientHeight - pinnedHeight)
      const retainedTail = hasMovedGrid.current ? openingScroll.current.top + node.clientHeight - paneHeight - HOURS.length * HOUR_HEIGHT * scale : 0
      node.style.setProperty('--time-grid-tail', `${Math.max(128 * scale, bodyHeight * 0.75, retainedTail)}px`)
      node.style.scrollPaddingTop = `${pinnedHeight}px`
      const gutter = node.querySelector<HTMLElement>('[data-testid="time-grid-any-time-label"]')?.parentElement?.clientWidth ?? 0
      const viewportWidth = node.clientWidth - gutter
      const measuredColumnWidth = node.querySelector('[data-testid="time-grid-col-header"]')?.getBoundingClientRect().width ?? 0
      const fitsSnapport = measuredColumnWidth > 0 && measuredColumnWidth <= viewportWidth + INTERACTION_FILL_CLEARANCE
      node.style.scrollSnapType = fitsSnapport ? 'x mandatory' : 'x proximity'
      const { trailingSpace } = resolveCalendarGridOpeningScroll(columns.length - 1, minColumnWidth * scale, viewportWidth, columns.length)
      const snapMargin = fitsSnapport ? -measuredColumnWidth : 0
      setScrollGeometry((current) => current.snapMargin === snapMargin && current.trailingSpace === trailingSpace ? current : { snapMargin, trailingSpace })
      if (hasMovedGrid.current) { node.scrollTop = openingScroll.current.top; return }
      if (isLoading || bodyHeight <= 0) return
      const firstTop = Math.min(7 * HOUR_HEIGHT, ...perColumn.flatMap(({ timed }) => timed.map(({ top }) => top)))
      node.scrollTop = Math.max(0, columns.some(({ isToday }) => isToday)
        ? (getAccountDateTime(nowDate(), timeZone).minutes / 60) * HOUR_HEIGHT * scale - bodyHeight / 4
        : firstTop * scale) + (isPanePinned ? 0 : paneHeight)
      const todayColumn = node.querySelector<HTMLElement>('[data-today="true"]')
      const columnWidth = todayColumn?.getBoundingClientRect().width ?? 0
      if (todayColumn && columnWidth > 0) {
        const { left } = resolveCalendarGridOpeningScroll(columns.findIndex(({ isToday }) => isToday), columnWidth, viewportWidth, columns.length)
        node.scrollLeft = left
      }
      openingScroll.current = { top: node.scrollTop, left: node.scrollLeft, columnWidth: scroll.position.columnWidth }
    }
    const preserveOpeningPosition = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) hasMovedGrid.current = true
    }
    const releaseOpeningOnScrollbar = (event: PointerEvent) => {
      if (event.target !== node || event.button !== 0) return
      const bounds = node.getBoundingClientRect()
      const outsideColumns = event.clientX < bounds.left + node.clientLeft || event.clientX >= bounds.left + node.clientLeft + node.clientWidth
      const belowHours = event.clientY >= bounds.top + node.clientTop + node.clientHeight
      if ((node.offsetWidth > node.clientWidth && outsideColumns) || (node.offsetHeight > node.clientHeight && belowHours)) hasMovedGrid.current = true
    }
    node.addEventListener('keydown', preserveOpeningPosition)
    node.addEventListener('pointerdown', releaseOpeningOnScrollbar)
    open()
    const observer = new ResizeObserver(open)
    observer.observe(node)
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    const hourLabel = node.querySelector('[data-testid="time-grid-hour-label"]')
    if (hourLabel) observer.observe(hourLabel)
    return () => {
      observer.disconnect()
      node.removeEventListener('keydown', preserveOpeningPosition)
      node.removeEventListener('pointerdown', releaseOpeningOnScrollbar)
    }
  }, [columns, perColumn, timeZone, isLoading, isPanePinned, minColumnWidth])

  const isEmpty =
    !isLoading &&
    perColumn.every(({ allDay, timed }) => allDay.length === 0 && timed.length === 0)

  return (
    <div className="flex min-h-0 flex-1 flex-col" style={{ padding: "var(--orbit-space-0) var(--orbit-space-16) var(--orbit-space-16)" }}>
      <div
        data-testid="calendar-time-grid"
        data-focus-inset="grid"
        data-columns={columns.length}
        className="relative flex min-h-0 flex-1 flex-col after:z-[4] after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:[box-shadow:inset_0_0_0_1px_var(--hairline)]"
        style={{
          borderRadius: 12,
          overflow: 'hidden',
          background: CARD_BG,
        }}
      >
        <div
          ref={bodyRef}
          onScroll={(event) => {
            const node = event.currentTarget
            const scroll = readGridScroll(node, openingScroll.current)
            hasMovedGrid.current ||= scroll.moved
            openingScroll.current = hasMovedGrid.current ? scroll.position : { ...scroll.position, top: node.scrollTop }
          }}
          onWheel={() => { hasMovedGrid.current = true }}
          onTouchMove={() => { hasMovedGrid.current = true }}
          data-testid="time-grid-hour-scroller"
          data-time-grid-scroller=""
          style={{ ...SCROLLER_VARIABLES, scrollPaddingLeft: gutterWidth, scrollSnapType: 'x proximity', overflowAnchor: 'none', overflow: 'auto', overscrollBehavior: 'contain', flex: 1, minHeight: 0, fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}
        >
          <div data-testid="time-grid-day-pane" data-pinning={isPanePinned ? 'pinned' : 'scrolling'} className={`${isPanePinned ? 'sticky top-0' : 'relative'} z-[3]`} style={{ minWidth: gridMinWidth, ...pinnedPaneBackground }}>
            <div
              className="grid"
              style={{ gridTemplateColumns: gridTemplate, minWidth: gridMinWidth, ...pinnedPaneBackground }}
            >
              <div
                aria-hidden="true"
                className="sticky left-0 z-[1]"
                style={{ minHeight: HEADER_HEIGHT, borderBottom: '1px solid var(--hairline)', ...pinnedPaneBackground }}
              />
              {perColumn.map(({ column }) => (
                <div key={column.dateStr} style={{ ...columnSnapStyle, display: 'flex', boxShadow: 'inset 1px 0 0 var(--hairline), inset 0 -1px 0 var(--hairline)' }}>
                  <button
                    type="button"
                    data-testid="time-grid-col-header"
                    data-interaction-fill-cell=""
                    data-focus-inset="panel"
                    onClick={() => onSelectDay(column.dateStr)}
                    className="orbit-calendar-week-header group group/week-header relative flex w-full flex-col items-center justify-center rounded-sm bg-transparent"
                    style={{
                      appearance: 'none',
                      border: 0,
                      minHeight: HEADER_HEIGHT,
                      cursor: 'pointer',
                      padding: "var(--orbit-space-8) var(--orbit-space-4)",
                    }}
                  >
                    <span aria-hidden="true" data-press-fill="" className="orbit-calendar-week-header-fill pointer-events-none absolute rounded-[inherit] transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] group-hover:bg-[var(--bg-hover)] group-active:bg-[var(--bg-hover)] motion-safe:group-active/week-header:scale-[0.96]"
                      style={{ inset: INTERACTION_FILL_CLEARANCE }} />
                    <span data-slot="press-surface" className="relative flex flex-col items-center justify-center transition-[scale] duration-[var(--dur-press)] ease-[var(--ease-out)] motion-safe:group-active/week-header:scale-[0.96]" style={{ gap: 4 }}>
                      <span
                        className="relative"
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          color: 'var(--fg-2)',
                        }}
                      >
                        {formatCalendarWeekday(column.dateStr, dateFnsLocale.code)}
                      </span>
                      <span
                        data-testid="time-grid-col-date"
                        className="relative inline-flex items-center justify-center rounded-full"
                        style={{
                          minWidth: '1.5rem',
                          minHeight: '1.5rem',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.75rem',
                          fontWeight: 500,
                          fontVariantNumeric: 'tabular-nums',
                          color: column.isToday
                            ? 'var(--fg-on-primary)'
                            : column.isFuture
                              ? 'var(--fg-2)'
                              : 'var(--fg-1)',
                          background: column.isToday ? 'var(--primary)' : 'transparent',
                        }}
                      >
                        {format(column.date, 'd', { locale: dateFnsLocale })}
                      </span>
                    </span>
                  </button>
                </div>
              ))}
            </div>

            <div
              data-testid="time-grid-all-day-band"
              className="grid"
              style={{
                gridTemplateColumns: gridTemplate,
                minWidth: gridMinWidth,
                ...pinnedPaneBackground,
              }}
            >
              <div
                className="sticky left-0 z-[1] flex items-start justify-end"
                style={{
                  padding: SPACING.s8,
                  borderBottom: '1px solid var(--hairline)',
                  ...pinnedPaneBackground,
                }}
              >
                <span data-testid="time-grid-any-time-label" style={{ minWidth: 0, maxWidth: '100%', fontFamily: 'var(--font-sans)', fontSize: '0.75rem', lineHeight: 1.4, color: 'var(--fg-2)' }}>{allDayLabel}</span>
              </div>
              {perColumn.map(({ column, allDay }) => {
                return (
                  <div
                    key={column.dateStr}
                    data-testid="time-grid-all-day"
                    data-date={column.dateStr}
                    className="flex min-w-0 flex-col"
                    style={{
                      ...columnSnapStyle,
                      gap: 4,
                      minHeight: 64,
                      padding: "var(--orbit-space-8) var(--orbit-space-4)",
                      borderLeft: `1px solid var(${column.isFuture ? '--hairline-ghost' : '--hairline'})`,
                      borderBottom: `1px solid var(${column.isFuture ? '--hairline-ghost' : '--hairline'})`,
                    }}
                  >
                    {(allDay.length >= 3 ? allDay.slice(0, 1) : allDay).map((entry) => <AllDayChip key={entry.habitId} label={entry.title} accessibilityLabel={entry.title} onSelect={() => setDisclosure({ entries: [entry], title: t('calendar.entryDetails') })} />)}
                    {allDay.length >= 3 ? <AllDayChip more label={t('calendar.timeGrid.moreCount', { count: allDay.length - 1 })} accessibilityLabel={t('calendar.timeGrid.moreCountLabel', { count: allDay.length - 1 })} onSelect={() => onSelectDay(column.dateStr)} /> : null}
                  </div>
                )
              })}
            </div>

          </div>
          <div className="grid" style={{ gridTemplateColumns: gridTemplate, minWidth: gridMinWidth }}>
            <div
              aria-hidden="true"
              className="sticky left-0 z-[1]"
              style={{ minHeight: '80rem', height: 'calc(72rem + var(--time-grid-tail, 128px))', ...pinnedPaneBackground }}
            >
              {HOURS.map((hour) => (
                <span
                  key={hour}
                  data-testid="time-grid-hour-label"
                  className="absolute right-2 translate-y-[2px]"
                  style={{
                    top: `${hour * 3}rem`,
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.75rem',
                    color: 'var(--fg-2)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {displayTime(`${String(hour).padStart(2, '0')}:00`)}
                </span>
              ))}
            </div>
            {perColumn.map(({ column, timed }) => (
              <div
                key={column.dateStr}
                data-testid="time-grid-day-column"
                data-today={column.isToday}
                data-date={column.dateStr}
                style={{
                  ...columnSnapStyle,
                  position: 'relative',
                  height: 'calc(72rem + var(--time-grid-tail, 128px))',
                  minHeight: '80rem',
                  borderLeft: `1px solid var(${column.isFuture ? '--hairline-ghost' : '--hairline'})`,
                }}
              >
                {HOURS.map((hour) => (
                  <span
                    key={hour}
                    aria-hidden="true"
                    className="absolute inset-x-0"
                    style={{
                      top: `${hour * 3}rem`,
                      height: 1,
                      background: `var(${column.isFuture ? '--hairline-ghost' : '--hairline'})`,
                    }}
                  />
                ))}
                {timed.map((block) => (
                  <TimedBlock
                    key={block.entry.habitId}
                    block={block}
                    displayTime={displayTime}
                    onSelect={() => setDisclosure({ entries: [block.entry], title: t('calendar.entryDetails') })}
                    isFuture={column.isFuture}
                  />
                ))}
                {column.isToday && (
                  <div
                    className="absolute left-0 right-0 flex items-center"
                    style={{ top: `${nowMinutes / 20}rem`, pointerEvents: 'none' }}
                    role="img"
                    aria-label={nowLabel}
                  >
                    <span
                      className="shrink-0 rounded-full"
                      style={{ width: 7, height: 7, marginLeft: -SPACING.s4, background: 'var(--primary)' }}
                    />
                    <span style={{ height: 1.5, flex: 1, background: 'var(--primary)' }} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {isEmpty && (
          <div
            data-testid="time-grid-empty"
            className="absolute inset-0 flex items-center justify-center"
            style={{ pointerEvents: 'none', padding: SPACING.s24 }}
          >
            <span style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', color: 'var(--fg-2)' }}>
              {t('calendar.timeGrid.empty')}
            </span>
          </div>
        )}
      </div>
      {disclosure ? <CalendarEntryDetails entries={disclosure.entries} title={disclosure.title} displayTime={displayTime} onClose={() => setDisclosure(null)} /> : null}
    </div>
  )
}
