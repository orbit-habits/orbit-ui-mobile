import { RepeatReminderDetail } from './repeat-reminder-detail'
import { IconButton } from '@/components/ui/icon-button'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { DescriptionCopyButton } from './description-copy-button'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { ActionRow } from '@/components/ui/action-row'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Linking, StyleSheet, Text, View, findNodeHandle, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useIsFocused, useRouter } from 'expo-router'
import { addMonths, startOfMonth } from 'date-fns'
import { INTERACTION_FILL_CLEARANCE, SPACING, TOUCH_TARGET_MIN, MONTH_GRID_TARGET_MIN, resolveResponsiveTypeRole } from '@orbit/shared/theme'
import {
  buildHabitDetailHeaderSummary,
  splitDescriptionLinks,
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
  getFriendlyErrorMessage,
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
  getHabitTypeLabelKey,
  getHabitRowTypeLabelKey,
  STAT_VALUE_SIZER,
} from '@orbit/shared/utils'
import type { ChecklistItem, HabitMetrics, NormalizedHabit, RescheduleSuggestion } from '@orbit/shared/types/habit'
import { getHabitDaysWithoutLog, HABIT_SLIPPING_RATE_LIMIT } from '@orbit/shared/utils/habit-detail-flow'
import { useAccountGeneration, useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { FlowShell } from '@/components/shell/flow-shell'
import { AppBar } from '@/components/ui/app-bar'
import { Badge } from '@/components/ui/badge'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { ChecklistCompletePrompt, LogDatePrompt } from '@/components/habits/habit-detail-prompts'
import { HabitDetailLoadError } from '@/components/habits/habit-detail-load-error'
import { DayCell } from '@/components/dates/day-cell'
import { DayCircleSkeleton, DayColumnContent } from '@/components/dates/day-column-content'
import { DAY_NUMERAL_FONT_SIZE, useDayCircle } from '@/components/dates/day-circle-size'
import { DayStrip } from '@/components/dates/day-strip'
import { ListRow } from '@/components/ui/list-row'
import { HabitDetailOrbitLine, HabitDetailReviewRow } from '@/components/habits/habit-detail-orbit-line'
import { HabitDetailResultDialog, HabitDetailUnavailable, useHabitDetailResult } from '@/components/habits/habit-detail-result'
import { MonthGrid } from '@/components/dates/month-grid'
import { PillButton } from '@/components/ui/pill-button'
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
import { isQueuedResult } from '@/lib/offline-mutations'
import { findUnfinalizedFirstWrite, waitForFirstWriteFinalization } from '@/lib/offline-queue'
import { useProfile } from '@/hooks/use-profile'
import { useAppToast } from '@/hooks/use-app-toast'
import { useRescheduleSuggestion } from '@/hooks/use-reschedule-suggestion'
import { useFlag } from '@/hooks/use-flag'
import { useTimeFormat } from '@/hooks/use-time-format'
import { createTokensV2, radius, responsiveTypeStyle } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { insetHairlineRing } from '@/components/ui/inset-hairline-ring'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'

type ConfirmAction = 'delete' | 'log' | 'delete-child' | null

function habitStripCellSize(width: number): number {
  return width >= 480 ? 16 : 8
}

interface HabitDetailScreenProps {
  habitId: string
  date?: string | null
  fromToday?: boolean
  parentId?: string | null
}

function SectionTitle({ children, color }: Readonly<{ children: string; color: string }>) {
  return <Text numberOfLines={1} style={[styles.sectionTitle, { color }]}>{children}</Text>
}

function disclosureIcon(open: boolean) {
  return open ? 'chevron-down' : 'chevron-right'
}

function Surface({ children }: Readonly<{ children: React.ReactNode }>) {
  return <View style={styles.surface}>{children}</View>
}

function DayHabitsStatus({ reasonKey, onRetry, tokens }: Readonly<{ reasonKey: ReturnType<typeof getHabitDetailChildUnavailableReasonKey>; onRetry: () => void; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  if (reasonKey === 'calendar.dayCell.notScheduled') return null
  if (reasonKey === 'habits.detail.dayHabitsLoading') return <View testID="day-habits-skeleton" style={styles.dayHabitsStatus}><View style={styles.dayHabitsSkeleton}><Skeleton variant="fill" label={t(reasonKey)} /></View></View>
  return <View style={styles.dayHabitsStatus}><Text style={[styles.muted, { color: tokens.fg2 }]}>{t(reasonKey)}</Text><IconButton label={t('habits.detail.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton></View>
}

function UnscheduledChildReason({ reason, notScheduledReason, tokens }: Readonly<{ reason?: string; notScheduledReason: string; tokens: ReturnType<typeof createTokensV2> }>) {
  if (reason !== notScheduledReason) return null
  return <Text style={[styles.muted, styles.childReason, { color: tokens.fg2 }]}>{reason}</Text>
}

function ReminderReadout({ habit, tokens }: Readonly<{ habit: NormalizedHabit; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  const { displayTime } = useTimeFormat()
  const rows = buildHabitDetailReminderRows(habit, t)
  if (!rows.length) return null
  return <View testID="habit-detail-reminders" style={styles.reminders}><Text style={[styles.reminderHeading, { color: tokens.fg2 }]}>{t('habits.detail.reminders')}</Text>{rows.map((row) => <View key={row.key} style={styles.reminderRow}><Text style={[styles.reminderTime, { color: tokens.fg1 }]}>{displayTime(row.time)}</Text><Text style={[styles.muted, { color: tokens.fg3 }]}>{row.label}</Text></View>)}</View>
}

function disclosureLabel(open: boolean) {
  return open ? 'habits.detail.fewerDetails' : 'habits.detail.moreDetails'
}

function Metrics({ visible, loading, error, metrics, isBadHabit, cleanDays, tokens }: Readonly<{ visible: boolean; loading: boolean; error: boolean; metrics: ReturnType<typeof useHabitMetrics>['data']; isBadHabit: boolean; cleanDays: number | null; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  if (!visible) return null
  if (!loading && (error || !metrics || (metrics.totalCompletions === 0 && !isBadHabit))) return <Text accessibilityLiveRegion="polite" style={[styles.muted, { color: tokens.fg3, textAlign: 'center', paddingVertical: SPACING.s16 }]}>{t('habits.detail.noDataYet')}</Text>
  const values = [
    { label: t(isBadHabit ? 'habits.detail.daysFree' : 'habits.detail.currentStreak'), value: String(cleanDays ?? metrics?.currentStreak ?? '') },
    { label: t('habits.detail.longestStreak'), value: String(metrics?.longestStreak ?? '') },
    { label: t('habits.detail.monthlyRate'), value: metrics ? `${Math.round(metrics.monthlyCompletionRate)}%` : '' },
  ]
  return (
    <View testID="habit-detail-stat-card" accessible={loading} accessibilityRole={loading ? 'progressbar' : undefined} accessibilityLabel={loading ? t('common.loading') : undefined} accessibilityState={{ busy: loading }} style={[styles.statCard, { backgroundColor: tokens.bgCard }]}>
      {values.map((item) => (
        <View key={item.label} testID="habit-detail-stat-row" style={styles.statRow}>
          <Text testID="habit-detail-stat-label" style={[styles.statLabel, { color: tokens.fg2 }]}>{item.label}</Text>
          <View style={styles.statValueSlot}>
            <View style={styles.statValueLine}>
              <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.statValue, styles.statValueStrut, { color: tokens.fg1 }]}>0</Text>
              {loading
                ? <View testID="habit-detail-stat-skeleton" style={styles.statValueSkeleton}><Skeleton variant="fill" grouped /></View>
                : <Text testID="habit-detail-stat-value" style={[styles.statValue, { color: tokens.fg1 }]}>{item.value}</Text>}
            </View>
            <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.statValue, styles.statValueSizer, { color: tokens.fg1 }]}>{STAT_VALUE_SIZER}</Text>
          </View>
        </View>
      ))}
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.statRing, { borderColor: tokens.hairlineGhost }]} />
    </View>
  )
}

