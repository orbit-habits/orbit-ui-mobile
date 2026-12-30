'use client'

import { RepeatReminderDetail } from './repeat-reminder-detail'
import styles from './habit-detail-layout.module.css'

import { IconButton } from '@/components/ui/icon-button'
import * as Menu from '@/components/ui/dropdown-menu'
import dynamic from 'next/dynamic'

import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { CapacityNotice } from '@/components/ui/capacity-notice'

import { buildHabitKidMeta, computeHabitDayProgress, computeHabitRowNextDueHint, getHabitTypeLabelKey, hasHabitScheduleOnDate, splitDescriptionLinks, type HabitFlowStepKey, isMissingResourceError, OFFLINE_CHANGE_CODE } from '@orbit/shared/utils'
import { dueTimeInstant } from '@orbit/shared/utils/repeat-reminders'

import { DescriptionCopyButton } from './description-copy-button'

import { PersonalText } from '@/components/ui/personal-text'

import { INTERACTION_FILL_CLEARANCE, SPACING } from '@orbit/shared/theme'
import { ActionRow } from '@/components/ui/action-row'

import { takeDraftResume } from '@/lib/draft-resume'
import { useHeldAccountId } from '@/stores/auth-store'
import { createContext, useCallback, useId, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { addMonths, startOfMonth } from 'date-fns'
import {
  agreeHourArticle,
  buildHabitDetailMenuItems,
  isHabitDetailCompletionDisabled,
  buildHabitDetailChildDateModel,
  resolveHabitDetailDone,
  buildHabitHistoryMonth,
  buildHabitRing,
  habitRecentTurns,
  buildRescheduleProposalLabels,
  buildRescheduleUpdateRequest,
  capitalizeFirstLetter,
  canNavigateHabitHistoryBack,
  canNavigateHabitHistoryForward,
  computeHabitFrequencyLabel,
  formatLocaleDate,
  formatWeekdayLabels,
  formatAPIDateInTimeZone,
  extractBackendErrorCode,
  getAvailableHabitDetailScopedChild,
  getFriendlyErrorMessage,
  getHabitDetailChildCompletionReason,
  getHabitDetailChildUnavailableReasonKey,
  getHabitLogDateDecision,
  getTodayBoundary,
  needsHabitDetailListFallback,
  hasAuthoritativeHabitRelationshipState,
  isHabitHistoryMonthLoaded,
  isHabitSlipping,
  mergeHabitDetailWithScopedHabit,
  resolveDetailCleanDays,
  normalizeDrillDetailChild,
  parseAPIDate,
  habitActivityName,
  shouldShowHabitMetrics,
  titleLineRatio,
} from '@orbit/shared/utils'
import type { ChecklistItem, HabitDetail, NormalizedHabit, RescheduleSuggestion } from '@orbit/shared/types/habit'
import { PageScreen } from '@/components/kit/screens'
import { HabitMark } from '@/components/kit/habit-mark'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar } from '@/components/kit/top-bar'
import { PassedName } from '@/components/kit/passed-name'
import { DayCircle } from '@/components/kit/day-circle'
import { Fact, Facts } from '@/components/kit/facts'
import { Lead } from '@/components/kit/words'
import { sceneObjectOf } from '@orbit/shared/utils/scene-object'
import type { HabitRing as HabitRingModel } from '@orbit/shared/utils/habit-detail-flow'
import { Badge } from '@/components/ui/badge'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { ChecklistCompletePrompt, LogDatePrompt, type PendingDateLog } from '@/components/habits/habit-detail-prompts'
import { useDeclarePageComposerSlot, type PageComposerSlot } from '@/stores/page-composer-slot'
import { ShellChatComposer } from '@/components/chat/chat-composer-provider'
import { HabitDetailLoadError } from '@/components/habits/habit-detail-load-error'
import { DayCell } from '@/components/dates/day-cell'
import { DayColumnContent } from '@/components/dates/day-column-content'
import { ListRow } from '@/components/ui/list-row'
import { HabitDetailOrbitLine, useHabitAsk } from '@/components/habits/habit-detail-orbit-line'
import { HabitDetailResultDialog, useHabitDetailResult } from '@/components/habits/habit-detail-result'
import { MonthGrid } from '@/components/dates/month-grid'
import { PillButton, PillLink } from '@/components/ui/pill-button'
import { Band } from '@/components/kit/band'
import { Skeleton } from '@/components/ui/skeleton'
import { Check, Clock, ChevronLeft, ChevronRight, MoreVertical, Pencil, RefreshCw } from '@/components/ui/icons'
import { Sheet } from '@/components/ui/sheet'
import type { MoveParentIntent } from '@/components/habits/habit-list/move-parent-controller'
import { RescheduleSheet } from './reschedule-sheet'
import { useSkipWithQuestion } from '@/hooks/use-skip-with-question'
import { useDuplicateHabit } from '@/hooks/use-duplicate-habit'
import { CreateHabitModal } from './create-habit-modal'
import { HabitDetailFields } from './habit-detail-fields'
import { LogTimeSheet } from './log-time-sheet'
import { EditHabitModal } from './edit-habit-modal'
import { HabitChecklist } from './habit-checklist'
import { HabitKidRow } from './habit-kid-row'
import { observeResize } from '@/lib/shared-resize-observer'
import { useHabitDetail, useHabitLogs, useHabitMetrics, useHabits } from '@/hooks/use-habit-queries'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useProfile } from '@/hooks/use-profile'
import { useAppToast } from '@/hooks/use-app-toast'
import { useRescheduleSuggestion } from '@/hooks/use-reschedule-suggestion'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useAccountGeneration, useAccountScopedState, useResetOnAccountChange } from '@/hooks/use-session-reset'
import { useOffline } from '@/hooks/use-offline'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useToday } from '@/app/(app)/today-provider'
import { useDocumentTitle } from '@/hooks/use-document-title'
import { ToolPill } from '@/components/kit/tool-pill'

type ConfirmAction = 'delete' | 'log' | 'duplicate' | null

const MoveParentController = dynamic(() => import('./habit-list/move-parent-controller').then((module) => module.MoveParentController))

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
  parentId?: string | null
}

const HabitHeadingFocusContext = createContext<RefObject<boolean> | null>(null)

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
  if (reasonKey === 'habits.detail.dayHabitsLoading') return <div data-day-habits-skeleton="" className="sr-only"><Skeleton variant="fill" label={t(reasonKey)} /></div>
  return <RetryLine words={t(reasonKey)} onRetry={onRetry} />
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
  return <ListRow title={t('habits.form.taskDate')} readOnly value={formatLocaleDate(parseAPIDate(habit.dueDate), language, { dateStyle: 'medium' })} />
}

