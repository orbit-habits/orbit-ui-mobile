'use client'

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { animate } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import type { BarChartPoint, BarChartSelectionSource } from '@orbit/shared/contracts/display'
import type { OrbitLookTarget } from '@orbit/shared/contracts/brand'
import { motionDurations } from '@orbit/shared/theme'
import {
  getBestRetrospectiveWeekdayKey,
  mapCompletionSeries,
  resolveProgressOrbitLine,
  resolveProgressWindowStatus,
  type ProgressWindowStatus,
} from '@orbit/shared/utils'
import { PROGRESS_SUBMENUS } from '@orbit/shared/utils/progress-navigation'
import type { RetrospectiveMetrics } from '@orbit/shared/utils/retrospective'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { ActionRow } from '@/components/ui/action-row'
import { BarChart } from '@/components/ui/bar-chart'
import { ErrorState } from '@/components/ui/error-state'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PillLink } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { StatTile } from '@/components/ui/stat-tile'
import { useChangedProgressFigures } from '@/hooks/use-changed-progress-figures'
import { useIsDesktop } from '@/hooks/use-is-desktop'
import { useOrbitLook } from '@/hooks/use-orbit-look'
import { useProgressRetrospective } from '@/hooks/use-retrospective'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { AvoidSection } from './avoid-section'
import { LockedCard } from './locked-card'
import { TopHabitRow } from './progress-window'
import { GuidedProgressFrame, GuidedWindowLoading, ProgressOrbitFrame, WindowFigureGrid, WindowFrame } from './progress-window-skeleton'

const LINE_FADE = { duration: motionDurations.micro / 1000 }

function useLineFade(line: string | null, reducedMotion: boolean) {
  const lineRef = useRef<HTMLParagraphElement>(null)
  const shownLine = useRef(line)
  useEffect(() => {
    if (shownLine.current === line) return undefined
    shownLine.current = line
    if (reducedMotion || !lineRef.current) return undefined
    const fade = animate(lineRef.current, { opacity: [0, 1] }, LINE_FADE)
    return () => fade.stop()
  }, [line, reducedMotion])
  return lineRef
}

function ProgressOrbitGroup({ line, mascotRef, lookAt, action }: Readonly<{
  line: string | null
  mascotRef: RefObject<HTMLSpanElement | null>
  lookAt: OrbitLookTarget | null
  action?: ReactNode
}>) {
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const lineRef = useLineFade(line, reducedMotion)
  return (
    <ProgressOrbitFrame mascotRef={mascotRef} lookAt={lookAt}>
      {line ? <p ref={lineRef} data-progress-orbit-line="" data-line-motion={reducedMotion ? 'still' : 'fade'}
        className="max-w-[592px] text-balance text-base leading-[1.4] text-[var(--fg-2)]">{line}</p> : null}
      {action ? <div data-empty-state-action="">{action}</div> : null}
    </ProgressOrbitFrame>
  )
}

function GuidedWindowFigures({ metrics }: Readonly<{ metrics: RetrospectiveMetrics }>) {
  const t = useTranslations()
  const changed = useChangedProgressFigures(metrics)
  const bestWeekday = getBestRetrospectiveWeekdayKey(metrics.weeklyConsistency)
  return (
    <WindowFigureGrid>
      <StatTile value={`${Math.round(metrics.completionRate)}%`} label={t('progressScreen.window.completionRate')} roll={changed.has('completionRate')} />
      <StatTile value={metrics.activeDays} label={t('progressScreen.window.activeDays')} roll={changed.has('activeDays')} />
      {bestWeekday
        ? <StatTile value={t(`dates.daysAbbreviated.${bestWeekday}`)} label={t('progressScreen.window.bestWeekday')} roll={changed.has('bestWeekday')} />
        : <StatTile state="empty" emptyLabel={t('progressScreen.window.bestWeekdayEmpty')} label={t('progressScreen.window.bestWeekday')} />}
    </WindowFigureGrid>
  )
}