function inheritedGeneralLock(habit: NormalizedHabit): boolean | null {
  return habit.parentId ? habit.isGeneral : null
}

function HabitDueDate({ habit, language }: Readonly<{ habit: NormalizedHabit; language: string }>) {
  const { t } = useTranslation()
  if (getHabitTypeLabelKey(habit) !== 'habits.form.typeTask' || !habit.dueDate) return null
  return <DateRow label={t('habits.form.taskDate')} value={formatLocaleDate(parseAPIDate(habit.dueDate), language, { dateStyle: 'medium' })} />
}

function HabitDescription({ description, tokens }: Readonly<{ description: string; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  const [failedLink, setFailedLink] = useAccountScopedState<string | null>(null)
  const parts = splitDescriptionLinks(description)
  async function openLink(href: string) {
    setFailedLink(null)
    try {
      await Linking.openURL(href)
    } catch {
      setFailedLink(href)
    }
  }
  return <View testID="habit-detail-description" style={[styles.headerMetadata, { gap: 8 }]}>
    <Text style={[styles.sectionTitle, { color: tokens.fg2 }]}>{t('habits.form.description')}</Text>
    <Text testID="habit-description" selectable style={[styles.muted, { fontSize: 16, lineHeight: 24.8, color: tokens.fg2 }]}>{parts.some(({ href }) => href) ? parts.map(({ text, href, offset }) => href ? <Text key={offset} selectable accessibilityRole="link" accessibilityLabel={text} onPress={() => { void openLink(href) }} style={{ color: tokens.fg1, textDecorationLine: 'underline' }}>{text}</Text> : text) : description}</Text>
    <Text accessibilityLiveRegion="polite" style={failedLink ? [styles.muted, { color: tokens.statusBadText }] : { position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{failedLink ? t('common.error') : ''}</Text>
    {failedLink ? <View style={{ alignItems: 'flex-start' }}><IconButton edge="start" label={t('common.retry')} onClick={() => { void openLink(failedLink) }}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton></View> : null}
    <DescriptionCopyButton key={description} description={description} />
  </View>
}

function Header({ habit, cleanDays, summary, completed, logged, overdue, progress, tokens, onEdit, onLog, completionDisabled, completionReason }: Readonly<{ habit: NormalizedHabit; cleanDays: number | null; summary: string; completed: boolean; logged: boolean; overdue: boolean; progress?: number; tokens: ReturnType<typeof createTokensV2>; onEdit: () => void; onLog: () => void; completionDisabled: boolean; completionReason?: string }>) {
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const titleType = responsiveTypeStyle('habitTitle', width)
  const titleLineHeight = resolveResponsiveTypeRole('habitTitle', width).size * 1.4
  return (
    <>
      <View testID="habit-detail-header-row" style={styles.header}>
        <View style={styles.headerActions}>
          {habit.emoji ? <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: tokens.bgWell }}><Text style={{ fontSize: 34 }}>{habit.emoji}</Text></View> : null}
          <View style={styles.headerSpacer} />
          <PillButton variant="ghost" size="sm" iconOnly minimumHeight={TOUCH_TARGET_MIN} label={t(getHabitTypeLabelKey(habit) === 'habits.form.typeTask' ? 'habits.editTask' : 'habits.editHabit')} onClick={onEdit}><Pencil size={20} color={tokens.fg1} /></PillButton>
          <HabitLogButton label={t(logged ? 'habits.detail.unlog' : 'habits.detail.log', { title: habit.title })} completed={completed} logged={logged} status={overdue ? 'overdue' : 'empty'} progress={progress} onPress={onLog} disabled={completionDisabled} disabledReason={completionReason} />
        </View>
        <View style={styles.headerCopy}>
          <Text accessibilityRole="header" selectable style={[titleType, { color: tokens.fg1, lineHeight: titleLineHeight }]}>{habit.title}</Text>
          <Text testID="habit-detail-type" style={[styles.summary, { color: tokens.fg3 }]}>{t(getHabitRowTypeLabelKey(habit))}</Text>
          {cleanDays === null ? null : <Text testID="habit-detail-clean-days" style={[styles.cleanDays, { color: tokens.fg1 }]}>{t('habits.cleanDays', { count: cleanDays })}</Text>}
          {summary ? <Text numberOfLines={1} style={[styles.summary, { color: tokens.fg3 }]}>{summary}</Text> : null}
        </View>
      </View>
      {habit.tags.length > 0 ? <View testID="habit-detail-tags" style={styles.headerMetadata}><View style={styles.tags}>{habit.tags.map((tag) => <View key={tag.id} style={[styles.tag, { borderColor: tokens.hairlineStrong }]}><PersonalTextDetails lines={1} typography={{ role: 'meta', weight: 500, leading: 'readable', tone: 'fg2' }}>{tag.name}</PersonalTextDetails></View>)}</View></View> : null}
      {habit.description ? <HabitDescription key={`${habit.id}:${habit.description}`} description={habit.description} tokens={tokens} /> : null}
    </>
  )
}

function HistoryNumeral({ day, color }: Readonly<{ day: number; color: string }>) {
  const { size, numeralScaleLimit } = useDayCircle()
  return <DayColumnContent><View testID="day-history-numeral" style={{ width: size, height: size, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}><Text maxFontSizeMultiplier={numeralScaleLimit} style={{ color, fontFamily: 'GeistMono_400Regular', fontSize: DAY_NUMERAL_FONT_SIZE, fontVariant: ['tabular-nums'] }}>{day}</Text></View></DayColumnContent>
}

function HistoryLoading() {
  const { t, i18n } = useTranslation()
  return <MonthGrid weekdayLabels={formatWeekdayLabels(i18n.language, 1)} gap={4} loadingLabel={t('habits.detail.loading')}>
    {Array.from({ length: 42 }, (_, index) => <View key={index} style={{ width: '100%', minHeight: MONTH_GRID_TARGET_MIN, alignItems: 'center' }}><DayCircleSkeleton /></View>)}
  </MonthGrid>
}

function History({ habit, logs, today, locale, weekStartsOn, tokens }: Readonly<{ habit: NormalizedHabit; logs: ReturnType<typeof useHabitLogs>['data']; today: Date; locale: string; weekStartsOn: 0 | 1; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  const [month, setMonth] = useState(startOfMonth(today))
  const { displayClock } = useTimeFormat()
  const loaded = isHabitHistoryMonthLoaded(month, today)
  const days = buildHabitHistoryMonth(habit, loaded ? logs ?? [] : [], month, today, weekStartsOn)
  const label = formatLocaleDate(month, locale, { month: 'long', year: 'numeric' })
  const weekdayLabels = formatWeekdayLabels(locale, weekStartsOn)
  const words = { none: t('habits.detail.missedWord'), partial: t('habits.detail.missedWord'), full: t('habits.detail.doneWord'), notScheduled: t('habits.detail.notScheduledWord'), of: t('habits.detail.ofWord'), today: t('habits.detail.todayWord'), readOnly: t('habits.detail.readOnlyWord') }
  const changeMonth = (offset: number) => {
    setMonth((value) => addMonths(value, offset))
  }
  return (
    <Surface>
      <View style={styles.sectionHeader}><SectionTitle color={tokens.fg1}>{t('habits.detail.history')}</SectionTitle><View style={styles.historyActions}><ActionRow><PillButton variant="ghost" size="sm" iconOnly label={t('habits.detail.previousMonth')} disabled={!canNavigateHabitHistoryBack(month, habit.createdAtUtc)} onClick={() => changeMonth(-1)}><ChevronLeft size={20} color={tokens.fg1} /></PillButton><Text style={[styles.summary, { flex: 1, textAlign: 'center', color: tokens.fg3 }]}>{capitalizeFirstLetter(label)}</Text><PillButton variant="ghost" size="sm" iconOnly label={t('habits.detail.nextMonth')} disabled={!canNavigateHabitHistoryForward(month, today)} onClick={() => changeMonth(1)}><ChevronRight size={20} color={tokens.fg1} /></PillButton></ActionRow></View></View>
      <View><MonthGrid weekdayLabels={weekdayLabels} gap={4} label={t('habits.detail.calendarLabel', { month: label })}>{days.map((day) => {
        const dateLabel = formatLocaleDate(day.date, locale, { dateStyle: 'full' })
        const cellLabel = day.loggedAt
          ? t('habits.detail.loggedAt', {
              date: dateLabel,
              time: displayClock(day.loggedAt),
            })
          : dateLabel
        if (day.outcome === 'future' || day.outcome === 'unavailable') {
          const outcomeWord = day.outcome === 'future' ? t('habits.detail.futureWord') : t('habits.detail.unavailableWord')
          return (
            <View
              key={day.dateStr}
              accessibilityRole="image"
              accessibilityElementsHidden={day.outsideMonth}
              importantForAccessibility={day.outsideMonth ? 'no-hide-descendants' : 'auto'}
              accessibilityLabel={day.outsideMonth ? undefined : `${cellLabel}, ${outcomeWord}, ${t('habits.detail.readOnlyWord')}`}
              style={{ width: '100%', minHeight: MONTH_GRID_TARGET_MIN, alignItems: 'center', justifyContent: 'center', opacity: day.outsideMonth ? 0 : 1 }}
            >
              <HistoryNumeral day={day.day} color={tokens.fg3} />
            </View>
          )
        }
        return <DayCell key={day.dateStr} day={day.day} done={day.outcome === 'full' ? 1 : 0} scheduled={day.outcome === 'not-scheduled' ? 0 : 1} outsideMonth={day.outsideMonth} today={day.today} label={cellLabel} words={words} habitHistory />
      })}</MonthGrid></View>
    </Surface>
  )
}

function useHabitRescue({ habitId, isBadHabit, slipping, overdue, hasPro, locale }: Readonly<{ habitId: string; isBadHabit: boolean; slipping: boolean; overdue: boolean; hasPro: boolean; locale: string }>) {
  const eligible = !isBadHabit && slipping && overdue
  const query = useRescheduleSuggestion({ habitId, locale, enabled: eligible && hasPro })
  return { query, open: eligible && extractBackendErrorCode(query.error) !== 'HABIT_NOT_OVERDUE' }
}

function SlippingLine({ visible, metrics, createdAtUtc, today, timeZone, tokens }: Readonly<{ visible: boolean; metrics: HabitMetrics | undefined; createdAtUtc: string; today: Date; timeZone: string | null | undefined; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  const guided = useFlag('orbit_guided_flows')
  if (!visible || (!guided && !metrics)) return null
  const text = guided || !metrics
    ? t('habits.detail.orbit.slippingLine')
    : t('habits.detail.slippingLine', { days: getHabitDaysWithoutLog(metrics, createdAtUtc, today, timeZone), streak: metrics.currentStreak, limit: HABIT_SLIPPING_RATE_LIMIT })
  return <Text style={[styles.rescueBody, { color: tokens.fg2 }]}>{text}</Text>
}

function renderRescueProposalValues(suggestion: RescheduleSuggestion, labels: ReturnType<typeof buildRescheduleProposalLabels>, finePrint: string, tokens: ReturnType<typeof createTokensV2>) {
  return <>
          <View style={styles.rescueValues}>
            <Text testID="rescue-proposed-schedule" style={styles.rescueDate}>{labels.dateLabel}{labels.timeLabel ? ` · ${labels.timeLabel}` : ''}</Text>
            {labels.scheduleLabel ? <Text style={[styles.rescueSchedule, { color: tokens.fg2 }]}>{labels.scheduleLabel}</Text> : null}
          </View>
          <Text style={[styles.rescueBody, { color: tokens.fg2 }]}>{suggestion.rationale}</Text>
          <Text style={[styles.rescueFinePrint, { color: tokens.fg3 }]}>{finePrint}</Text>
  </>
}

function RescheduleBlock({ habit, rescue: { query, open }, hasPro, locale, today, tokens, scheduleEditing, returnFocus, onAccepted }: Readonly<{ habit: NormalizedHabit; rescue: ReturnType<typeof useHabitRescue>; hasPro: boolean; locale: string; today: Date; tokens: ReturnType<typeof createTokensV2>; scheduleEditing: boolean; returnFocus: () => void; onAccepted: (dateLabel: string) => void }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const updateHabit = useUpdateHabit()
  const { showError } = useAppToast()
  const { displayTime } = useTimeFormat()
  const [dismissed, setDismissed] = useAccountScopedState(false)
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
    setDismissed(true)
    returnFocus()
  }
  const actionVariant = scheduleEditing ? 'ghost' : 'primary'
  const card = [styles.rescueCard, { backgroundColor: tokens.bgCard, outlineColor: tokens.hairlineGhost }]
  const notNow = <PillButton variant="ghost" size="sm" disabled={updateHabit.isPending} onClick={close}>{t('habits.reschedule.dismiss')}</PillButton>
  if (!hasPro) {
    return (
      <View testID="rescue-free-card" style={card}>
        <View><Badge>{t('habits.detail.proGate')}</Badge></View>
        <Text style={[styles.rescueBody, { color: tokens.fg2 }]}>{t('habits.reschedule.freePrompt')}</Text>
        <View style={styles.rescueActions}><ActionRow>
          {notNow}
          {/* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Habit Detail.dc.html rsPro (D42) */}
          <PillButton accessibilityRole="link" variant={actionVariant} size="sm" onClick={() => router.push('/upgrade')}>{t('habits.reschedule.upgrade')}</PillButton>
        </ActionRow></View>
      </View>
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
      <View style={card}>
        <View accessible accessibilityLiveRegion="polite" style={styles.rescueContent}>{suggestion ? renderRescueProposalValues(suggestion, buildRescheduleProposalLabels(suggestion, { locale, today, translate: t, formatTime: displayTime }), t('habits.detail.rescheduleFinePrint'), tokens) : <RescueWait query={query} tokens={tokens} />}</View>
        <View style={styles.rescueActions}><ActionRow>
          {notNow}
          {suggestion ? <PillButton variant={actionVariant} size="sm" loading={updateHabit.isPending} onClick={() => void accept(suggestion)}>{t('habits.detail.rescheduleAccept')}</PillButton> : query.error ? <PillButton leadingIcon={<OrbitMascot size={16} reading={query.isFetching} />} loading={query.isFetching} loadingFace="icon" variant="ghost" size="sm" onClick={() => void query.refetch()}>{t('habits.reschedule.suggestDate')}</PillButton> : null}
        </ActionRow></View>
      </View>
    </Proposed>
  )
}

function RescueWait({ query, tokens }: Readonly<{ query: Pick<ReturnType<typeof useRescheduleSuggestion>, 'error' | 'isPaused' | 'isFetching'>; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  const lineHoldsOrbit = useFlag('orbit_guided_flows')
  if (query.error) return <Text style={[styles.muted, { color: tokens.fg3 }]}>{t('habits.detail.rescheduleError')}</Text>
  if (query.isPaused) return <CapacityNotice message={t('shell.composer.offline.reason')} mascotState={lineHoldsOrbit ? undefined : 'descansando'} />
  if (!query.isFetching) return null
  return <View testID="rescue-loading-skeleton" style={styles.rescueWait}>
    {lineHoldsOrbit ? null : <View style={styles.rescueWaitMascot}><OrbitMascot size={48} state="pensando" /></View>}
    <View style={styles.rescueWaitRows}><Skeleton variant="habit-row" label={t('habits.reschedule.loading')} /><Skeleton variant="habit-row" grouped /></View>
  </View>
}

function FocusedRescheduleBlock(props: Readonly<Parameters<typeof RescheduleBlock>[0]>) {
  const isFocused = useIsFocused()
  return isFocused ? <RescheduleBlock {...props} /> : null
}

async function waitForQueuedDetailLog(response: unknown, toggleKey: string): Promise<void> {
  if (isQueuedResult(response)) {
    await waitForFirstWriteFinalization({ type: 'logHabit', dedupeKey: toggleKey })
  }
}

function CompletionBoundaryReason({ disabled, reason, tokens }: Readonly<{ disabled: boolean; reason?: string; tokens: ReturnType<typeof createTokensV2> }>) {
  if (!disabled || !reason) return null
  return <Text style={[styles.muted, { color: tokens.fg2, marginHorizontal: SPACING.s16, marginBottom: SPACING.s16 }]}>{reason}</Text>
}

function LogDateError({ visible, tokens }: Readonly<{ visible: boolean; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  return <View accessibilityLiveRegion="polite">{visible ? <Text style={[styles.muted, { color: tokens.statusBadText, marginHorizontal: SPACING.s16 }]}>{t('habits.detail.logDateUnavailable')}</Text> : null}</View>
}

function HabitDetailNavigation({ parentId, onBack, titleIsHeading = false }: Readonly<{ parentId?: string | null; onBack: () => void; titleIsHeading?: boolean }>) {
  const { t } = useTranslation()
  return <View style={styles.navigation}><AppBar title={t('habits.detail.screenTitle')} titleIsHeading={titleIsHeading} onBack={onBack}
    backLabel={t(parentId ? 'common.backToParentHabit' : 'common.backToToday')} /></View>
}

export function HabitDetailScreen({ habitId, date, fromToday = false, parentId }: Readonly<HabitDetailScreenProps>) {
  const { t } = useTranslation()
  const router = useRouter()
  const { profile, isError, refetch } = useProfile()
  if (!profile) {
    return <FlowShell nav={false} mode="detail" header={<HabitDetailNavigation parentId={parentId} titleIsHeading onBack={() => {
      if (parentId || fromToday) router.back()
      else router.replace(date ? { pathname: '/(tabs)', params: { date } } : '/(tabs)')
    }} />}>
      {isError
        ? <HabitDetailLoadError message={t('common.error')} retryLabel={t('habits.detail.retry')} onRetry={() => void refetch()} />
        : <View accessible accessibilityRole="progressbar" accessibilityLabel={t('profile.loading')} accessibilityState={{ busy: true }} style={[styles.content, styles.profileLoading]}>
            <Skeleton variant="habit-row" grouped />
            <Skeleton variant="stat-tile" grouped />
            <HistoryLoading />
          </View>}
    </FlowShell>
  }
  return <HabitDetailContent habitId={habitId} date={date} fromToday={fromToday} parentId={parentId} profile={profile} />
}

function HabitDetailContent({ habitId, date, fromToday = false, parentId, profile }: Readonly<HabitDetailScreenProps & { profile: NonNullable<ReturnType<typeof useProfile>['profile']> }>) {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  const [stripWidth, setStripWidth] = useState(0)
  const router = useRouter()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const todayStr = useCurrentDate(profile.timeZone)
  const today = useMemo(() => parseAPIDate(todayStr), [todayStr])
  const dateStr = date ?? todayStr
  const selectedDate = useMemo(() => parseAPIDate(dateStr), [dateStr])
  const detailQuery = useHabitDetail(habitId)
  const logsQuery = useHabitLogs(habitId)
  const metricsQuery = useHabitMetrics(habitId)
  const habitsQuery = useHabits({
    dateFrom: dateStr,
    dateTo: dateStr,
    includeOverdue: dateStr === todayStr,
    includeGeneral: true,
  }, { completeDay: true })
  const todayHabitsQuery = useHabits({
    dateFrom: todayStr,
    dateTo: todayStr,
    includeOverdue: true,
    includeGeneral: true,
  }, { completeDay: true })
  const cachedHabitsQuery = useHabits({}, { enabled: needsHabitDetailListFallback(detailQuery.data, todayHabitsQuery.data?.habitsById) })
  const logHabit = useLogHabit()
  const updateChecklist = useUpdateChecklist()
  const deleteHabit = useDeleteHabit()
  const { showError } = useAppToast()
  const [editOpen, setEditOpen] = useAccountScopedState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmAction>(null)
  const resultHost = useHabitDetailResult(() => router.replace({ pathname: '/(tabs)', params: { date: dateStr } }))
  const [pendingDateLog, setPendingDateLog] = useState<{ habitId: string; intent: 'log' | 'unlog'; date: string; name: string; permanent: boolean } | null>(null)
  const [invalidLogDate, setInvalidLogDate] = useState<{ date: string; habitId: string } | null>(null)
  const [childToDelete, setChildToDelete] = useState<string | null>(null)
  const pendingToggleKeysRef = useRef(new Set<string>())
  const stripLabelRef = useRef<Text>(null)
  const focusStrip = () => {
    const tag = findNodeHandle(stripLabelRef.current)
    if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag)
  }
  const habit = useMemo(() => {
    if (!detailQuery.data) return null
    const merged = mergeHabitDetailWithScopedHabit(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), dateStr, habitsQuery.data?.habitsById.get(habitId))
    return parentId ? { ...merged, parentId } : merged
  }, [cachedHabitsQuery.data, dateStr, detailQuery.data, habitId, habitsQuery.data, parentId])
  const relationshipControlsAvailable = detailQuery.data ? hasAuthoritativeHabitRelationshipState(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), habitsQuery.data?.habitsById.get(habitId)) : false
  const logs = logsQuery.data ?? []
  const logged = logs.some((entry) => entry.date === dateStr && entry.value > 0)
  const completed = habit ? isHabitCompletedOnDate(habit, logs, dateStr, profile.weekStartDay) : false
  const summary = habit ? computeHabitFrequencyLabel(habit, t) : null
  const language = profile.language ?? i18n.language
  const strip = habit ? buildHabitStripModel(habit, logs, today, language, profile.weekStartDay) : null
  const slipping = habit ? isHabitSlipping(habit, metricsQuery.data ?? null, logs, today, profile.timeZone) : false
  const overdue = todayHabitsQuery.data?.habitsById.get(habitId)?.isOverdue === true
  const cleanDays = resolveDetailCleanDays(habit, todayHabitsQuery.data?.habitsById.get(habitId), logs, todayStr)
  const hasPro = profile.hasProAccess
  const rescue = useHabitRescue({ habitId, isBadHabit: habit?.isBadHabit === true, slipping, overdue, hasPro, locale: language })
  const dueTime = displayTime(habit?.dueTime)
  const headerSummary = buildHabitDetailHeaderSummary(summary, habit?.dueTime ?? null, dueTime)
  const boundary = getTodayBoundary(dateStr, todayStr)
  const completionDisabled = isHabitDetailCompletionDisabled(habit, dateStr, todayStr)
  const completionReason = boundary === 'read-only'
    ? t('habits.todayBoundary.readOnly')
    : boundary === 'future' ? t('habits.todayBoundary.future') : undefined
  const back = useCallback(() => {
    if (parentId) router.back()
    else if (fromToday) router.back()
    else router.replace({ pathname: '/(tabs)', params: { date: dateStr } })
  }, [dateStr, fromToday, parentId, router])
  const runWrite = useCallback(async (write: () => Promise<unknown>, errorMessage: string): Promise<boolean> => {
    try {
      await write()
      return true
    } catch {
      showError(errorMessage)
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
    const toggleKey = `habit-toggle:${targetHabitId}:${dateStr}`
    const pendingToggleKeys = pendingToggleKeysRef.current
    if (
      pendingToggleKeys.has(toggleKey) ||
      findUnfinalizedFirstWrite({ type: 'logHabit', dedupeKey: toggleKey })
    ) return false

    pendingToggleKeys.add(toggleKey)
    onStart?.()
    let mutationCompleted = false
    try {
      const response = await logHabit.mutateAsync({ habitId: targetHabitId, date: dateStr, intent })
      mutationCompleted = true
      await waitForQueuedDetailLog(response, toggleKey)
      return true
    } catch (error) {
      if (mutationCompleted) showError(getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.detail.logError'), t('common.dismiss'))
      return false
    } finally {
      pendingToggleKeys.delete(toggleKey)
    }
  }
  const setItems = (items: ChecklistItem[]) => runWrite(
    () => updateChecklist.mutateAsync({ habitId, items }),
    t('habits.detail.checklistError'),
  )
  const toggleItem = async (index: number) => {
    if (!habit) return
    const items = habit.checklistItems.map((item, itemIndex) => itemIndex === index ? { ...item, isChecked: !item.isChecked } : item)
    if (await setItems(items) && items.length > 0 && items.every((item) => item.isChecked) && !logged && !completionDisabled) setConfirm('log')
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
  const openChild = (id: string) => router.push({ pathname: '/habits/[id]', params: { id, date: dateStr, parent: habitId, ...(fromToday ? { from: 'today' } : {}) } })
  const retryFailedQueries = () => {
    if (detailQuery.isError || !detailQuery.data) void detailQuery.refetch()
  }
  const childUnavailableReasonKey = getHabitDetailChildUnavailableReasonKey(
    habitsQuery.isError, habitsQuery.isLoading, !!habitsQuery.data,
  )
  const childUnavailableReason = t(childUnavailableReasonKey)

  const appBar = <HabitDetailNavigation parentId={parentId} titleIsHeading={detailQuery.isLoading || detailQuery.isError || !habit || !detailQuery.data} onBack={back} />
  if (detailQuery.isLoading) return <FlowShell nav={false} mode="detail" header={appBar}><View style={styles.content}><Skeleton variant="habit-row" label={t('habits.detail.loading')} /><Skeleton variant="stat-tile" label={t('habits.detail.loading')} /><HistoryLoading /></View></FlowShell>
  if (detailQuery.isError || !habit || !detailQuery.data) return <FlowShell nav={false} mode="detail" header={appBar}><HabitDetailUnavailable result={resultHost.result} habitDeleted={resultHost.habitDeleted} onSeeToday={resultHost.seeToday} onClose={resultHost.close}><HabitDetailLoadError message={t('habits.detail.loadError')} guidedMessage={t('habits.detail.orbit.loadError')} offlineMessage={t('offline.description')} error={detailQuery.error} retryLabel={t('habits.detail.retry')} onRetry={retryFailedQueries} /></HabitDetailUnavailable></FlowShell>

  const children = detailQuery.data.children.map((sourceChild) => {
    const child = normalizeDrillDetailChild(sourceChild, habit.id, dateStr)
    const scopedChild = getAvailableHabitDetailScopedChild(
      habitsQuery.data?.habitsById.get(child.id), habitsQuery.isError, habitsQuery.isLoading,
    )
    const model = buildHabitDetailChildDateModel(child, scopedChild, dateStr, todayStr, sourceChild)
    return {
      ...model,
      completionReason: model.dateStatusKey ? t(model.dateStatusKey) : getHabitDetailChildCompletionReason(scopedChild, completionReason, childUnavailableReason),
      completionStatusUnavailable: scopedChild === undefined || model.dateStatusKey !== undefined,
    }
  })
  const subHabitCreation = <ListRow placement="column" icon={<Plus size={24} color={tokens.fg1} />} title={t('habits.detail.addSubHabit')} chevron={false} onClick={() => setCreateOpen(true)} />
  const childProgress = computeHabitDayProgress(
    children.filter((child) => !child.completionStatusUnavailable).map((child) => child.habit),
    (child) => hasHabitScheduleOnDate(child, dateStr),
  )
  const headerProgress = childProgress.total > 0
    ? childProgress.done / childProgress.total * 100
    : undefined

  return (
    <FlowShell nav={false} mode="detail" header={appBar}>
      <View testID="habit-detail-content" style={styles.content}>
      <View>
        <Header habit={habit} cleanDays={cleanDays} summary={headerSummary} completed={completed} logged={logged} overdue={habitsQuery.data?.habitsById.get(habitId)?.isOverdue ?? habit.isOverdue} progress={headerProgress} tokens={tokens} onEdit={() => setEditOpen(true)} onLog={() => { void writeLog(habitId, logged ? 'unlog' : 'log') }} completionDisabled={completionDisabled} completionReason={completionReason} />
        <LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === habitId} tokens={tokens} />
        <CompletionBoundaryReason disabled={completionDisabled} reason={completionReason} tokens={tokens} />
        <HabitDueDate habit={habit} language={language} />

      </View>
      <HabitDetailOrbitLine habit={habit} days={strip?.days} thinking={rescue.open && hasPro && rescue.query.isLoading} />
      {habit.repeatReminder || habit.nextReminderAtUtc ? <RepeatReminderDetail habit={habit} logs={logs} /> : null}
      <HabitChecklist items={habit.checklistItems} interactive onToggle={(index) => void toggleItem(index)} onReset={() => { void setItems(habit.checklistItems.map((item) => ({ ...item, isChecked: false }))) }} />
      {children.length > 0 ? <Surface>
        <SectionTitle color={tokens.fg1}>{t('habits.detail.inside')}</SectionTitle>
        <DayHabitsStatus reasonKey={childUnavailableReasonKey} onRetry={() => { void habitsQuery.refetch() }} tokens={tokens} />
        <View testID="detail-children" accessibilityState={{ busy: habitsQuery.isLoading }}>{children.map(({ habit: child, dateStatusKey, completionReadOnly, completionReason: childCompletionReason, completionStatusUnavailable }) => <View key={child.id}><HabitRow habit={child} selectedDate={selectedDate} today={todayStr} completionReadOnly={completionReadOnly} completionReason={childCompletionReason} completionStatusUnavailable={completionStatusUnavailable} depth={1} actions={{ onLog: () => { void writeLog(child.id, 'log') }, onUnlog: () => { void writeLog(child.id, 'unlog') }, onDetail: () => openChild(child.id), onDelete: () => { setChildToDelete(child.id); setConfirm('delete-child') } }} /><LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === child.id} tokens={tokens} /><UnscheduledChildReason reason={dateStatusKey ? undefined : childCompletionReason} notScheduledReason={t('calendar.dayCell.notScheduled')} tokens={tokens} /></View>)}</View>
        {subHabitCreation}
      </Surface> : subHabitCreation}
        {strip ? <View testID="habit-detail-strip-section" onLayout={(event) => setStripWidth(event.nativeEvent.layout.width)} style={styles.stripSection}><Text ref={stripLabelRef} style={[styles.stripLabel, { color: tokens.fg3 }]}>{t('habits.detail.lastThirtyDays')}</Text><DayStrip scope="habit" days={strip.days} labels={strip.labels} label={t('habits.detail.lastThirtyDays')} size={habitStripCellSize(stripWidth)} words={{ done: t('habits.detail.doneWord'), missed: t('habits.detail.missedWord'), notScheduled: t('habits.detail.notScheduledWord') }} /><SlippingLine visible={rescue.open} metrics={metricsQuery.data} createdAtUtc={habit.createdAtUtc} today={today} timeZone={profile.timeZone} tokens={tokens} /></View> : null}
      <FocusedRescheduleBlock key={habit.id} habit={habit} rescue={rescue} hasPro={hasPro} locale={language} today={today} tokens={tokens} scheduleEditing={editOpen} returnFocus={focusStrip} onAccepted={resultHost.rescheduled} />
      <HabitDetailReviewRow habit={habit} />
      <View style={{ gap: 12 }}><ListRow placement="column" icon={disclosureIcon(detailsOpen)} title={t(disclosureLabel(detailsOpen))} expanded={detailsOpen} controls="habit-detail-fields" chevron={false} onClick={() => setDetailsOpen((value) => !value)} /><View nativeID="habit-detail-fields" style={{ gap: 24, display: detailsOpen ? 'flex' : 'none' }}>
      <Metrics visible={shouldShowHabitMetrics(habit)} loading={metricsQuery.isLoading} error={metricsQuery.isError} metrics={metricsQuery.data} isBadHabit={habit.isBadHabit} cleanDays={cleanDays} tokens={tokens} />
      <ReminderReadout habit={habit} tokens={tokens} />
      <History habit={habit} logs={logsQuery.data} today={today} locale={language} weekStartsOn={profile.weekStartDay} tokens={tokens} />
        <HabitDetailFields key={habit.id} habit={habit} summary={summary} />
      </View></View>
      <DateRow label={t('habits.detail.startedOn')} value={formatLocaleDate(getHabitDisplayStartDate(habit), language, { dateStyle: 'medium' })} />
      <ListRow placement="column" icon={<Trash2 size={24} color={tokens.statusBad} />} title={t('habits.detail.delete')} danger chevron={false} onClick={() => setConfirm('delete')} />
      <EditHabitModal open={editOpen} onClose={() => setEditOpen(false)} habit={habit} relationshipFieldsLoaded={relationshipControlsAvailable} parentIsGeneral={inheritedGeneralLock(habit)} onSaved={async () => { await detailQuery.refetch() }} />
      <CreateHabitModal open={createOpen} onClose={() => setCreateOpen(false)} initialDate={dateStr} parentHabit={habit} />
      <ChecklistCompletePrompt open={confirm === 'log'} name={habit.title} onCancel={() => setConfirm(null)} onConfirm={() => { void confirmLog() }} />
      <LogDatePrompt pending={pendingDateLog} fallbackName={habit.title} fallbackDate={dateStr} language={language} onCancel={() => setPendingDateLog(null)} onConfirm={() => {
        const pending = pendingDateLog
        setPendingDateLog(null)
        if (pending?.date === dateStr) void writeLog(pending.habitId, pending.intent, true)
      }} />
      <ConfirmSheet open={confirm === 'delete'} title={t('habits.deleteConfirmTitle')} message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')} destructive onCancel={() => setConfirm(null)} onConfirm={() => { void confirmDelete() }} />
      <ConfirmSheet open={confirm === 'delete-child'} title={t('habits.deleteConfirmTitle')} message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')} destructive onCancel={() => { setConfirm(null); setChildToDelete(null) }} onConfirm={() => { void confirmChildDelete() }} />
      <HabitDetailResultDialog result={resultHost.result} onSeeToday={resultHost.seeToday} onClose={resultHost.close} />
    </View>
    </FlowShell>
  )
}

const styles = StyleSheet.create({
  reminders: { gap: 4 },
  reminderHeading: { fontFamily: 'Geist_500Medium', fontSize: 14 },
  reminderRow: { flexDirection: 'row', alignItems: 'center', minHeight: 32, gap: 8 },
  reminderTime: { fontFamily: 'GeistMono_400Regular', fontSize: 14, fontVariant: ['tabular-nums'] },
  stripSection: { gap: 8 },
  stripLabel: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16 },
  navigation: { alignSelf: 'center', width: '100%', maxWidth: 652 },
  content: { alignSelf: 'center', width: '100%', maxWidth: 620, gap: 24 },
  summary: { fontFamily: 'GeistMono_400Regular', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  profileLoading: { gap: 16 },
  surface: { gap: 8 },
  header: { gap: 8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerSpacer: { flex: 1 },
  headerCopy: { width: '100%', minWidth: 0, gap: 8 },
  cleanDays: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'] },
  muted: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  sectionTitle: { fontFamily: 'Geist_500Medium', fontSize: 14, lineHeight: 24 },
  sectionHeader: { gap: 8 },
  dayHabitsStatus: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: SPACING.s12 },
  dayHabitsSkeleton: { width: '50%', height: 20 },
  childReason: { alignSelf: 'flex-end', paddingTop: SPACING.s4 + INTERACTION_FILL_CLEARANCE, paddingRight: SPACING.s12, paddingBottom: SPACING.s8 },
  historyActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statCard: { padding: SPACING.s24, borderRadius: 20 },
  statRing: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 20, borderWidth: 1 },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 8, minHeight: 48, paddingVertical: SPACING.s8 },
  statLabel: { flexGrow: 1, flexShrink: 1, fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  statValueSlot: { marginStart: 'auto', flexShrink: 0, maxWidth: '100%', alignItems: 'flex-end' },
  statValueLine: { flexDirection: 'row', alignItems: 'baseline' },
  statValueStrut: { width: 0, opacity: 0 },
  statValueSizer: { height: 0, opacity: 0 },
  statValue: { minWidth: 0, textAlign: 'right', fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 22, lineHeight: 28.6, fontVariant: ['tabular-nums'] },
  statValueSkeleton: { width: 48, height: 22, alignSelf: 'center' },
  headerMetadata: { paddingTop: SPACING.s12 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { minWidth: 0, maxWidth: '100%', borderWidth: 1, borderRadius: 8 },
  rescueCard: { gap: 12, padding: SPACING.s24, borderRadius: radius.xl, ...insetHairlineRing },
  rescueContent: { gap: 12 },
  rescueWait: { gap: 12 },
  rescueWaitMascot: { alignSelf: 'flex-start' },
  rescueWaitRows: { gap: 8 },
  rescueValues: { gap: 4 },
  rescueDate: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'] },
  rescueSchedule: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  rescueBody: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 22 },
  rescueFinePrint: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 18 },
  rescueActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