function HabitDescription({ description }: Readonly<{ description: string }>) {
  const t = useTranslations('habits.form')
  return <section data-habit-detail-description="" className="flex flex-col pt-1">
    <div className="flex min-h-11 items-center justify-between gap-3">
      <h2 className="shrink-0 text-sm font-medium text-[var(--fg-2)]">{t('description')}</h2>
      <DescriptionCopyButton key={description} description={description} />
    </div>
    <p id="habit-description" className="max-w-prose select-text whitespace-pre-wrap [overflow-wrap:anywhere] text-base leading-[1.55] text-[var(--fg-2)]">{splitDescriptionLinks(description).map(({ text, href, offset }) => href ? <a key={offset} href={href} target="_blank" rel="noopener noreferrer" className="text-[var(--fg-1)] underline decoration-from-font underline-offset-2 transition-colors [transition-duration:var(--dur-hover)] hover:text-[var(--fg-2)]">{text}</a> : text)}</p>
  </section>
}

const RING_FIT = '[&_.k-round30]:!size-[var(--habit-scene-size,190px)] min-[390px]:[&_.k-round30]:!size-[var(--habit-scene-size,225px)]'

function HabitRing({ kids, ring, cleanDays, emoji, title, hasObject, wide, onOpen }: Readonly<{ kids: boolean; ring: HabitRingModel | null; cleanDays: number | null; emoji: string | null | undefined; title: string; hasObject: boolean; wide: boolean; onOpen: () => void }>) {
  const t = useTranslations('habits.detail')
  if (kids) return <div data-scene="sky" aria-hidden="true" className={wide ? 'h-[170px]' : 'h-[var(--habit-scene-size,190px)] min-[390px]:h-[var(--habit-scene-size,225px)]'} />
  if (!ring) return null
  const label = t(`ring.${ring.unit}`, { count: ring.count, every: ring.every })
  const centre = cleanDays === null
    ? (hasObject ? null : <span data-habit-detail-mark="" className="absolute inset-0 grid place-items-center"><HabitMark emoji={emoji} title={title} size="ring" /></span>)
    : <strong className={`${styles.cleanDays} k-huge absolute inset-0 grid place-items-center`}>{cleanDays}</strong>
  return <button type="button" aria-label={`${t('history')}, ${label}`} onClick={onOpen} className={`mx-auto block rounded-full ${wide ? 'w-full max-w-[440px]' : RING_FIT}`}><DayCircle days={ring.points} size={wide ? 440 : 225} label={label}>{centre}</DayCircle></button>
}

function HabitLine({ line, big }: Readonly<{ line: string; big: boolean }>) {
  if (!line) return null
  return big ? <div className="@container"><p style={{ fontSize: `clamp(32px, calc(100cqi / ${titleLineRatio(line)}), var(--size-name))` }} className="font-display font-semibold leading-[1.08] tracking-[-0.045em] text-[var(--primary-soft)]">{line}</p></div> : <Lead>{line}</Lead>
}

function HabitWords({ headingRef, habit, wide, cleanDays, line, logged, canUseReminderTime, onLog, onUseReminderTime, completionDisabled }: Readonly<{
  headingRef: RefObject<HTMLHeadingElement | null>
  habit: NormalizedHabit
  wide: boolean
  cleanDays: number | null
  line: string
  logged: boolean
  canUseReminderTime: boolean
  onLog: () => void
  onUseReminderTime: () => void
  completionDisabled: boolean
}>) {
  const t = useTranslations()
  const pendingHeadingFocusRef = useContext(HabitHeadingFocusContext)
  useLayoutEffect(() => {
    if (pendingHeadingFocusRef?.current) {
      pendingHeadingFocusRef.current = false
      headingRef.current?.focus({ preventScroll: true })
    }
  }, [habit.id, headingRef, pendingHeadingFocusRef])
  return (
    <header className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 aria-label={cleanDays === null ? habit.title : undefined} ref={headingRef} tabIndex={-1} className={`orbit-focus-inset min-w-0 max-w-full [overflow-wrap:anywhere] font-display font-semibold tracking-[-0.045em] text-[var(--title)] ${wide ? 'text-[length:var(--size-name)]' : 'text-[32px]'} leading-[1.08]`}>{cleanDays === null ? <PersonalText unclamped wrapLongWords leading="title">{habit.title}</PersonalText> : t('habits.cleanDays', { count: cleanDays })}</h1>
        {cleanDays === null ? null : <Lead><PersonalText>{habit.title}</PersonalText></Lead>}
        <HabitLine line={line} big={wide && cleanDays === null} />
      </div>
      <ActionRow>
        <PillButton variant={logged || habit.isBadHabit ? 'ghost' : 'primary'} disabled={completionDisabled} leadingIcon={logged || habit.isBadHabit ? undefined : <Check size={20} strokeWidth={3} aria-hidden="true" />} onClick={onLog}>{logged ? t('habits.detail.undoLog') : t(habit.isBadHabit ? 'habits.actions.logSlip' : 'habits.logHabit')}</PillButton>
        {canUseReminderTime && !logged ? <ToolPill icon={Clock} disabled={completionDisabled} onPress={onUseReminderTime}>{t('habits.useReminderTime')}</ToolPill> : null}
      </ActionRow>
      {habit.description ? <HabitDescription key={`${habit.id}:${habit.description}`} description={habit.description} /> : null}
    </header>
  )
}

