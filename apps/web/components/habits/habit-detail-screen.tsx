'use client'

import { RepeatReminderDetail } from './repeat-reminder-detail'

import { IconButton } from '@/components/ui/icon-button'

import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { CapacityNotice } from '@/components/ui/capacity-notice'

import { computeHabitRowNextDueHint, getHabitTypeLabelKey, getHabitRowTypeLabelKey, splitDescriptionLinks, STAT_VALUE_SIZER } from '@orbit/shared/utils'

import { DescriptionCopyButton } from './description-copy-button'

import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'

import { INTERACTION_FILL_CLEARANCE, MONTH_GRID_TARGET_MIN, SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { ActionRow } from '@/components/ui/action-row'

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { addMonths, startOfMonth } from 'date-fns'
import {
  buildHabitDetailHeaderSummary,
  isHabitDetailCompletionDisabled,
  buildHabitDetailReminderRows,
  buildHabitDetailChildDateModel,
  buildHabitHistoryMonth,
  buildHabitStripModel,
  buildRescheduleProposalLabels,
  buildRescheduleUpdateRequest,
  capitalizeFirstLetter,
  canNavigateHabitHistoryBack,
  canNavigateHabitHistoryForward,
  computeHabitDayProgress,
  computeHabitFrequencyLabel,
  formatLocaleDate,
  getHabitDisplayStartDate,
  formatWeekdayLabels,
  formatAPIDateInTimeZone,
  extractBackendErrorCode,
  getAvailableHabitDetailScopedChild,
  getHabitDetailChildCompletionReason,
  getHabitDetailChildUnavailableReasonKey,
  getHabitLogDateDecision,
  getTodayBoundary,
  needsHabitDetailListFallback,
  hasAuthoritativeHabitRelationshipState,
  hasHabitScheduleOnDate,
  isHabitHistoryMonthLoaded,
  isHabitCompletedOnDate,
  isHabitSlipping,
  mergeHabitDetailWithScopedHabit,
  resolveDetailCleanDays,
  normalizeDrillDetailChild,
  parseAPIDate,
  shouldShowHabitMetrics,
} from '@orbit/shared/utils'
import type { ChecklistItem, HabitDetail, HabitMetrics, NormalizedHabit, RescheduleSuggestion } from '@orbit/shared/types/habit'
import { getHabitDaysWithoutLog, HABIT_SLIPPING_RATE_LIMIT } from '@orbit/shared/utils/habit-detail-flow'
import { ShellHeader } from '@/components/shell/shell-header'
import { AppBar } from '@/components/ui/app-bar'
import { Badge } from '@/components/ui/badge'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { ChecklistCompletePrompt, LogDatePrompt } from '@/components/habits/habit-detail-prompts'
import { HabitDetailLoadError } from '@/components/habits/habit-detail-load-error'
import { DayCell } from '@/components/dates/day-cell'
import { DayColumnContent } from '@/components/dates/day-column-content'
import { DayStrip } from '@/components/dates/day-strip'
import { ListRow } from '@/components/ui/list-row'
import { HabitDetailOrbitLine, HabitDetailReviewRow } from '@/components/habits/habit-detail-orbit-line'
import { HabitDetailResultDialog, HabitDetailUnavailable, useHabitDetailResult } from '@/components/habits/habit-detail-result'
import { MonthGrid } from '@/components/dates/month-grid'
import { PillButton, PillLink } from '@/components/ui/pill-button'
import { Proposed } from '@/components/ui/proposed'
import { Skeleton } from '@/components/ui/skeleton'
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2, RefreshCw } from '@/components/ui/icons'
import { DateRow } from '@/components/ui/date-row'
import { CreateHabitModal } from './create-habit-modal'
import { HabitDetailFields } from './habit-detail-fields'
import { EditHabitModal } from './edit-habit-modal'
import { HabitChecklist } from './habit-checklist'
import { HabitLogButton } from './habit-log-button'
import { HabitRow } from './habit-row'
import { useHabitDetail, useHabitLogs, useHabitMetrics, useHabits } from '@/hooks/use-habit-queries'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useProfile } from '@/hooks/use-profile'
import { useAppToast } from '@/hooks/use-app-toast'
import { useRescheduleSuggestion } from '@/hooks/use-reschedule-suggestion'
import { useFlag } from '@/hooks/use-flag'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useAccountGeneration, useAccountScopedState, useResetOnAccountChange } from '@/hooks/use-session-reset'
import { useOffline } from '@/hooks/use-offline'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useToday } from '@/app/(app)/today-provider'
import { useDocumentTitle } from '@/hooks/use-document-title'

type ConfirmAction = 'delete' | 'log' | 'delete-child' | null

function useSubHabitRefusal(isOnline: boolean) {
  const [visible, setVisible] = useAccountScopedState(false)
  useEffect(() => { if (isOnline) setVisible(false) }, [isOnline, setVisible])
  return { showCreateRefusal: visible && !isOnline, refuseSubHabitCreation: () => setVisible(true) }
}

function requestSubHabitCreation({ isOnline, onRefuse, onCreate }: Readonly<{
  isOnline: boolean
  onRefuse: () => void
  onCreate: () => void
}>) {
  if (!isOnline) { onRefuse(); return }
  onCreate()
}

interface HabitDetailScreenProps {
  habitId: string
  date?: string | null
  fromToday?: boolean
  parentId?: string | null
}

const HabitHeadingFocusContext = createContext<RefObject<boolean> | null>(null)

function SectionTitle({ children }: Readonly<{ children: string }>) {
  return <h2 className="truncate text-sm font-medium text-[var(--fg-1)]">{children}</h2>
}

function Surface({ children }: Readonly<{ children: React.ReactNode }>) {
  return <section className="flex flex-col gap-2">{children}</section>
}

function CompletionBoundaryReason({ disabled, reason }: Readonly<{ disabled: boolean; reason?: string }>) {
  if (!disabled || !reason) return null
  return <p className="px-4 pb-4 text-sm text-[var(--fg-2)] sm:px-0">{reason}</p>
}