function GuidedWindowSection({ status, retrospective, chartRef, onSelectPoint }: Readonly<{
  status: ProgressWindowStatus
  retrospective: ReturnType<typeof useProgressRetrospective>
  chartRef: RefObject<HTMLDivElement | null>
  onSelectPoint: (point: BarChartPoint, bar: HTMLElement, source: BarChartSelectionSource) => void
}>) {
  const t = useTranslations()
  const locale = useLocale()
  const title = t('progressScreen.sections.windowQuestion')
  if (status === 'empty' || status === 'quiet') return null
  if (status === 'locked') return <WindowFrame title={title}><LockedCard title={t('progressScreen.window.lockedTitle')} body={t('progressScreen.window.lockedBody')} action={t('progressScreen.window.lockedAction')} /></WindowFrame>
  if (status === 'loading') return <GuidedWindowLoading />
  if (status === 'error') {
    return (
      <WindowFrame title={title}>
        <ErrorState message={t('progressScreen.error')} action={<IconButton label={t('progressScreen.retry')} onClick={() => void retrospective.refetch()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} />
      </WindowFrame>
    )
  }
  const metrics = retrospective.data!.metrics
  const points = metrics.completionSeries ? mapCompletionSeries(metrics.completionSeries, locale) : []
  return (
    <WindowFrame title={title}>
      {points.some((point) => point.scheduled > 0) ? <div ref={chartRef}><BarChart points={points} label={t('progressScreen.window.chartLabel')} onSelectPoint={onSelectPoint} /></div> : null}
      <GuidedWindowFigures metrics={metrics} />
      <TopHabitRow habit={metrics.topHabits[0]} />
      <ActionRow><ShareCardEntryButton variant="button" /></ActionRow>
    </WindowFrame>
  )
}

function useBarSelection(chartRef: RefObject<HTMLDivElement | null>) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const { mascotRef, lookAt, lookTowards, lookAway } = useOrbitLook()
  const pressedDate = useRef<string | null>(null)
  const select = (point: BarChartPoint, bar: HTMLElement, source: BarChartSelectionSource) => {
    const pressedAgain = source === 'press' && point.startDate === selectedDate && point.startDate === pressedDate.current
    pressedDate.current = source === 'press' ? point.startDate : null
    if (pressedAgain) {
      setSelectedDate(null)
      lookAway()
      return
    }
    setSelectedDate(point.startDate)
    lookTowards(bar)
  }
  useEffect(() => {
    if (selectedDate === null) return undefined
    const clearOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && chartRef.current?.contains(event.target)) return
      setSelectedDate(null)
      lookAway()
    }
    document.addEventListener('pointerdown', clearOutside)
    return () => document.removeEventListener('pointerdown', clearOutside)
  }, [selectedDate, chartRef, lookAway])
  return { selectedDate, select, mascotRef, lookAt }
}

/** The Progresso root under `orbit_guided_flows`: Orbit answers "am I moving", then the person asks the next thing. */
export function GuidedProgressOverview() {
  const t = useTranslations()
  const locale = useLocale()
  const isDesktop = useIsDesktop()
  const rowsHeadingId = useId()
  const chartRef = useRef<HTMLDivElement>(null)
  const retrospective = useProgressRetrospective()
  const status = resolveProgressWindowStatus(retrospective)
  const { selectedDate, select, mascotRef, lookAt } = useBarSelection(chartRef)
  const line = resolveProgressOrbitLine(status, retrospective.data?.metrics, selectedDate, locale)
  const actionKey = status === 'empty' ? 'progressScreen.window.emptyAction' : status === 'quiet' ? 'progressScreen.window.quietAction' : null
  const orbitAction = actionKey ? <PillLink href="/" variant={isDesktop ? 'secondary' : 'primary'} size="sm">{t(actionKey)}</PillLink> : undefined
  return (
    <GuidedProgressFrame>
      <ProgressOrbitGroup line={line ? t(line.key, line.values) : null} mascotRef={mascotRef} lookAt={lookAt} action={orbitAction} />
      <GuidedWindowSection status={status} retrospective={retrospective} chartRef={chartRef} onSelectPoint={select} />
      <AvoidSection />
      <section aria-labelledby={rowsHeadingId} className="flex flex-col gap-section-title-gap">
        <h2 id={rowsHeadingId} className="text-[20px] font-medium text-[var(--fg-1)]">{t('progressScreen.sectionsQuestion')}</h2>
        <SettingsGroup>
          {PROGRESS_SUBMENUS.map((entry) => <ListRow key={entry.id} placement="column" textMode="label" icon={entry.icon} title={t(entry.labelKey)} description={entry.descriptionKey ? t(entry.descriptionKey) : undefined} href={entry.route} />)}
        </SettingsGroup>
      </section>
    </GuidedProgressFrame>
  )
}