function RetryLine({ words, onRetry }: Readonly<{ words: string; onRetry: () => void }>) {
  const t = useTranslations()
  return <div role="status" className="flex flex-wrap items-center gap-3 py-3"><p className="text-sm text-[var(--fg-2)]">{words}</p><IconButton label={t('habits.detail.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></div>
}

function LogsWait({ failed, onRetry }: Readonly<{ failed: boolean; onRetry: () => void }>) {
  const t = useTranslations()
  if (failed) return <RetryLine words={t('habits.detail.logsError')} onRetry={onRetry} />
  return <div data-testid="logs-skeleton" className="py-3"><span className="block h-5 w-1/2"><Skeleton variant="fill" label={t('common.loading')} /></span></div>
}

function LogsFailure({ failed, known, onRetry }: Readonly<{ failed: boolean; known: boolean; onRetry: () => void }>) {
  return failed && !known ? <LogsWait failed onRetry={onRetry} /> : null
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
  const wordsOf = (outcome: (typeof days)[number]['outcome']) => outcome === 'open' ? { ...words, notScheduled: t('openWord') } : outcome === 'done-elsewhere' ? { ...words, notScheduled: t('doneElsewhereWord') } : words
  const changeMonth = (offset: number) => {
    setMonth((value) => addMonths(value, offset))
  }
  return (
    <Surface>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-[var(--fg-1)]">{capitalizeFirstLetter(monthLabel)}</p>
        <div className="shrink-0"><ActionRow>
          <PillButton variant="ghost" size="sm" iconOnly label={t('previousMonth')} disabled={!canNavigateHabitHistoryBack(month, habit.createdAtUtc)} onClick={() => changeMonth(-1)}><ChevronLeft size={20} /></PillButton>
          <PillButton variant="ghost" size="sm" iconOnly label={t('nextMonth')} disabled={!canNavigateHabitHistoryForward(month, today)} onClick={() => changeMonth(1)}><ChevronRight size={20} /></PillButton>
        </ActionRow></div>
      </div>
      <div><MonthGrid weekdayLabels={weekdayLabels} label={t('calendarLabel', { month: monthLabel })} gap={4}>
        {days.map((day) => {
          const dateLabel = formatLocaleDate(day.date, locale, { dateStyle: 'full' })
          const label = day.loggedAt
            ? agreeHourArticle(t('loggedAt', {
                date: dateLabel,
                time: displayClock(day.loggedAt),
              }))
            : dateLabel
          if (day.outcome === 'future' || day.outcome === 'unavailable') {
            const outcomeWord = day.outcome === 'future' ? t('futureWord') : t('unavailableWord')
            return (
              <span
                key={day.dateStr}
                role="img"
                aria-hidden={day.outsideMonth || undefined}
                aria-label={day.outsideMonth ? undefined : `${label}, ${outcomeWord}, ${t('readOnlyWord')}`}
                className="inline-flex min-h-[var(--month-grid-touch-min)] w-full items-center justify-center text-sm tabular-nums text-[var(--fg-3)]"
                style={{ opacity: day.outsideMonth ? 0 : 1 }}
              >
                <DayColumnContent><span data-day-history-numeral="" className="inline-flex size-[34px] shrink-0 items-center justify-center">{day.day}</span></DayColumnContent>
              </span>
            )
          }
          return <DayCell key={day.dateStr} day={day.day} done={day.outcome === 'full' ? 1 : 0} scheduled={day.outcome === 'full' || day.outcome === 'none' ? 1 : 0} future={day.outcome === 'open'} outsideMonth={day.outsideMonth} today={day.today} label={label} words={wordsOf(day.outcome)} habitHistory />
        })}
      </MonthGrid></div>
    </Surface>
  )
}

function HabitActivityButton({ name, values, loading, onOpen }: Readonly<{ name: string; values: readonly { label: string; value: string }[]; loading: boolean; onOpen: () => void }>) {
  return (
    <button type="button" aria-label={habitActivityName(name, loading ? values.map((item) => ({ ...item, value: '...' })) : values)} onClick={onOpen} className="block w-full text-start">
      <div aria-hidden="true"><Facts>{values.map((item) => <Fact key={item.label} labelFirst label={item.label} value={loading ? '...' : item.value} />)}</Facts></div>
    </button>
  )
}

function MetricsSection({ visible, loading, error, metrics, isBadHabit, cleanDays, onOpen, onRetry }: Readonly<{ onOpen: () => void; onRetry: () => void; visible: boolean; loading: boolean; error: boolean; metrics: ReturnType<typeof useHabitMetrics>['data']; isBadHabit: boolean; cleanDays: number | null }>) {
  const t = useTranslations('habits.detail')
  const common = useTranslations('common')
  if (!visible) return null
  const known = metrics && (metrics.totalCompletions > 0 || isBadHabit) ? metrics : null
  const values = error
    ? (cleanDays === null ? [] : [{ label: t('daysFree'), value: String(cleanDays) }])
    : [
        { label: t(isBadHabit ? 'daysFree' : 'currentStreak'), value: String(cleanDays ?? known?.currentStreak ?? 0) },
        { label: t('longestStreak'), value: String(known?.longestStreak ?? 0) },
        { label: t('monthlyRate'), value: known && known.hasRate !== false ? `${Math.round(known.monthlyCompletionRate)}%` : '-' },
      ]
  return (
    <div data-habit-detail-stat-card="" role={loading ? 'status' : undefined} aria-busy={loading || undefined} aria-label={loading ? common('loading') : undefined}>
      {values.length > 0 ? <HabitActivityButton name={t('history')} values={values} loading={loading} onOpen={onOpen} /> : null}
      {error ? <RetryLine words={t('metricsError')} onRetry={onRetry} /> : null}
    </div>
  )
}

function useHabitRescue({ habitId, isBadHabit, slipping, overdue, hasProAccess, locale }: Readonly<{ habitId: string; isBadHabit: boolean; slipping: boolean; overdue: boolean; hasProAccess: boolean; locale: string }>) {
  const eligible = !isBadHabit && slipping && overdue
  const query = useRescheduleSuggestion({ habitId, locale, enabled: eligible && hasProAccess })
  return { query, open: eligible && extractBackendErrorCode(query.error) !== 'HABIT_NOT_OVERDUE' }
}

function SlippingLine({ visible }: Readonly<{ visible: boolean }>) {
  const t = useTranslations()
  if (!visible) return null
  return <p className="text-pretty text-sm leading-[1.55] text-[var(--fg-2)]">{t('habits.detail.orbit.slippingLine')}</p>
}

const rescueCardClass = 'flex flex-col gap-3'

function renderRescueProposalValues(suggestion: RescheduleSuggestion, labels: ReturnType<typeof buildRescheduleProposalLabels>, finePrint: string) {
  return <>
    <strong data-testid="rescue-proposed-schedule">{labels.dateLabel}{labels.timeLabel ? ` · ${labels.timeLabel}` : ''}</strong>
    {labels.scheduleLabel ? <small>{labels.scheduleLabel}</small> : null}
    <small>{suggestion.rationale}</small>
    <small>{finePrint}</small>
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
  const cardRef = useRef<HTMLElement>(null)
  const holdCard = (card: HTMLElement | null) => { cardRef.current = card }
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
      <div ref={holdCard} className={rescueCardClass}>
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
    <fieldset ref={holdCard} className="min-w-0" aria-label={t('habits.form.proposedByAi')}>
      <Band
        note={t('habits.form.proposedByAi')}
        ways={(
          <ActionRow>
            {suggestion ? <PillButton variant={actionVariant} size="sm" loading={updateHabit.isPending} onClick={() => void accept(suggestion)}>{t('habits.detail.rescheduleAccept')}</PillButton> : query.error ? <PillButton leadingIcon={<OrbitMascot size={16} reading={query.isFetching} />} loading={query.isFetching} loadingFace="icon" variant="ghost" size="sm" onClick={() => void query.refetch()}>{t('habits.reschedule.suggestDate')}</PillButton> : null}
            {notNow}
          </ActionRow>
        )}
      >
        <div role="status" className="grid gap-2">{suggestion ? renderRescueProposalValues(suggestion, buildRescheduleProposalLabels(suggestion, { locale, today, translate: t, formatTime: displayTime }), t('habits.detail.rescheduleFinePrint')) : <RescueWait query={query} />}</div>
      </Band>
    </fieldset>
  )
}

function RescueWait({ query }: Readonly<{ query: Pick<ReturnType<typeof useRescheduleSuggestion>, 'error' | 'isPaused' | 'isFetching'> }>) {
  const t = useTranslations()
  if (query.error) return <p className="text-sm text-[var(--fg-3)]">{t('habits.detail.rescheduleError')}</p>
  if (query.isPaused) return <CapacityNotice message={t('shell.composer.offline.reason')} />
  if (!query.isFetching) return null
  return <div data-testid="rescue-loading-skeleton" className="flex flex-col gap-3">
    <div className="flex flex-col gap-2"><Skeleton variant="habit-row" label={t('habits.reschedule.loading')} /><Skeleton variant="habit-row" grouped /></div>
  </div>
}

function HabitDetailMenu({ title, items, onSelect }: Readonly<{ title: string; items: ReturnType<typeof buildHabitDetailMenuItems>; onSelect: (id: string) => void }>) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger asChild><button type="button" className="k-ib" aria-label={t('habits.actions.more')} aria-expanded={open} aria-controls={id}><MoreVertical size={20} strokeWidth={2} aria-hidden="true" /></button></Menu.Trigger>
      <Menu.Content id={id} title={title || t('habits.actions.menuTitle')} titleMode={title ? 'typed' : 'label'} items={items} onSelect={onSelect} />
    </Menu.Root>
  )
}