function LogDateError({ visible }: Readonly<{ visible: boolean }>) {
  const t = useTranslations()
  return <div role="status" aria-live="polite">{visible ? <p className="px-4 pb-4 text-sm text-[var(--status-bad-text)] sm:px-0">{t('habits.detail.logDateUnavailable')}</p> : null}</div>
}

function DayHabitsStatus({ reasonKey, onRetry }: Readonly<{ reasonKey: ReturnType<typeof getHabitDetailChildUnavailableReasonKey>; onRetry: () => void }>) {
  const t = useTranslations()
  if (reasonKey === 'calendar.dayCell.notScheduled') return null
  if (reasonKey === 'habits.detail.dayHabitsLoading') return <div data-day-habits-skeleton="" className="py-3"><span className="block h-5 w-1/2"><Skeleton variant="fill" label={t(reasonKey)} /></span></div>
  return <div className="flex flex-wrap items-center gap-3 py-3"><p className="text-sm text-[var(--fg-2)]">{t(reasonKey)}</p><IconButton label={t('habits.detail.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></div>
}

function UnscheduledChildReason({ reason, notScheduledReason }: Readonly<{ reason?: string; notScheduledReason: string }>) {
  if (reason !== notScheduledReason) return null
  return <div style={{ paddingTop: SPACING.s4 + INTERACTION_FILL_CLEARANCE }}><p className="pb-2 text-right text-sm text-[var(--fg-2)]">{reason}</p></div>
}

function completionReasonForBoundary(boundary: ReturnType<typeof getTodayBoundary>, t: ReturnType<typeof useTranslations>): string | undefined {
  if (boundary === 'read-only') return t('habits.todayBoundary.readOnly')
  if (boundary === 'future') return t('habits.todayBoundary.future')
  return undefined
}

function inheritedGeneralLock(habit: NormalizedHabit): boolean | null {
  return habit.parentId ? habit.isGeneral : null
}

function HabitDueDate({ habit, language }: Readonly<{ habit: NormalizedHabit; language: string }>) {
  const t = useTranslations()
  if (getHabitTypeLabelKey(habit) !== 'habits.form.typeTask' || !habit.dueDate) return null
  return <DateRow label={t('habits.form.taskDate')} value={formatLocaleDate(parseAPIDate(habit.dueDate), language, { dateStyle: 'medium' })} />
}

function HabitDescription({ description }: Readonly<{ description: string }>) {
  const t = useTranslations('habits.form')
  return <section data-habit-detail-description="" className="flex flex-col gap-2 pt-3">
    <h2 className="text-sm font-medium text-[var(--fg-2)]">{t('description')}</h2>
    <p id="habit-description" className="max-w-prose select-text whitespace-pre-wrap [overflow-wrap:anywhere] text-base leading-[1.55] text-[var(--fg-2)]">{splitDescriptionLinks(description).map(({ text, href, offset }) => href ? <a key={offset} href={href} target="_blank" rel="noopener noreferrer" className="text-[var(--fg-1)] underline decoration-from-font underline-offset-2 transition-colors [transition-duration:var(--dur-hover)] hover:text-[var(--fg-2)]">{text}</a> : text)}</p>
    <DescriptionCopyButton key={description} description={description} />
  </section>
}

function HabitHeader({ habit, cleanDays, completed, logged, overdue, progress, summary, onEdit, onLog, completionDisabled, completionReason }: Readonly<{
  habit: NormalizedHabit
  cleanDays: number | null
  completed: boolean
  logged: boolean
  overdue: boolean
  progress?: number
  summary: string
  onEdit: () => void
  onLog: () => void
  completionDisabled: boolean
  completionReason?: string
}>) {
  const typeTranslation = useTranslations()
  const t = useTranslations('habits.detail')
  const headingRef = useRef<HTMLHeadingElement>(null)
  const pendingHeadingFocusRef = useContext(HabitHeadingFocusContext)
  useLayoutEffect(() => {
    const focusedHeader = document.activeElement?.matches('[data-shell-header] h1')
    if (focusedHeader || pendingHeadingFocusRef?.current) {
      if (pendingHeadingFocusRef) pendingHeadingFocusRef.current = false
      headingRef.current?.focus({ preventScroll: true })
    }
  }, [habit.id, pendingHeadingFocusRef])
  return (
    <header className="pt-2">
      <div data-habit-detail-header-row="" className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          {habit.emoji ? <div data-habit-detail-emoji="" aria-hidden="true" className="flex size-[76px] items-center justify-center rounded-[12px] bg-[var(--bg-well)] text-[34px]">{habit.emoji}</div> : null}
          <div className="flex-1" />
          <PillButton variant="ghost" size="sm" iconOnly minimumHeight={TOUCH_TARGET_MIN} label={typeTranslation(getHabitTypeLabelKey(habit) === 'habits.form.typeTask' ? 'habits.editTask' : 'habits.editHabit')} onClick={onEdit}><Pencil size={20} /></PillButton>
          <HabitLogButton label={logged ? t('unlog', { title: habit.title }) : t('log', { title: habit.title })} completed={completed} logged={logged} status={overdue ? 'overdue' : 'empty'} progress={progress} onPress={onLog} disabled={completionDisabled} disabledReason={completionReason} />
        </div>
        <div className="flex min-w-0 w-full flex-col gap-2">
          <h1 aria-label={habit.title} ref={headingRef} tabIndex={-1} className="orbit-focus-inset min-w-0 max-w-full font-display text-[22px] font-medium leading-[1.4] tracking-[-0.02em] sm:text-[28px] text-[var(--fg-1)]"><PersonalText unclamped>{habit.title}</PersonalText></h1>
          <p data-habit-detail-type="" className="font-mono text-xs leading-[1.4] text-[var(--fg-3)]">{typeTranslation(getHabitRowTypeLabelKey(habit))}</p>
          {cleanDays === null ? null : <p data-habit-detail-clean-days="" className="font-display text-[20px] font-medium tabular-nums text-[var(--fg-1)]">{typeTranslation('habits.cleanDays', { count: cleanDays })}</p>}
          {summary ? <p className="truncate font-mono text-xs tabular-nums text-[var(--fg-3)]">{summary}</p> : null}
        </div>
      </div>
      {habit.tags.length > 0 ? <div data-habit-detail-tags="" className="pt-3"><div className="flex flex-wrap gap-2">{habit.tags.map((tag) => <div key={tag.id} className="min-w-0 max-w-full rounded-[8px] border border-[var(--hairline-strong)]"><PersonalTextDetails lines={1} typography={{ role: 'meta', weight: 500, tone: 'fg2' }}>{tag.name}</PersonalTextDetails></div>)}</div></div> : null}
      {habit.description ? <HabitDescription key={`${habit.id}:${habit.description}`} description={habit.description} /> : null}
    </header>
  )
}

function HistoryLoading() {
  const t = useTranslations()
  const locale = useLocale()
  return <MonthGrid weekdayLabels={formatWeekdayLabels(locale, 1)} gap={4} loadingLabel={t('habits.detail.loading')}>
    {Array.from({ length: 42 }, (_, index) => <div key={index} className="flex justify-center" style={{ width: '100%', minHeight: MONTH_GRID_TARGET_MIN }}><DayColumnContent><span style={{ width: 34, flexShrink: 0 }}><Skeleton variant="grid" circular rows={1} cols={1} cell={34} gap={0} grouped /></span></DayColumnContent></div>)}
  </MonthGrid>
}

function HistorySection({ habit, logs, today, locale, weekStartsOn }: Readonly<{
  habit: NormalizedHabit
  logs: ReturnType<typeof useHabitLogs>['data']
  today: Date
  locale: string
  weekStartsOn: 0 | 1
}>) {
  const t = useTranslations('habits.detail')
  const [month, setMonth] = useState(startOfMonth(today))
  const { displayClock } = useTimeFormat()
  const monthLoaded = isHabitHistoryMonthLoaded(month, today)
  const days = buildHabitHistoryMonth(habit, monthLoaded ? logs ?? [] : [], month, today, weekStartsOn)
  const monthLabel = formatLocaleDate(month, locale, { month: 'long', year: 'numeric' })
  const weekdayLabels = formatWeekdayLabels(locale, weekStartsOn)
  const words = { none: t('missedWord'), partial: t('missedWord'), full: t('doneWord'), notScheduled: t('notScheduledWord'), of: t('ofWord'), today: t('todayWord'), readOnly: t('readOnlyWord') }
  const changeMonth = (offset: number) => {
    setMonth((value) => addMonths(value, offset))
  }
  return (
    <Surface>
      <div className="flex flex-col gap-2">
        <SectionTitle>{t('history')}</SectionTitle>
        <div className="flex items-center gap-2"><ActionRow>
          <PillButton variant="ghost" size="sm" iconOnly label={t('previousMonth')} disabled={!canNavigateHabitHistoryBack(month, habit.createdAtUtc)} onClick={() => changeMonth(-1)}><ChevronLeft size={20} /></PillButton>
          <p className="min-w-0 flex-1 text-center font-mono text-xs tabular-nums text-[var(--fg-3)]">{capitalizeFirstLetter(monthLabel)}</p>
          <PillButton variant="ghost" size="sm" iconOnly label={t('nextMonth')} disabled={!canNavigateHabitHistoryForward(month, today)} onClick={() => changeMonth(1)}><ChevronRight size={20} /></PillButton>
        </ActionRow></div>
      </div>
      <div><MonthGrid weekdayLabels={weekdayLabels} label={t('calendarLabel', { month: monthLabel })} gap={4}>
        {days.map((day) => {
          const dateLabel = formatLocaleDate(day.date, locale, { dateStyle: 'full' })
          const label = day.loggedAt
            ? t('loggedAt', {
                date: dateLabel,
                time: displayClock(day.loggedAt),
              })
            : dateLabel
          if (day.outcome === 'future' || day.outcome === 'unavailable') {
            const outcomeWord = day.outcome === 'future' ? t('futureWord') : t('unavailableWord')
            return (
              <span
                key={day.dateStr}
                role="img"
                aria-hidden={day.outsideMonth || undefined}
                aria-label={day.outsideMonth ? undefined : `${label}, ${outcomeWord}, ${t('readOnlyWord')}`}
                className="inline-flex min-h-[var(--month-grid-touch-min)] w-full items-center justify-center font-[var(--font-mono)] text-sm tabular-nums text-[var(--fg-3)]"
                style={{ opacity: day.outsideMonth ? 0 : 1 }}
              >
                <DayColumnContent><span data-day-history-numeral="" className="inline-flex size-[34px] shrink-0 items-center justify-center">{day.day}</span></DayColumnContent>
              </span>
            )
          }
          return <DayCell key={day.dateStr} day={day.day} done={day.outcome === 'full' ? 1 : 0} scheduled={day.outcome === 'not-scheduled' ? 0 : 1} outsideMonth={day.outsideMonth} today={day.today} label={label} words={words} habitHistory />
        })}
      </MonthGrid></div>
    </Surface>
  )
}

function ReminderReadout({ habit }: Readonly<{ habit: NormalizedHabit }>) {
  const t = useTranslations()
  const { displayTime } = useTimeFormat()
  const rows = buildHabitDetailReminderRows(habit, t)
  if (!rows.length) return null
  return <section data-habit-detail-reminders="" className="flex flex-col gap-1"><p className="text-sm font-medium text-[var(--fg-2)]">{t('habits.detail.reminders')}</p>{rows.map((row) => <div key={row.key} className="flex min-h-8 items-center gap-2"><p className="font-mono text-sm tabular-nums text-[var(--fg-1)]">{displayTime(row.time)}</p><p className="text-sm text-[var(--fg-3)]">{row.label}</p></div>)}</section>
}

function disclosureLabel(open: boolean) {
  return open ? 'habits.detail.fewerDetails' : 'habits.detail.moreDetails'
}

function MetricsSection({ visible, loading, error, metrics, isBadHabit, cleanDays }: Readonly<{ visible: boolean; loading: boolean; error: boolean; metrics: ReturnType<typeof useHabitMetrics>['data']; isBadHabit: boolean; cleanDays: number | null }>) {
  const t = useTranslations('habits.detail')
  const common = useTranslations('common')
  if (!visible) return null
  if (!loading && (error || !metrics || (metrics.totalCompletions === 0 && !isBadHabit))) return <p role="status" className="py-4 text-center text-sm text-[var(--fg-3)]">{t('noDataYet')}</p>
  const values = [
    { label: t(isBadHabit ? 'daysFree' : 'currentStreak'), value: String(cleanDays ?? metrics?.currentStreak ?? '') },
    { label: t('longestStreak'), value: String(metrics?.longestStreak ?? '') },
    { label: t('monthlyRate'), value: metrics ? `${Math.round(metrics.monthlyCompletionRate)}%` : '' },
  ]
  return (
    <div data-habit-detail-stat-card="" role={loading ? 'status' : undefined} aria-busy={loading || undefined} aria-label={loading ? common('loading') : undefined} className="rounded-[var(--r-card)] bg-[var(--bg-card)] p-6" style={{ boxShadow: 'inset 0 0 0 1px var(--hairline-ghost)' }}>
      {values.map((item) => (
        <div key={item.label} data-habit-detail-stat-row="" className="flex min-h-12 flex-wrap items-baseline gap-2 py-2">
          <span data-habit-detail-stat-label="" className="min-w-min flex-auto whitespace-normal text-sm leading-5 text-[var(--fg-2)]">{item.label}</span>
          <span className="ms-auto grid max-w-full shrink-0 text-end font-[family-name:var(--font-display)] text-[22px] font-semibold leading-[1.3] text-[var(--fg-1)] tabular-nums">
            <span className="col-start-1 row-start-1 inline-flex items-baseline justify-end">
              <span aria-hidden="true" className="invisible w-0">0</span>
              <span data-habit-detail-stat-value="">{loading ? <span data-habit-detail-stat-skeleton="" className="block h-[22px] w-12 self-center"><Skeleton variant="fill" grouped /></span> : item.value}</span>
            </span>
            <span aria-hidden="true" data-habit-detail-stat-sizer="" className="invisible col-start-1 row-start-1">{STAT_VALUE_SIZER}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

function useHabitRescue({ habitId, isBadHabit, slipping, overdue, hasProAccess, locale }: Readonly<{ habitId: string; isBadHabit: boolean; slipping: boolean; overdue: boolean; hasProAccess: boolean; locale: string }>) {
  const eligible = !isBadHabit && slipping && overdue
  const query = useRescheduleSuggestion({ habitId, locale, enabled: eligible && hasProAccess })
  return { query, open: eligible && extractBackendErrorCode(query.error) !== 'HABIT_NOT_OVERDUE' }
}

function SlippingLine({ visible, metrics, createdAtUtc, today, timeZone }: Readonly<{ visible: boolean; metrics: HabitMetrics | undefined; createdAtUtc: string; today: Date; timeZone: string | null | undefined }>) {
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
  if (!visible || (!guided && !metrics)) return null
  const text = guided || !metrics
    ? t('habits.detail.orbit.slippingLine')
    : t('habits.detail.slippingLine', { days: getHabitDaysWithoutLog(metrics, createdAtUtc, today, timeZone), streak: metrics.currentStreak, limit: HABIT_SLIPPING_RATE_LIMIT })
  return <p className="text-pretty text-sm leading-[1.55] text-[var(--fg-2)]">{text}</p>
}

const rescueCardClass = 'flex flex-col gap-3 rounded-[var(--r-card)] bg-[var(--bg-card)] p-6 shadow-[inset_0_0_0_1px_var(--hairline-ghost)]'

function renderRescueProposalValues(suggestion: RescheduleSuggestion, labels: ReturnType<typeof buildRescheduleProposalLabels>, finePrint: string) {
  return <>
          <div className="flex flex-col gap-1">
            <p data-testid="rescue-proposed-schedule" className="font-[var(--font-display)] text-[20px] font-medium tabular-nums">{labels.dateLabel}{labels.timeLabel ? ` · ${labels.timeLabel}` : ''}</p>
            {labels.scheduleLabel ? <p className="text-sm text-[var(--fg-2)]">{labels.scheduleLabel}</p> : null}
          </div>
          <p className="text-sm leading-[1.55] text-[var(--fg-2)]">{suggestion.rationale}</p>
          <p className="text-xs text-[var(--fg-3)]">{finePrint}</p>
  </>
}

function RescheduleBlock({ habit, rescue: { query, open }, hasProAccess, locale, today, scheduleEditing, returnFocus, onAccepted }: Readonly<{ habit: NormalizedHabit; rescue: ReturnType<typeof useHabitRescue>; hasProAccess: boolean; locale: string; today: Date; scheduleEditing: boolean; returnFocus: () => void; onAccepted: (dateLabel: string) => void }>) {
  const t = useTranslations()
  const { showError } = useAppToast()
  const { displayTime } = useTimeFormat()
  const updateHabit = useUpdateHabit()
  const wideDesktop = useIsWideDesktop()
  const actionVariant = scheduleEditing ? 'ghost' : wideDesktop ? 'secondary' : 'primary'
  const [dismissed, setDismissed] = useAccountScopedState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const accountGeneration = useAccountGeneration()
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const isCurrentVisit = () => mounted.current && getAccountGeneration() === accountGeneration
  if (!open || dismissed) return null
  const close = () => {
    if (!isCurrentVisit()) return
    const focusInCard = cardRef.current?.contains(document.activeElement) ?? false
    setDismissed(true)
    if (focusInCard) returnFocus()
  }
  const notNow = <PillButton variant="ghost" size="sm" disabled={updateHabit.isPending} onClick={close}>{t('habits.reschedule.dismiss')}</PillButton>
  if (!hasProAccess) {
    return (
      <div ref={cardRef} className={rescueCardClass}>
        <div className="flex items-center gap-2"><Badge>{t('habits.detail.proGate')}</Badge></div>
        <p className="text-sm leading-[1.55] text-[var(--fg-2)]">{t('habits.reschedule.freePrompt')}</p>
        <div className="flex flex-wrap gap-2"><ActionRow>
          {notNow}
          <PillLink variant={actionVariant} size="sm" href="/upgrade">{t('habits.reschedule.upgrade')}</PillLink>
        </ActionRow></div>
      </div>
    )
  }
  const accept = async (suggestion: RescheduleSuggestion) => {
    try {
      await updateHabit.mutateAsync({ habitId: habit.id, data: buildRescheduleUpdateRequest(habit, suggestion) })
      onAccepted(buildRescheduleProposalLabels(suggestion, { locale, today, translate: t, formatTime: displayTime }).dateLabel)
      close()
    } catch {
      if (isCurrentVisit()) showError(t('habits.detail.rescheduleWriteError'))
    }
  }
  const suggestion = query.error ? null : query.suggestion
  return (
    <Proposed proposed scope="block" label={t('habits.form.proposedByAstra')}>
      <div ref={cardRef} className={rescueCardClass}>
        <div role="status" className="flex flex-col gap-3">{suggestion ? renderRescueProposalValues(suggestion, buildRescheduleProposalLabels(suggestion, { locale, today, translate: t, formatTime: displayTime }), t('habits.detail.rescheduleFinePrint')) : <RescueWait query={query} />}</div>
        <div className="flex flex-wrap gap-2"><ActionRow>
          {notNow}
          {suggestion ? <PillButton variant={actionVariant} size="sm" loading={updateHabit.isPending} onClick={() => void accept(suggestion)}>{t('habits.detail.rescheduleAccept')}</PillButton> : query.error ? <PillButton leadingIcon={<OrbitMascot size={16} reading={query.isFetching} />} loading={query.isFetching} loadingFace="icon" variant="ghost" size="sm" onClick={() => void query.refetch()}>{t('habits.reschedule.suggestDate')}</PillButton> : null}
        </ActionRow></div>
      </div>
    </Proposed>
  )
}

function RescueWait({ query }: Readonly<{ query: Pick<ReturnType<typeof useRescheduleSuggestion>, 'error' | 'isPaused' | 'isFetching'> }>) {
  const t = useTranslations()
  const lineHoldsOrbit = useFlag('orbit_guided_flows')
  if (query.error) return <p className="text-sm text-[var(--fg-3)]">{t('habits.detail.rescheduleError')}</p>
  if (query.isPaused) return <CapacityNotice message={t('shell.composer.offline.reason')} mascotState={lineHoldsOrbit ? undefined : 'descansando'} />
  if (!query.isFetching) return null
  return <div data-testid="rescue-loading-skeleton" className="flex flex-col gap-3">
    {lineHoldsOrbit ? null : <span className="flex self-start"><OrbitMascot size={48} state="pensando" /></span>}
    <div className="flex flex-col gap-2"><Skeleton variant="habit-row" label={t('habits.reschedule.loading')} /><Skeleton variant="habit-row" grouped /></div>
  </div>
}

function HabitDetailNavigation({ parentId, onBack, titleIsHeading = false }: Readonly<{ parentId?: string | null; onBack: () => void; titleIsHeading?: boolean }>) {
  const t = useTranslations()
  const pendingHeadingFocusRef = useContext(HabitHeadingFocusContext)
  const titleRef = useCallback((heading: HTMLHeadingElement | null) => {
    if (!heading) return
    if (pendingHeadingFocusRef?.current) {
      pendingHeadingFocusRef.current = false
      heading.focus({ preventScroll: true })
    }
    return () => {
      if (pendingHeadingFocusRef && document.activeElement === heading) pendingHeadingFocusRef.current = true
    }
  }, [pendingHeadingFocusRef])
  return <AppBar title={t('habits.detail.screenTitle')} titleRef={titleRef} titleIsHeading={titleIsHeading} onBack={onBack}
    backLabel={t(parentId ? 'common.backToParentHabit' : 'common.backToToday')} />
}

function HabitDetailFrame({ header, children }: Readonly<{ header: React.ReactNode; children: React.ReactNode }>) {
  return <>
    <ShellHeader><div className="mx-auto w-full max-w-[652px]">{header}</div></ShellHeader>
    <div data-habit-detail-content="" className="mx-auto w-full max-w-[652px] px-4 flex min-h-full flex-col gap-6 pt-6">{children}</div>
  </>
}

export function HabitDetailScreen(props: Readonly<HabitDetailScreenProps>) {
  const pendingHeadingFocusRef = useRef(false)
  return <HabitHeadingFocusContext value={pendingHeadingFocusRef}><HabitDetailProfile {...props} /></HabitHeadingFocusContext>
}

function HabitDetailProfile({ habitId, date, fromToday = false, parentId }: Readonly<HabitDetailScreenProps>) {
  const t = useTranslations()
  const router = useRouter()
  const { profile, isError, refetch } = useProfile()
  useDocumentTitle(profile ? null : t('habits.detail.screenTitle'), habitId)
  if (!profile) {
    return <HabitDetailFrame header={<HabitDetailNavigation parentId={parentId} titleIsHeading onBack={() => {
      if (parentId || fromToday) router.back()
      else router.push(date ? `/?date=${date}` : '/')
    }} />}>
      {isError
        ? <HabitDetailLoadError message={t('common.error')} retryLabel={t('habits.detail.retry')} onRetry={() => void refetch()} />
        : <div role="status" aria-busy="true" aria-label={t('profile.loading')} className="flex flex-col gap-4">
            <Skeleton variant="habit-row" grouped />
            <Skeleton variant="stat-tile" grouped />
            <HistoryLoading />
          </div>}
    </HabitDetailFrame>
  }
  return <HabitDetailContent habitId={habitId} date={date} fromToday={fromToday} parentId={parentId} profile={profile} />
}

function HabitDetailContent({ habitId, date, fromToday = false, parentId, profile }: Readonly<HabitDetailScreenProps & { profile: NonNullable<ReturnType<typeof useProfile>['profile']> }>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const locale = useLocale()
  const { displayTime } = useTimeFormat()
  const router = useRouter()
  const todayStr = useToday(profile.timeZone)
  const today = useMemo(() => parseAPIDate(todayStr), [todayStr])
  const dateStr = date ?? todayStr
  const detailQuery = useHabitDetail(habitId)
  const logsQuery = useHabitLogs(habitId)
  const metricsQuery = useHabitMetrics(habitId)
  const habitsQuery = useHabits({
    dateFrom: dateStr,
    dateTo: dateStr,
    includeOverdue: dateStr === todayStr,
    includeGeneral: true,
  }, undefined, { completeDay: true })
  const todayHabitsQuery = useHabits({
    dateFrom: todayStr,
    dateTo: todayStr,
    includeOverdue: true,
    includeGeneral: true,
  }, undefined, { completeDay: true })
  const cachedHabitsQuery = useHabits({}, undefined, { enabled: needsHabitDetailListFallback(detailQuery.data, todayHabitsQuery.data?.habitsById) })
  const logHabit = useLogHabit()
  const updateChecklist = useUpdateChecklist()
  const deleteHabit = useDeleteHabit()
  const { showError } = useAppToast()
  const [editOpen, setEditOpen] = useAccountScopedState(false)
  const [detailsOpen, setDetailsOpen] = useAccountScopedState(false)
  const [createOpen, setCreateOpen] = useAccountScopedState(false)
  const { showCreateRefusal, refuseSubHabitCreation } = useSubHabitRefusal(isOnline)
  const [confirm, setConfirm] = useAccountScopedState<ConfirmAction>(null)
  const resultHost = useHabitDetailResult(() => router.push(`/?date=${dateStr}`))
  const [pendingDateLog, setPendingDateLog] = useAccountScopedState<{ habitId: string; intent: 'log' | 'unlog'; date: string; name: string; permanent: boolean } | null>(null)
  const [invalidLogDate, setInvalidLogDate] = useAccountScopedState<{ date: string; habitId: string } | null>(null)
  const [childToDelete, setChildToDelete] = useAccountScopedState<string | null>(null)
  const pendingToggleKeysRef = useRef(new Set<string>())
  const stripRef = useRef<HTMLElement>(null)
  useResetOnAccountChange(() => pendingToggleKeysRef.current.clear())

  const habit = useMemo(() => {
    if (!detailQuery.data) return null
    const merged = mergeHabitDetailWithScopedHabit(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), dateStr, habitsQuery.data?.habitsById.get(habitId))
    return parentId ? { ...merged, parentId } : merged
  }, [cachedHabitsQuery.data, detailQuery.data, habitId, dateStr, habitsQuery.data, parentId])
  useDocumentTitle(detailQuery.isLoading ? t('habits.detail.screenTitle') : habit?.title ?? t('habits.detail.screenTitle'), habitId)
  const relationshipControlsAvailable = detailQuery.data ? hasAuthoritativeHabitRelationshipState(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), habitsQuery.data?.habitsById.get(habitId)) : false
  const logs = logsQuery.data ?? []
  const logged = logs.some((entry) => entry.date === dateStr && entry.value > 0)
  const completed = habit ? isHabitCompletedOnDate(habit, logs, dateStr, profile.weekStartDay) : false
  const summary = habit ? computeHabitFrequencyLabel(habit, t) : null
  const strip = habit ? buildHabitStripModel(habit, logs, today, locale, profile.weekStartDay) : null
  const slipping = habit ? isHabitSlipping(habit, metricsQuery.data ?? null, logs, today, profile.timeZone) : false
  const overdue = todayHabitsQuery.data?.habitsById.get(habitId)?.isOverdue === true
  const cleanDays = resolveDetailCleanDays(habit, todayHabitsQuery.data?.habitsById.get(habitId), logs, todayStr)
  const hasProAccess = profile.hasProAccess
  const language = profile.language ?? locale
  const rescue = useHabitRescue({ habitId, isBadHabit: habit?.isBadHabit === true, slipping, overdue, hasProAccess, locale: language })
  const dueTime = displayTime(habit?.dueTime)
  const headerSummary = buildHabitDetailHeaderSummary(summary, habit?.dueTime ?? null, dueTime)
  const boundary = getTodayBoundary(dateStr, todayStr)
  const completionDisabled = isHabitDetailCompletionDisabled(habit, dateStr, todayStr)
  const completionReason = completionReasonForBoundary(boundary, t)

  const goBack = useCallback(() => {
    if (parentId) router.back()
    else if (fromToday) router.back()
    else router.push(`/?date=${dateStr}`)
  }, [dateStr, fromToday, parentId, router])
  const runWrite = useCallback(async (write: () => Promise<unknown>, errorMessage: string, reportError = true): Promise<boolean> => {
    const accountGeneration = getAccountGeneration()
    try {
      await write()
      return getAccountGeneration() === accountGeneration
    } catch {
      if (reportError && getAccountGeneration() === accountGeneration) showError(errorMessage)
      return false
    }
  }, [showError])
  const writeLog = async (targetHabitId: string, intent: 'log' | 'unlog', confirmed = false, onStart?: () => void) => {
    const currentDate = new Date()
    const accountToday = formatAPIDateInTimeZone(currentDate, profile.timeZone)
    const targetHabit = targetHabitId === habitId ? habit
      : habitsQuery.data?.habitsById.get(targetHabitId) ?? cachedHabitsQuery.data?.habitsById.get(targetHabitId)
    const decision = getHabitLogDateDecision(targetHabit, dateStr, accountToday, profile.timeZone, confirmed, intent)
    setInvalidLogDate(null)
    switch (decision) {
      case 'block':
        setInvalidLogDate({ date: dateStr, habitId: targetHabitId })
        return false
      case 'confirm':
      case 'confirm-permanent-unlog':
        setConfirm(null)
        setPendingDateLog({ habitId: targetHabitId, intent, date: dateStr, name: targetHabit?.title ?? habit?.title ?? '', permanent: decision === 'confirm-permanent-unlog' })
        return false
    }
    const toggleKey = `${targetHabitId}:${dateStr}`
    const pendingToggleKeys = pendingToggleKeysRef.current
    if (pendingToggleKeys.has(toggleKey)) return false

    pendingToggleKeys.add(toggleKey)
    onStart?.()
    try {
      return await runWrite(
        () => logHabit.mutateAsync({ habitId: targetHabitId, date: dateStr, intent }),
        t('habits.detail.logError'),
        false,
      )
    } finally {
      pendingToggleKeys.delete(toggleKey)
    }
  }
  const updateItems = (items: ChecklistItem[]) => runWrite(
    () => updateChecklist.mutateAsync({ habitId, items }),
    t('habits.detail.checklistError'),
  )
  const toggleChecklist = async (index: number) => {
    if (!habit) return
    const items = habit.checklistItems.map((item, itemIndex) => itemIndex === index ? { ...item, isChecked: !item.isChecked } : item)
    if (await updateItems(items) && items.length > 0 && items.every((item) => item.isChecked) && !logged && !completionDisabled) setConfirm('log')
  }
  const confirmLog = async () => {
    if (completionDisabled) { setConfirm(null); return }
    await writeLog(habitId, 'log', false, () => setConfirm(null))
  }
  const confirmDelete = async () => {
    if (!await runWrite(() => deleteHabit.mutateAsync(habitId), t('habits.detail.deleteError'))) return
    setConfirm(null)
    resultHost.deleted()
  }
  const confirmChildDelete = async () => {
    if (!childToDelete) return
    if (!await runWrite(() => deleteHabit.mutateAsync(childToDelete), t('habits.detail.deleteError'))) return
    setConfirm(null)
    setChildToDelete(null)
  }
  const openChild = (childId: string) => router.push(`/habits/${childId}?date=${dateStr}&parent=${habitId}${fromToday ? '&from=today' : ''}`)
  const retryFailedQueries = () => {
    if (detailQuery.isError || !detailQuery.data) void detailQuery.refetch()
  }
  const childUnavailableReasonKey = getHabitDetailChildUnavailableReasonKey(
    habitsQuery.isError, habitsQuery.isLoading, !!habitsQuery.data,
  )
  const childUnavailableReason = t(childUnavailableReasonKey)

  function openSubHabitCreation() {
    requestSubHabitCreation({
      isOnline,
      onRefuse: refuseSubHabitCreation,
      onCreate: () => setCreateOpen(true),
    })
  }

  if (detailQuery.isLoading) return <HabitDetailFrame header={<HabitDetailNavigation parentId={parentId} titleIsHeading onBack={goBack} />}><div className="flex flex-col gap-4"><Skeleton variant="habit-row" label={t('habits.detail.loading')} /><Skeleton variant="stat-tile" label={t('habits.detail.loading')} /><HistoryLoading /></div></HabitDetailFrame>
  if (detailQuery.isError || !habit) return <HabitDetailFrame header={<HabitDetailNavigation parentId={parentId} titleIsHeading onBack={goBack} />}><HabitDetailUnavailable result={resultHost.result} habitDeleted={resultHost.habitDeleted} onSeeToday={resultHost.seeToday} onClose={resultHost.close}><HabitDetailLoadError message={t('habits.detail.loadError')} guidedMessage={t('habits.detail.orbit.loadError')} offlineMessage={t('offline.description')} error={detailQuery.error} retryLabel={t('habits.detail.retry')} onRetry={retryFailedQueries} /></HabitDetailUnavailable></HabitDetailFrame>

  const children = (detailQuery.data as HabitDetail).children.map((sourceChild) => {
    const child = normalizeDrillDetailChild(sourceChild, habit.id, dateStr)
    const scopedChild = getAvailableHabitDetailScopedChild(
      habitsQuery.data?.habitsById.get(child.id), habitsQuery.isError, habitsQuery.isLoading,
    )
    const model = buildHabitDetailChildDateModel(child, scopedChild, dateStr, todayStr, sourceChild)
    return {
      ...model,
      nextDueHint: computeHabitRowNextDueHint(model.habit, { selectedDate: dateStr, today: todayStr, hasChildren: false }, t, language),
      completionReason: model.dateStatusKey ? t(model.dateStatusKey) : getHabitDetailChildCompletionReason(scopedChild, completionReason, childUnavailableReason),
      completionStatusUnavailable: scopedChild === undefined || model.dateStatusKey !== undefined,
    }
  })
  const childProgress = computeHabitDayProgress(
    children.filter((child) => !child.completionStatusUnavailable).map((child) => child.habit),
    (child) => hasHabitScheduleOnDate(child, dateStr),
  )
  const headerProgress = childProgress.total > 0
    ? childProgress.done / childProgress.total * 100
    : undefined

  const subHabitCreation = <div className={showCreateRefusal ? 'flex flex-col gap-3' : undefined}><ListRow placement="column" icon={<Plus size={24} />} title={t('habits.detail.addSubHabit')} chevron={false} onClick={openSubHabitCreation} /><div aria-live="polite" aria-atomic="true">{showCreateRefusal ? <OfflineRefusal icon="create" embedded title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}</div></div>

  return (
    <HabitDetailFrame header={<HabitDetailNavigation parentId={parentId} onBack={goBack} />}>
      <div>
        <HabitHeader habit={habit} cleanDays={cleanDays} completed={completed} logged={logged} overdue={habitsQuery.data?.habitsById.get(habitId)?.isOverdue ?? habit.isOverdue} progress={headerProgress} summary={headerSummary} onEdit={() => setEditOpen(true)} onLog={() => { void writeLog(habitId, logged ? 'unlog' : 'log') }} completionDisabled={completionDisabled} completionReason={completionReason} />
        <LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === habitId} />
        <CompletionBoundaryReason disabled={completionDisabled} reason={completionReason} />
        <HabitDueDate habit={habit} language={language} />
      </div>
      <HabitDetailOrbitLine habit={habit} days={strip?.days} thinking={rescue.open && hasProAccess && rescue.query.isLoading} />
      {habit.repeatReminder || habit.nextReminderAtUtc ? <RepeatReminderDetail habit={habit} logs={logs} /> : null}
      <HabitChecklist items={habit.checklistItems} interactive onToggle={(index) => void toggleChecklist(index)} onReset={() => { void updateItems(habit.checklistItems.map((item) => ({ ...item, isChecked: false }))) }} />
      {children.length > 0 ? <Surface>
        <SectionTitle>{t('habits.detail.inside')}</SectionTitle>
        <DayHabitsStatus reasonKey={childUnavailableReasonKey} onRetry={() => { void habitsQuery.refetch() }} />
        <div data-testid="detail-children" aria-busy={habitsQuery.isLoading} className="flex flex-col gap-[12px]">{children.map(({ habit: child, completed: childCompleted, canLog, dateStatusKey, nextDueHint, completionReadOnly, completionReason: childCompletionReason, completionStatusUnavailable }) => <div key={child.id}><HabitRow habit={child} child depth={1} state={childCompleted ? 'done' : 'empty'} meta={[...(nextDueHint ? [{ kind: 'future' as const, label: nextDueHint }] : []), ...(dateStatusKey ? [{ kind: 'date-status' as const, label: t(dateStatusKey) }] : [])]} canLog={canLog} completionReadOnly={completionReadOnly} completionReason={childCompletionReason} completionStatusUnavailable={completionStatusUnavailable} actions={{ onLog: () => { void writeLog(child.id, 'log') }, onUnlog: () => { void writeLog(child.id, 'unlog') }, onDetail: () => openChild(child.id), onDelete: () => { setChildToDelete(child.id); setConfirm('delete-child') } }} /><LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === child.id} /><UnscheduledChildReason reason={dateStatusKey ? undefined : childCompletionReason} notScheduledReason={t('calendar.dayCell.notScheduled')} /></div>)}</div>
        {subHabitCreation}
      </Surface> : subHabitCreation}
      {strip ? <section ref={stripRef} tabIndex={-1} className="habit-detail-strip flex flex-col gap-2" style={{ containerType: 'inline-size' }}><p className="text-xs text-[var(--fg-3)]">{t('habits.detail.lastThirtyDays')}</p><DayStrip scope="habit" days={strip.days} labels={strip.labels} label={t('habits.detail.lastThirtyDays')} size={16} words={{ done: t('habits.detail.doneWord'), missed: t('habits.detail.missedWord'), notScheduled: t('habits.detail.notScheduledWord') }} /><SlippingLine visible={rescue.open} metrics={metricsQuery.data} createdAtUtc={habit.createdAtUtc} today={today} timeZone={profile.timeZone} /></section> : null}
      <RescheduleBlock key={habit.id} habit={habit} rescue={rescue} hasProAccess={hasProAccess} locale={language} today={today} scheduleEditing={editOpen} returnFocus={() => stripRef.current?.focus()} onAccepted={resultHost.rescheduled} />
      <HabitDetailReviewRow habit={habit} />
      <section className="flex flex-col gap-3"><ListRow placement="column" icon={detailsOpen ? 'chevron-down' : 'chevron-right'} title={t(disclosureLabel(detailsOpen))} expanded={detailsOpen} controls="habit-detail-fields" chevron={false} onClick={() => setDetailsOpen((value) => !value)} /><div hidden={!detailsOpen} id="habit-detail-fields" className="flex flex-col gap-6">
      <MetricsSection visible={shouldShowHabitMetrics(habit)} loading={metricsQuery.isLoading} error={metricsQuery.isError} metrics={metricsQuery.data} isBadHabit={habit.isBadHabit} cleanDays={cleanDays} />
      <ReminderReadout habit={habit} />
      <HistorySection habit={habit} logs={logsQuery.data} today={today} locale={language} weekStartsOn={profile.weekStartDay} />
        <HabitDetailFields key={habit.id} habit={habit} summary={summary} />
      </div></section>
      <DateRow label={t('habits.detail.startedOn')} value={formatLocaleDate(getHabitDisplayStartDate(habit), language, { dateStyle: 'medium' })} />
      <ListRow placement="column" icon={<Trash2 size={24} />} title={t('habits.detail.delete')} danger chevron={false} onClick={() => setConfirm('delete')} />
      <EditHabitModal open={editOpen} onOpenChange={setEditOpen} habit={habit} relationshipFieldsLoaded={relationshipControlsAvailable} lockedGeneral={inheritedGeneralLock(habit)} onSaved={async () => { await detailQuery.refetch() }} />
      <CreateHabitModal open={createOpen} onOpenChange={setCreateOpen} initialDate={dateStr} parentHabit={habit} />
      <ChecklistCompletePrompt open={confirm === 'log'} name={habit.title} onCancel={() => setConfirm(null)} onConfirm={() => { void confirmLog() }} />
      <LogDatePrompt pending={pendingDateLog} fallbackName={habit.title} fallbackDate={dateStr} language={language} onCancel={() => setPendingDateLog(null)} onConfirm={() => {
        const pending = pendingDateLog
        setPendingDateLog(null)
        if (pending?.date === dateStr) void writeLog(pending.habitId, pending.intent, true)
      }} />
      <ConfirmSheet open={confirm === 'delete'} title={t('habits.deleteConfirmTitle')} message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')} destructive onCancel={() => setConfirm(null)} onConfirm={() => { void confirmDelete() }} />
      <ConfirmSheet open={confirm === 'delete-child'} title={t('habits.deleteConfirmTitle')} message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')} destructive onCancel={() => { setConfirm(null); setChildToDelete(null) }} onConfirm={() => { void confirmChildDelete() }} />
      <HabitDetailResultDialog result={resultHost.result} onSeeToday={resultHost.seeToday} onClose={resultHost.close} />
    </HabitDetailFrame>
  )
}