function habitDetailFallbackRoute(date: string | null | undefined): string {
  return date ? `/?date=${date}` : '/'
}

function useLeaveHabitDetail(parentId: string | null | undefined, date: string | null | undefined) {
  const router = useRouter()
  const goBackOrFallback = useGoBackOrFallback()
  return useCallback(() => {
    if (parentId) router.back()
    else goBackOrFallback(habitDetailFallbackRoute(date), { replace: false })
  }, [date, goBackOrFallback, parentId, router])
}

function HabitDetailNavigation({ parentId, date, name, onBack, onEdit, editLabel, menu }: Readonly<{ parentId?: string | null; date?: string | null; name?: React.ReactNode; onBack: () => void; onEdit?: () => void; editLabel?: string; menu?: React.ReactNode }>) {
  const t = useTranslations()
  const backLabel = useBackLabel(habitDetailFallbackRoute(date))
  return <TopBar onBack={onBack} backLabel={parentId ? t('common.backToParentHabit') : backLabel} name={name}
    tools={onEdit ? <><button type="button" className="k-ib" aria-label={editLabel} onClick={onEdit}><Pencil size={20} strokeWidth={2} aria-hidden="true" /></button>{menu}</> : undefined} />
}

function HabitDetailLoading({ header, label, wide }: Readonly<{ header: React.ReactNode; label: string; wide: boolean }>) {
  return <><DeclareComposerSlot slot={wide ? 'page' : 'none'} /><LoadingHeading /><PageSkeleton shape="habit" label={label} top={header} /></>
}

function LoadingHeading() {
  const t = useTranslations()
  const pendingHeadingFocusRef = useContext(HabitHeadingFocusContext)
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const heading = ref.current
    const markPending = () => { if (pendingHeadingFocusRef) pendingHeadingFocusRef.current = true }
    heading?.addEventListener('focus', markPending)
    return () => heading?.removeEventListener('focus', markPending)
  }, [pendingHeadingFocusRef])
  return <h1 ref={ref} tabIndex={-1} className="sr-only">{t('habits.detail.screenTitle')}</h1>
}

const PERCH = { target: 'day-circle', x: 0.5, size: 0.42, dy: -0.02 }

function DeclareComposerSlot({ slot }: Readonly<{ slot: PageComposerSlot }>) {
  useDeclarePageComposerSlot(slot)
  return null
}

function HabitPageComposer({ wide, field = false }: Readonly<{ wide: boolean; field?: boolean }>) {
  useDeclarePageComposerSlot(wide ? 'page' : 'shell')
  const pinned = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const composer = pinned.current
    const scroller = composer?.closest<HTMLElement>('[data-shell-scroller]')
    if (!composer || !scroller) return
    const unwatch = observeResize(composer, () => scroller.style.setProperty('--habit-composer-height', `${composer.offsetHeight}px`))
    // WHY: a sticky element can cover a focus stop that the browser sees inside the scrollport. https://www.w3.org/WAI/WCAG22/Techniques/css/C43
    const showFocusedRow = (event: FocusEvent) => {
      const row = event.target
      if (!(row instanceof HTMLElement) || composer.contains(row)) return
      requestAnimationFrame(() => {
        if (document.activeElement !== row || !composer.isConnected) return
        const box = row.getBoundingClientRect()
        const cover = composer.getBoundingClientRect()
        if (box.bottom > cover.top && box.right > cover.left && box.left < cover.right) {
          row.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        }
      })
    }
    scroller.addEventListener('focusin', showFocusedRow)
    return () => {
      unwatch()
      scroller.style.removeProperty('--habit-composer-height')
      scroller.removeEventListener('focusin', showFocusedRow)
    }
  }, [wide, field])
  return wide && field ? <div ref={pinned} data-habit-page-composer="" className="sticky bottom-0 -mx-4 bg-[var(--bg)] py-4"><ShellChatComposer kind="habit" /></div> : null
}

function HabitDetailUnavailableView({ header, gone, error, retryLabel, onRetry }: Readonly<{ header: React.ReactNode; gone: boolean; error: unknown; retryLabel: string; onRetry: () => void }>) {
  if (gone) return <HabitDetailFrame header={header}><DeclareComposerSlot slot="none" /></HabitDetailFrame>
  return <><DeclareComposerSlot slot="none" /><HabitDetailLoadError top={header} error={error} retryLabel={retryLabel} onRetry={onRetry} /></>
}

function HabitDetailFrame({ header, children, kids = false, object }: Readonly<{ header: React.ReactNode; children: React.ReactNode; kids?: boolean; object?: string }>) {
  const wide = useIsWideDesktop()
  const scene = kids
    ? { act: 'split', options: { target: 'sky', size: 0.62, scale: 1.05 } }
    : object
      ? { act: 'thing', options: { target: 'hub', name: object, size: wide ? 4 : 2.3, with: [{ act: 'perch', options: PERCH }] } }
      : { act: 'perch', options: PERCH }
  return <PageScreen top={header} scene={scene} talk><div data-habit-detail-content="" className="-mx-4 flex min-h-full flex-col gap-6 px-4 min-[1024px]:mx-auto min-[1024px]:max-w-[1152px]">{children}</div></PageScreen>
}

export function HabitDetailScreen(props: Readonly<HabitDetailScreenProps>) {
  const pendingHeadingFocusRef = useRef(false)
  return <HabitHeadingFocusContext value={pendingHeadingFocusRef}><HabitDetailProfile {...props} /></HabitHeadingFocusContext>
}

function HabitDetailProfile({ habitId, date, parentId }: Readonly<HabitDetailScreenProps>) {
  const t = useTranslations()
  const leave = useLeaveHabitDetail(parentId, date)
  const { profile, isError, refetch } = useProfile()
  const wide = useIsWideDesktop()
  useDocumentTitle(profile ? null : t('habits.detail.screenTitle'), habitId)
  if (!profile) {
    const header = <HabitDetailNavigation parentId={parentId} date={date} onBack={leave} />
    if (isError) return <><DeclareComposerSlot slot="none" /><HabitDetailLoadError top={header} retryLabel={t('habits.detail.retry')} onRetry={() => void refetch()} /></>
    return <HabitDetailLoading header={header} label={t('profile.loading')} wide={wide} />
  }
  return <HabitDetailContent habitId={habitId} date={date} parentId={parentId} profile={profile} />
}

function habitDetailLine(t: ReturnType<typeof useTranslations>, summary: string | null, dueTime: string | null, rawDueTime: string | null | undefined) {
  if (summary && dueTime && !summary.includes(rawDueTime ?? dueTime)) return agreeHourArticle(t('habits.detail.summaryAt', { summary, time: dueTime }))
  return summary || dueTime || ''
}

function useRunWrite(showError: (message: string) => void) {
  return useCallback(async (write: () => Promise<unknown>, errorMessage: string | ((error: unknown) => string), reportError = true): Promise<boolean> => {
    const accountGeneration = getAccountGeneration()
    try {
      await write()
      return getAccountGeneration() === accountGeneration
    } catch (error) {
      if (reportError && getAccountGeneration() === accountGeneration) showError(typeof errorMessage === 'string' ? errorMessage : errorMessage(error))
      return false
    }
  }, [showError])
}

type LogWriterInput = Readonly<{
  habitId: string
  habit: NormalizedHabit | null
  habitsQuery: Pick<ReturnType<typeof useHabits>, 'data'>
  cachedHabitsQuery: Pick<ReturnType<typeof useHabits>, 'data'>
  dateStr: string
  timeZone: string | null
  setInvalidLogDate: (value: { date: string; habitId: string } | null) => void
  setConfirm: (value: ConfirmAction) => void
  setPendingDateLog: (value: PendingDateLog | null) => void
  pendingToggleKeysRef: { current: Set<string> }
  runWrite: (write: () => Promise<unknown>, errorMessage: string, reportError?: boolean) => Promise<boolean>
  logHabit: ReturnType<typeof useLogHabit>
  t: ReturnType<typeof useTranslations>
}>


function useHabitLogWriter({ habitId, habit, habitsQuery, cachedHabitsQuery, dateStr, timeZone, setInvalidLogDate, setConfirm, setPendingDateLog, pendingToggleKeysRef, runWrite, logHabit, t }: LogWriterInput) {
  return async (targetHabitId: string, intent: 'log' | 'unlog', confirmed = false, onStart?: () => void, takenAtUtc?: string) => {
    const currentDate = new Date()
    const accountToday = formatAPIDateInTimeZone(currentDate, timeZone)
    const targetHabit = targetHabitId === habitId ? habit
      : habitsQuery.data?.habitsById.get(targetHabitId) ?? cachedHabitsQuery.data?.habitsById.get(targetHabitId)
    const decision = getHabitLogDateDecision(targetHabit, dateStr, accountToday, timeZone, confirmed, intent)
    setInvalidLogDate(null)
    switch (decision) {
      case 'block':
        setInvalidLogDate({ date: dateStr, habitId: targetHabitId })
        return 'answered'
      case 'confirm':
      case 'confirm-permanent-unlog':
        setConfirm(null)
        setPendingDateLog({ habitId: targetHabitId, intent, date: dateStr, name: targetHabit?.title ?? habit?.title ?? '', permanent: decision === 'confirm-permanent-unlog', ...(takenAtUtc ? { takenAtUtc } : {}) })
        return 'answered'
    }
    const toggleKey = `${targetHabitId}:${dateStr}`
    const pendingToggleKeys = pendingToggleKeysRef.current
    if (pendingToggleKeys.has(toggleKey)) return false

    pendingToggleKeys.add(toggleKey)
    onStart?.()
    try {
      return await runWrite(
        () => logHabit.mutateAsync({ habitId: targetHabitId, date: dateStr, intent, ...(takenAtUtc ? { takenAtUtc } : {}) }),
        t('habits.detail.logError'),
        false,
      )
    } finally {
      pendingToggleKeys.delete(toggleKey)
    }
  }
}

function deriveHabitView(habit: NormalizedHabit | null, { t, logs, metrics, today, weekStartDay, timeZone }: Readonly<{ t: ReturnType<typeof useTranslations>; logs: ReturnType<typeof useHabitLogs>['data']; metrics: ReturnType<typeof useHabitMetrics>['data']; today: Date; weekStartDay: 0 | 1; timeZone: string | null }>) {
  if (!habit) return { summary: null, ring: null, recent: null, slipping: false }
  const drawn = buildHabitRing(habit, logs ?? [], today, weekStartDay)
  const ring = logs ? drawn : { ...drawn, points: drawn.points.map(() => 'none' as const) }
  return {
    summary: computeHabitFrequencyLabel(habit, t),
    ring,
    recent: logs ? habitRecentTurns(ring, habit, today) : null,
    slipping: logs !== undefined && isHabitSlipping(habit, metrics ?? null, logs, today, timeZone, weekStartDay),
  }
}

function HabitDetailSheets({ habit, logs, today, language, weekStartDay, dateStr, logsFailed, onLogsRetry, historyOpen, onHistoryOpenChange, rescheduleOpen, onRescheduleOpenChange, moveIntent, onMoveClose, editOpen, editStep, onEditOpenChange, relationshipFieldsLoaded, onSaved, createOpen, onCreateOpenChange }: Readonly<{
  habit: NormalizedHabit
  logs: ReturnType<typeof useHabitLogs>['data']
  today: Date
  language: string
  weekStartDay: 0 | 1
  dateStr: string
  logsFailed: boolean
  onLogsRetry: () => void
  historyOpen: boolean
  onHistoryOpenChange: (open: boolean) => void
  rescheduleOpen: boolean
  onRescheduleOpenChange: (open: boolean) => void
  moveIntent: MoveParentIntent | null
  onMoveClose: () => void
  editOpen: boolean
  editStep: HabitFlowStepKey | null
  onEditOpenChange: (open: boolean) => void
  relationshipFieldsLoaded: boolean
  onSaved: () => Promise<void>
  createOpen: boolean
  onCreateOpenChange: (open: boolean) => void
}>) {
  const t = useTranslations()
  return (
    <>
      {historyOpen ? <Sheet title={t('habits.detail.history')} onClose={() => onHistoryOpenChange(false)}>{logs ? <HistorySection habit={habit} logs={logs} today={today} locale={language} weekStartsOn={weekStartDay} /> : <LogsWait failed={logsFailed} onRetry={onLogsRetry} />}</Sheet> : null}
      {rescheduleOpen ? <RescheduleSheet open onOpenChange={onRescheduleOpenChange} habit={habit} /> : null}
      {moveIntent ? <MoveParentController key={moveIntent.key} intent={moveIntent} onClose={onMoveClose} /> : null}
      <EditHabitModal open={editOpen} startStep={editStep ?? undefined} onOpenChange={onEditOpenChange} habit={habit} relationshipFieldsLoaded={relationshipFieldsLoaded} lockedGeneral={inheritedGeneralLock(habit)} onSaved={onSaved} />
      {createOpen ? <CreateHabitModal open onOpenChange={onCreateOpenChange} initialDate={dateStr} parentHabit={habit} /> : null}
    </>
  )
}

function hasRepeatReminder(habit: NormalizedHabit) {
  return Boolean(habit.repeatReminder || habit.nextReminderAtUtc)
}

function confirmPendingDateLog(pending: PendingDateLog | null, dateStr: string, clear: () => void, write: (habitId: string, intent: 'log' | 'unlog', confirmed: boolean, onStart?: () => void, takenAtUtc?: string) => unknown) {
  clear()
  if (pending?.date === dateStr) void write(pending.habitId, pending.intent, true, undefined, pending.takenAtUtc)
}

function buildDetailChildren({ detail, habit, habitsQuery, dateStr, todayStr, t, language, completionReason, childUnavailableReason }: Readonly<{ detail: HabitDetail; habit: NormalizedHabit; habitsQuery: Pick<ReturnType<typeof useHabits>, 'data' | 'isError' | 'isLoading'>; dateStr: string; todayStr: string; t: ReturnType<typeof useTranslations>; language: string; completionReason: ReturnType<typeof completionReasonForBoundary>; childUnavailableReason: string }>) {
  return detail.children.map((sourceChild) => {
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
}

function HabitDetailContent({ habitId, date, parentId, profile }: Readonly<HabitDetailScreenProps & { profile: NonNullable<ReturnType<typeof useProfile>['profile']> }>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const wideDesktop = useIsWideDesktop()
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
  const deleteHabit = useDeleteHabit({ leavesPage: true })
  const { showError, showSuccess } = useAppToast()
  const [editOpen, setEditOpen] = useAccountScopedState(false)
  const [editStep, setEditStep] = useAccountScopedState<HabitFlowStepKey | null>(null)
  const openEdit = (step: HabitFlowStepKey | null = null) => { setEditStep(step); setEditOpen(true) }
  const [historyOpen, setHistoryOpen] = useAccountScopedState(false)
  const [rescheduleOpen, setRescheduleOpen] = useAccountScopedState(false)
  const [takenOpen, setTakenOpen] = useAccountScopedState(false)
  const [moveIntent, setMoveIntent] = useAccountScopedState<MoveParentIntent | null>(null)
  const { skip } = useSkipWithQuestion()
  const duplicateHabit = useDuplicateHabit()
  const [createOpen, setCreateOpen] = useAccountScopedState(false)
  const { showCreateRefusal, refuseSubHabitCreation } = useSubHabitRefusal(isOnline)
  const [confirm, setConfirm] = useAccountScopedState<ConfirmAction>(null)
  const resultHost = useHabitDetailResult(() => router.push(`/?date=${dateStr}`))
  const [pendingDateLog, setPendingDateLog] = useAccountScopedState<PendingDateLog | null>(null)
  const [invalidLogDate, setInvalidLogDate] = useAccountScopedState<{ date: string; habitId: string } | null>(null)
  const pendingToggleKeysRef = useRef(new Set<string>())
  const stripRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useResetOnAccountChange(() => pendingToggleKeysRef.current.clear())

  const habit = useMemo(() => {
    if (!detailQuery.data) return null
    const merged = mergeHabitDetailWithScopedHabit(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), dateStr, habitsQuery.data?.habitsById.get(habitId))
    return parentId ? { ...merged, parentId } : merged
  }, [cachedHabitsQuery.data, detailQuery.data, habitId, dateStr, habitsQuery.data, parentId])
  useDocumentTitle(detailQuery.isLoading ? t('habits.detail.screenTitle') : habit?.title ?? t('habits.detail.screenTitle'), habitId)
  const askOrbit = useHabitAsk(habit ?? ({ id: habitId, title: '' } as NormalizedHabit))
  const heldAccountId = useHeldAccountId()
  const hasHabit = habit !== null
  useEffect(() => {
    if (hasHabit && takeDraftResume('habit-edit', habitId, heldAccountId)) { setEditStep(null); setEditOpen(true) }
  }, [hasHabit, habitId, heldAccountId, setEditOpen, setEditStep])
  const relationshipControlsAvailable = detailQuery.data ? hasAuthoritativeHabitRelationshipState(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), habitsQuery.data?.habitsById.get(habitId)) : false
  const logs = logsQuery.data ?? []
  const logsKnown = logsQuery.data !== undefined
  const { done: logged, known: doneKnown } = resolveHabitDetailDone(logsQuery.data, habitsQuery.data?.habitsById.get(habitId), dateStr)
  const { summary, ring, recent, slipping } = deriveHabitView(habit, { t, logs: logsQuery.data, metrics: metricsQuery.data, today, weekStartDay: profile.weekStartDay, timeZone: profile.timeZone })
  const overdue = todayHabitsQuery.data?.habitsById.get(habitId)?.isOverdue === true
  const cleanDays = resolveDetailCleanDays(habit, todayHabitsQuery.data?.habitsById.get(habitId), logs, todayStr)
  const hasProAccess = profile.hasProAccess
  const language = profile.language ?? locale
  const rescue = useHabitRescue({ habitId, isBadHabit: habit?.isBadHabit === true, slipping, overdue, hasProAccess, locale: language })
  const dueTime = displayTime(habit?.dueTime)
  const line = habitDetailLine(t, summary, dueTime, habit?.dueTime)
  const boundary = getTodayBoundary(dateStr, todayStr)
  const completionDisabled = !doneKnown || isHabitDetailCompletionDisabled(habit, dateStr, todayStr)
  const completionReason = completionReasonForBoundary(boundary, t)

  const goBack = useLeaveHabitDetail(parentId, dateStr)
  const runWrite = useRunWrite(showError)
  const writeLog = useHabitLogWriter({ habitId, habit, habitsQuery, cachedHabitsQuery, dateStr, timeZone: profile.timeZone, setInvalidLogDate, setConfirm, setPendingDateLog, pendingToggleKeysRef, runWrite, logHabit, t })
  const updateItems = (items: ChecklistItem[]) => runWrite(
    () => updateChecklist.mutateAsync({ habitId, items }),
    (error: unknown) => t(extractBackendErrorCode(error) === OFFLINE_CHANGE_CODE ? 'errors.offlineChange' : 'habits.detail.checklistError'),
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
    setConfirm(null)
    if (!await runWrite(() => deleteHabit.mutateAsync(habitId), t('habits.detail.deleteError'))) return
    resultHost.deleted()
  }
  const confirmDuplicate = async () => {
    setConfirm(null)
    if (!await runWrite(() => duplicateHabit.mutateAsync(habitId), (error) => getFriendlyErrorMessage(error, t, 'habits.errors.duplicateFailed'))) return
    showSuccess(t('habits.duplicated'))
  }
  const openChild = (childId: string) => router.push(`/habits/${childId}?date=${dateStr}&parent=${habitId}`)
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

  if (detailQuery.isLoading) return <HabitDetailLoading header={<HabitDetailNavigation parentId={parentId} date={dateStr} onBack={goBack} />} label={t('habits.detail.loading')} wide={wideDesktop} />
  if (!habit || !detailQuery.data || isMissingResourceError(detailQuery.error)) return <HabitDetailUnavailableView header={<HabitDetailNavigation parentId={parentId} date={dateStr} onBack={goBack} />} gone={resultHost.gone} error={detailQuery.error} retryLabel={t('habits.detail.retry')} onRetry={retryFailedQueries} />

  const children = buildDetailChildren({ detail: detailQuery.data, habit, habitsQuery, dateStr, todayStr, t, language, completionReason, childUnavailableReason })

  const object = habit.emoji ? sceneObjectOf(habit.emoji) : undefined
  const kids = children.length > 0
  const menuItems = buildHabitDetailMenuItems(t, { canSkip: !completionDisabled && !habit.isGeneral && !logged, canReschedule: overdue && !completionDisabled, canAddSubHabit: true })
  const menuActions: Record<string, () => void> = {
    edit: () => openEdit(),
    skip: () => { void skip({ habit, date: dateStr, today: todayStr }) },
    reschedule: () => setRescheduleOpen(true),
    add: openSubHabitCreation,
    move: () => setMoveIntent({ key: Date.now(), accountGeneration: getAccountGeneration(), habitId, bulkIds: null, sourceHabits: new Map([[habit.id, habit]]) }),
    duplicate: () => setConfirm('duplicate'),
    delete: () => setConfirm('delete'),
    review: () => askOrbit('review'),
    pause: () => askOrbit('pause'),
    rename: () => askOrbit('rename'),
  }
  const selectMenu = (id: string) => { menuActions[id]?.() }
  const logAt = (time: string) => writeLog(habitId, 'log', false, undefined, dueTimeInstant(dateStr, time, profile.timeZone) ?? undefined)
  const openHistory = () => setHistoryOpen(true)
  const retryLogs = () => { void logsQuery.refetch() }
  const childProgress = computeHabitDayProgress(
    children.filter((child) => !child.dateStatusKey).map((child) => child.habit),
    (child) => hasHabitScheduleOnDate(child, dateStr),
  )
  const progressLine = childProgress.total > 0 ? t('habits.drillProgress', { done: childProgress.done, total: childProgress.total }) : ''
  const subHabitCreation = <div className={showCreateRefusal ? 'flex flex-col gap-3' : undefined}><ListRow title={t('habits.detail.addSubHabit')} chevron={false} onClick={openSubHabitCreation} /><div aria-live="polite" aria-atomic="true">{showCreateRefusal ? <OfflineRefusal icon="create" embedded title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}</div></div>

  return (
    <HabitDetailFrame kids={kids} object={object} header={<HabitDetailNavigation parentId={parentId} date={dateStr} name={<PassedName title={headingRef}>{habit.title}</PassedName>} onBack={goBack} onEdit={() => openEdit()} editLabel={t(getHabitTypeLabelKey(habit) === 'habits.form.typeTask' ? 'habits.editTask' : 'habits.editHabit')} menu={<HabitDetailMenu title={habit.title} items={menuItems} onSelect={selectMenu} />} />}>
      <div className={`${styles.layout} flex flex-col gap-6 min-[1024px]:grid min-[1024px]:grid-cols-[minmax(0,1fr)_minmax(380px,1fr)] min-[1024px]:items-center min-[1024px]:gap-16`}>
        <div className="min-[1024px]:sticky min-[1024px]:top-12 min-[1024px]:grid min-[1024px]:h-[calc(100dvh-96px)] min-[1024px]:content-center min-[1024px]:self-start">
          <HabitRing kids={kids} ring={ring} cleanDays={cleanDays} emoji={habit.emoji} title={habit.title} hasObject={Boolean(object)} wide={wideDesktop} onOpen={openHistory} />
        </div>
        <div className={`${styles.body} flex min-w-0 flex-col gap-6`}>
          <div>
            <HabitWords headingRef={headingRef} habit={habit} wide={wideDesktop} cleanDays={cleanDays} line={kids ? progressLine : line} logged={logged} canUseReminderTime={Boolean(habit.dueTime) && !kids} onLog={() => { void writeLog(habitId, logged ? 'unlog' : 'log') }} onUseReminderTime={() => setTakenOpen(true)} completionDisabled={completionDisabled} />
            <LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === habitId} />
            <CompletionBoundaryReason disabled={completionDisabled} reason={completionReason} />
            <LogsFailure failed={logsQuery.isError} known={logsKnown} onRetry={retryLogs} />
            <HabitDueDate habit={habit} language={language} />
          </div>
          <div className="flex flex-col gap-2">
            <MetricsSection onOpen={openHistory} onRetry={() => { void metricsQuery.refetch() }} visible={!kids && shouldShowHabitMetrics(habit)} loading={metricsQuery.isLoading} error={metricsQuery.isError} metrics={metricsQuery.data} isBadHabit={habit.isBadHabit} cleanDays={cleanDays} />
            <HabitDetailOrbitLine habit={habit} recent={recent} keepsRoom={shouldShowHabitMetrics(habit)} />
          </div>
          {hasRepeatReminder(habit) ? <RepeatReminderDetail habit={habit} logs={logs.filter((log) => log.date === dateStr)} /> : null}
          <HabitChecklist items={habit.checklistItems} interactive onToggle={(index) => void toggleChecklist(index)} onReset={() => { void updateItems(habit.checklistItems.map((item) => ({ ...item, isChecked: false }))) }} />
          {kids ? <section>
            <DayHabitsStatus reasonKey={childUnavailableReasonKey} onRetry={() => { void habitsQuery.refetch() }} />
            <div data-testid="detail-children" aria-busy={habitsQuery.isLoading} className="flex flex-col">{children.map(({ habit: child, completed: childCompleted, canLog, dateStatusKey, nextDueHint, completionReadOnly, completionReason: childCompletionReason, completionStatusUnavailable }) => <div key={child.id}><HabitKidRow habit={child} done={childCompleted} disabled={completionReadOnly || completionStatusUnavailable || (!canLog && !childCompleted)} meta={buildHabitKidMeta(child, [nextDueHint, dateStatusKey ? t(dateStatusKey) : null], t, displayTime)} onOpen={() => openChild(child.id)} onToggle={() => { void writeLog(child.id, childCompleted ? 'unlog' : 'log') }} /><LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === child.id} /><UnscheduledChildReason reason={dateStatusKey ? undefined : childCompletionReason} notScheduledReason={t('calendar.dayCell.notScheduled')} /></div>)}</div>
          </section> : null}
          <MetricsSection onOpen={openHistory} onRetry={() => { void metricsQuery.refetch() }} visible={kids && shouldShowHabitMetrics(habit)} loading={metricsQuery.isLoading} error={metricsQuery.isError} metrics={metricsQuery.data} isBadHabit={habit.isBadHabit} cleanDays={cleanDays} />
          <section ref={stripRef} tabIndex={-1}><SlippingLine visible={rescue.open} /></section>
          <RescheduleBlock key={habit.id} habit={habit} rescue={rescue} hasProAccess={hasProAccess} locale={language} today={today} scheduleEditing={editOpen} returnFocus={() => stripRef.current?.focus()} onAccepted={resultHost.rescheduled} />
          <div className="flex flex-col min-[1024px]:pb-8">
            <HabitDetailFields key={habit.id} habit={habit} onEdit={openEdit} schedule={kids ? line : undefined} />
            {subHabitCreation}
            <ListRow danger title={t('habits.deleteHabit')} onClick={() => setConfirm('delete')} />
          </div>
          <HabitPageComposer wide={wideDesktop} field />
        </div>
      </div>
      <HabitDetailSheets habit={habit} logs={logsQuery.data} today={today} language={language} weekStartDay={profile.weekStartDay} dateStr={dateStr} logsFailed={logsQuery.isError} onLogsRetry={retryLogs} historyOpen={historyOpen} onHistoryOpenChange={setHistoryOpen} rescheduleOpen={rescheduleOpen} onRescheduleOpenChange={setRescheduleOpen} moveIntent={moveIntent} onMoveClose={() => { setMoveIntent(null); void detailQuery.refetch() }} editOpen={editOpen} editStep={editStep} onEditOpenChange={setEditOpen} relationshipFieldsLoaded={relationshipControlsAvailable} onSaved={async () => { await detailQuery.refetch() }} createOpen={createOpen} onCreateOpenChange={setCreateOpen} />
      <ChecklistCompletePrompt open={confirm === 'log'} name={habit.title} onCancel={() => setConfirm(null)} onConfirm={() => { void confirmLog() }} />
      <LogDatePrompt pending={pendingDateLog} fallbackName={habit.title} fallbackDate={dateStr} language={language} onCancel={() => setPendingDateLog(null)} onConfirm={() => confirmPendingDateLog(pendingDateLog, dateStr, () => setPendingDateLog(null), writeLog)} />
      <ConfirmSheet open={confirm === 'duplicate'} title={t('habits.duplicateConfirmTitle')} message={t('habits.duplicateConfirmMessage', { name: habit.title })} confirmLabel={t('habits.duplicateConfirm')} onCancel={() => setConfirm(null)} onConfirm={() => { void confirmDuplicate() }} />
      <ConfirmSheet open={confirm === 'delete'} title={t('habits.deleteConfirmTitle')} message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')} destructive onCancel={() => setConfirm(null)} onConfirm={() => { void confirmDelete() }} />
      <LogTimeSheet open={takenOpen} reminderTime={habit.dueTime} timeZone={profile.timeZone} onSave={logAt} onClose={() => setTakenOpen(false)} />
      <HabitDetailResultDialog movedTo={resultHost.movedTo} onSeeToday={resultHost.seeToday} onClose={resultHost.close} />
    </HabitDetailFrame>
  )
}
