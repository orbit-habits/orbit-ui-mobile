import { RepeatReminderDetail } from './repeat-reminder-detail'
import { IconButton } from '@/components/ui/icon-button'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { DescriptionCopyButton } from './description-copy-button'
import { ActionRow } from '@/components/ui/action-row'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Linking, Pressable, StyleSheet, Text, View, findNodeHandle } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useIsFocused, useRouter } from 'expo-router'
import { useBackLabel } from '@/hooks/use-back-label'
import { addMonths, startOfMonth } from 'date-fns'
import { INTERACTION_FILL_CLEARANCE, SPACING, MONTH_GRID_TARGET_MIN, resolveResponsiveTypeRole, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { SIZES } from '@/components/kit/sizes'
import {
  agreeHourArticle,
  buildHabitDetailMenuItems,
  splitDescriptionLinks,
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
  buildHabitKidMeta, computeHabitDayProgress, computeHabitRowNextDueHint,
  computeHabitFrequencyLabel,
  formatLocaleDate,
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
  isHabitSlipping,
  mergeHabitDetailWithScopedHabit,
  resolveDetailCleanDays,
  normalizeDrillDetailChild,
  parseAPIDate,
  habitActivityName,
  shouldShowHabitMetrics,
  getHabitTypeLabelKey,
  type HabitFlowStepKey,
  isMissingResourceError,
  titleLineRatio,
} from '@orbit/shared/utils'
import type { ChecklistItem, HabitDetail, NormalizedHabit, RescheduleSuggestion } from '@orbit/shared/types/habit'
import { useAccountGeneration, useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { PageScreen } from '@/components/kit/screens'
import { HabitMark } from '@/components/kit/habit-mark'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { TopBar, TopTool } from '@/components/kit/top-bar'
import { PassedName, usePassedTitle, type PassedTitle } from '@/components/kit/passed-name'
import { usePaperTokens } from '@/components/kit/paper'
import { useScreen } from '@/components/kit/use-screen'
import * as Menu from '@/components/ui/dropdown-menu'
import { Sheet } from '@/components/ui/sheet'
import { RescheduleSheet } from './reschedule-sheet'
import { MoveParentHost } from './move-parent-host'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useSkipWithQuestion } from '@/hooks/use-skip-with-question'
import { useDuplicateHabit } from '@/hooks/use-duplicate-habit'
import { sceneObjectOf } from '@orbit/shared/utils/scene-object'
import { Badge } from '@/components/ui/badge'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { ChecklistCompletePrompt, LogDatePrompt, type PendingDateLog } from '@/components/habits/habit-detail-prompts'
import { useDeclarePageComposerSlot, type PageComposerSlot } from '@/stores/page-composer-slot'
import { HabitDetailLoadError } from '@/components/habits/habit-detail-load-error'
import { DayCell } from '@/components/dates/day-cell'
import { DayColumnContent } from '@/components/dates/day-column-content'
import { DAY_NUMERAL_FONT_SIZE, useDayCircle } from '@/components/dates/day-circle-size'
import { DayCircle } from '@/components/kit/day-circle'
import { Lead } from '@/components/kit/words'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { dueTimeInstant } from '@orbit/shared/utils/repeat-reminders'
import { Fact, Facts } from '@/components/kit/facts'
import type { HabitRing as HabitRingModel } from '@orbit/shared/utils/habit-detail-flow'
import { ListRow } from '@/components/ui/list-row'
import { HabitDetailOrbitLine, useHabitAsk } from '@/components/habits/habit-detail-orbit-line'
import { HabitDetailResultDialog, useHabitDetailResult } from '@/components/habits/habit-detail-result'
import { MonthGrid } from '@/components/dates/month-grid'
import { PillButton } from '@/components/ui/pill-button'
import { Band } from '@/components/kit/band'
import { Skeleton } from '@/components/ui/skeleton'
import { Check, Clock, ChevronLeft, ChevronRight, MoreVertical, Pencil, RefreshCw } from '@/components/ui/icons'
import { CreateHabitModal } from './create-habit-modal'
import { HabitDetailFields } from './habit-detail-fields'
import { EditHabitModal } from './edit-habit-modal'
import { HabitChecklist } from './habit-checklist'
import { LogTimeSheet } from './log-time-sheet'
import { HabitKidRow } from './habit-kid-row'
import { useHabitDetail, useHabitLogs, useHabitMetrics, useHabits } from '@/hooks/use-habit-queries'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { isQueuedResult } from '@/lib/offline-mutations'
import { findUnfinalizedFirstWrite, waitForFirstWriteFinalization } from '@/lib/offline-queue'
import { useProfile } from '@/hooks/use-profile'
import { useAppToast } from '@/hooks/use-app-toast'
import { useRescheduleSuggestion } from '@/hooks/use-reschedule-suggestion'
import { useTimeFormat } from '@/hooks/use-time-format'
import { createTokensV2, kitType, responsiveTypeStyle } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'
import { ToolPill } from '@/components/kit/tool-pill'

type ConfirmAction = 'delete' | 'log' | 'duplicate' | null

interface HabitDetailScreenProps {
  habitId: string
  date?: string | null
  parentId?: string | null
}

function Surface({ children }: Readonly<{ children: React.ReactNode }>) {
  return <View style={styles.surface}>{children}</View>
}

function RetryLine({ words, onRetry, tokens }: Readonly<{ words: string; onRetry: () => void; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  return <View style={styles.dayHabitsStatus}><Text style={[styles.muted, { color: tokens.fg2 }]}>{words}</Text><IconButton label={t('habits.detail.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton></View>
}

function DayHabitsStatus({ reasonKey, onRetry, tokens }: Readonly<{ reasonKey: ReturnType<typeof getHabitDetailChildUnavailableReasonKey>; onRetry: () => void; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  if (reasonKey === 'calendar.dayCell.notScheduled') return null
  if (reasonKey === 'habits.detail.dayHabitsLoading') return <View testID="day-habits-skeleton" style={styles.dayHabitsWait}><Skeleton variant="fill" label={t(reasonKey)} /></View>
  return <RetryLine words={t(reasonKey)} onRetry={onRetry} tokens={tokens} />
}

function UnscheduledChildReason({ reason, notScheduledReason, tokens }: Readonly<{ reason?: string; notScheduledReason: string; tokens: ReturnType<typeof createTokensV2> }>) {
  if (reason !== notScheduledReason) return null
  return <Text style={[styles.muted, styles.childReason, { color: tokens.fg2 }]}>{reason}</Text>
}

function metricRate(metrics: ReturnType<typeof useHabitMetrics>['data'] | null) {
  return metrics && metrics.hasRate !== false ? `${Math.round(metrics.monthlyCompletionRate)}%` : '-'
}

function Metrics({ onOpen, onRetry, visible, loading, error, metrics, isBadHabit, cleanDays }: Readonly<{ onOpen: () => void; onRetry: () => void; visible: boolean; loading: boolean; error: boolean; metrics: ReturnType<typeof useHabitMetrics>['data']; isBadHabit: boolean; cleanDays: number | null }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  if (!visible) return null
  const known = metrics && (metrics.totalCompletions > 0 || isBadHabit) ? metrics : null
  const values = error
    ? (cleanDays === null ? [] : [{ label: t('habits.detail.daysFree'), value: String(cleanDays) }])
    : [
        { label: t(isBadHabit ? 'habits.detail.daysFree' : 'habits.detail.currentStreak'), value: String(cleanDays ?? known?.currentStreak ?? 0) },
        { label: t('habits.detail.longestStreak'), value: String(known?.longestStreak ?? 0) },
        { label: t('habits.detail.monthlyRate'), value: metricRate(known) },
      ]
  const name = loading ? t('habits.detail.history') : habitActivityName(t('habits.detail.history'), values)
  return (
    <View testID="habit-detail-stat-card" accessible={loading} accessibilityRole={loading ? 'progressbar' : undefined} accessibilityLabel={loading ? t('common.loading') : undefined}>
      {values.length > 0 ? <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onOpen}><Facts>{values.map((item) => <Fact key={item.label} label={item.label} value={loading ? '...' : item.value} />)}</Facts></Pressable> : null}
      {error ? <RetryLine words={t('habits.detail.metricsError')} onRetry={onRetry} tokens={tokens} /> : null}
    </View>
  )
}

function inheritedGeneralLock(habit: NormalizedHabit): boolean | null {
  return habit.parentId ? habit.isGeneral : null
}

function HabitDueDate({ habit, language }: Readonly<{ habit: NormalizedHabit; language: string }>) {
  const { t } = useTranslation()
  if (getHabitTypeLabelKey(habit) !== 'habits.form.typeTask' || !habit.dueDate) return null
  return <ListRow title={t('habits.form.taskDate')} readOnly value={formatLocaleDate(parseAPIDate(habit.dueDate), language, { dateStyle: 'medium' })} />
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
  return <View testID="habit-detail-description" style={styles.headerMetadata}>
    <View style={styles.descriptionHead}>
      <Text style={[styles.sectionTitle, { color: tokens.fg2 }]}>{t('habits.form.description')}</Text>
      <DescriptionCopyButton key={description} description={description} />
    </View>
    <Text testID="habit-description" selectable style={[styles.muted, { fontSize: 16, lineHeight: 24.8, color: tokens.fg2 }]}>{parts.some(({ href }) => href) ? parts.map(({ text, href, offset }) => href ? <Text key={offset} selectable accessibilityRole="link" accessibilityLabel={text} onPress={() => { void openLink(href) }} style={{ color: tokens.fg1, textDecorationLine: 'underline' }}>{text}</Text> : text) : description}</Text>
    <Text accessibilityLiveRegion="polite" style={failedLink ? [styles.muted, { color: tokens.statusBadText }] : { position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>{failedLink ? t('habits.detail.linkError') : ''}</Text>
    {failedLink ? <View style={{ alignItems: 'flex-start' }}><IconButton edge="start" label={t('common.retry')} onClick={() => { void openLink(failedLink) }}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton></View> : null}
  </View>
}

function ringSize(width: number): number {
  return width < 390 ? 190 : 225
}

const DETAIL_COLUMN = 620

function KidsSky({ size }: Readonly<{ size: number }>) {
  const sky = useSceneAnchor('sky')
  return <View ref={sky} collapsable={false} style={{ height: size }} />
}

function RingCentre({ cleanDays, emoji, title, hasObject, color, compactSize }: Readonly<{ cleanDays: number | null; emoji?: string | null; title: string; hasObject: boolean; color: string; compactSize?: number }>) {
  if (cleanDays !== null) {
    const compactType = compactSize === undefined ? null : { fontSize: compactSize * 0.38, lineHeight: compactSize * 0.42, letterSpacing: -3 }
    return <Text accessible={false} style={[kitType.ringNumber, styles.centre, compactType, { color }]}>{cleanDays}</Text>
  }
  return hasObject ? null : <View style={styles.centre}><HabitMark emoji={emoji} title={title} size="ring" /></View>
}

function HeaderActions({ logged, isBadHabit, canUseReminderTime, completionDisabled, tokens, onLog, onUseReminderTime }: Readonly<{ logged: boolean; isBadHabit: boolean; canUseReminderTime: boolean; completionDisabled: boolean; tokens: ReturnType<typeof createTokensV2>; onLog: () => void; onUseReminderTime: () => void }>) {
  const { t } = useTranslation()
  return <ActionRow>
    <PillButton variant={logged || isBadHabit ? 'ghost' : 'primary'} disabled={completionDisabled} leadingIcon={logged || isBadHabit ? undefined : <Check size={20} strokeWidth={3} color={tokens.fgOnPrimary} />} onPress={onLog}>{logged ? t('habits.detail.undoLog') : t(isBadHabit ? 'habits.actions.logSlip' : 'habits.logHabit')}</PillButton>
    {canUseReminderTime && !logged ? <ToolPill icon={Clock} disabled={completionDisabled} onPress={onUseReminderTime}>{t('habits.useReminderTime')}</ToolPill> : null}
  </ActionRow>
}

function Header({ passedTitle, ring, emoji, hasObject, habit, cleanDays, line, logged, canUseReminderTime, tokens, onLog, onUseReminderTime, onOpenHistory, completionDisabled }: Readonly<{ passedTitle: PassedTitle; ring: HabitRingModel | null; emoji?: string | null; hasObject: boolean; habit: NormalizedHabit; cleanDays: number | null; line: string; logged: boolean; canUseReminderTime: boolean; tokens: ReturnType<typeof createTokensV2>; onLog: () => void; onUseReminderTime: () => void; onOpenHistory: () => void; completionDisabled: boolean }>) {
  const { t } = useTranslation()
  const { width, height, left, right } = useScreen()
  const compact = width > height && height < 520
  const size = compact ? Math.min(160, width * 0.28) : ringSize(width)
  const titleWidth = compact
    ? Math.min(width - left - right, DETAIL_COLUMN) - size - SPACING.s24
    : Math.min(width - 2 * SPACING.s16, DETAIL_COLUMN)
  const typeWidth = compact ? titleWidth : width
  const titleType = responsiveTypeStyle('habitTitle', typeWidth)
  const titleSize = resolveResponsiveTypeRole('habitTitle', typeWidth).size
  const takesThreeLines = titleLineRatio(habit.title) * titleSize > 2 * titleWidth
  const titleLineHeight = takesThreeLines ? titleSize * 1.4 : Math.round(titleSize * 1.12)
  const showHabitName = cleanDays === null
  const ringLabel = ring ? t(`habits.detail.ring.${ring.unit}`, { count: ring.count, every: ring.every }) : ''
  return (
    <View testID="habit-detail-header-row" style={styles.header}>
      <View style={[styles.header, compact && styles.compactHeader]}>
        <View style={compact ? { width: size } : undefined}>
          {ring ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('habits.detail.history')}, ${ringLabel}`} onPress={onOpenHistory}>
              <DayCircle days={ring.points} size={size} label={ringLabel}>
                <RingCentre cleanDays={cleanDays} emoji={emoji} title={habit.title} hasObject={hasObject} color={tokens.fg1} compactSize={compact ? size : undefined} />
              </DayCircle>
            </Pressable>
          ) : <KidsSky size={size} />}
        </View>
        <View onLayout={passedTitle.onBlockLayout} style={[styles.header, compact && styles.compactWords]}>
          <View style={styles.headerCopy}>
            <Text onLayout={passedTitle.onTitleLayout} accessibilityRole="header" accessibilityLabel={showHabitName ? habit.title : undefined} selectable style={[titleType, { color: tokens.fg1, lineHeight: titleLineHeight }]}>{showHabitName ? habit.title : t('habits.cleanDays', { count: cleanDays })}</Text>
            {!showHabitName && <Lead>{habit.title}</Lead>}
            {Boolean(line) && <Lead>{line}</Lead>}
          </View>
          <HeaderActions logged={logged} isBadHabit={habit.isBadHabit} canUseReminderTime={canUseReminderTime} completionDisabled={completionDisabled} tokens={tokens} onLog={onLog} onUseReminderTime={onUseReminderTime} />
        </View>
      </View>
      {habit.description ? <HabitDescription key={`${habit.id}:${habit.description}`} description={habit.description} tokens={tokens} /> : null}
    </View>
  )
}

function HistoryNumeral({ day, color }: Readonly<{ day: number; color: string }>) {
  const { size, numeralScaleLimit } = useDayCircle()
  return <DayColumnContent><View testID="day-history-numeral" style={{ width: size, height: size, flexShrink: 0, alignItems: 'center', justifyContent: 'center' }}><Text maxFontSizeMultiplier={numeralScaleLimit} style={{ color, fontFamily: 'Geist_400Regular', fontSize: DAY_NUMERAL_FONT_SIZE, fontVariant: ['tabular-nums'] }}>{day}</Text></View></DayColumnContent>
}

function LogsWait({ failed, onRetry }: Readonly<{ failed: boolean; onRetry: () => void }>) {
  const tokens = usePaperTokens()
  const { t } = useTranslation()
  if (failed) return <RetryLine words={t('habits.detail.logsError')} onRetry={onRetry} tokens={tokens} />
  return <View testID="logs-skeleton" style={styles.dayHabitsStatus}><View style={styles.dayHabitsSkeleton}><Skeleton variant="fill" label={t('common.loading')} /></View></View>
}

function LogsFailure({ failed, known, onRetry }: Readonly<{ failed: boolean; known: boolean; onRetry: () => void }>) {
  return failed && !known ? <LogsWait failed onRetry={onRetry} /> : null
}

function History({ habit, logs, today, locale, weekStartsOn }: Readonly<{ habit: NormalizedHabit; logs: ReturnType<typeof useHabitLogs>['data']; today: Date; locale: string; weekStartsOn: 0 | 1 }>) {
  const tokens = usePaperTokens()
  const { t } = useTranslation()
  const [month, setMonth] = useState(startOfMonth(today))
  const { displayClock } = useTimeFormat()
  const loaded = isHabitHistoryMonthLoaded(month, today)
  const days = buildHabitHistoryMonth(habit, loaded ? logs ?? [] : [], month, today, weekStartsOn)
  const label = formatLocaleDate(month, locale, { month: 'long', year: 'numeric' })
  const weekdayLabels = formatWeekdayLabels(locale, weekStartsOn)
  const words = { none: t('habits.detail.missedWord'), partial: t('habits.detail.missedWord'), full: t('habits.detail.doneWord'), notScheduled: t('habits.detail.notScheduledWord'), of: t('habits.detail.ofWord'), today: t('habits.detail.todayWord'), readOnly: t('habits.detail.readOnlyWord') }
  const wordsOf = (outcome: (typeof days)[number]['outcome']) => outcome === 'open' ? { ...words, notScheduled: t('habits.detail.openWord') } : outcome === 'done-elsewhere' ? { ...words, notScheduled: t('habits.detail.doneElsewhereWord') } : words
  const changeMonth = (offset: number) => {
    setMonth((value) => addMonths(value, offset))
  }
  return (
    <Surface>
      <View style={styles.sectionHeader}><View style={styles.historyActions}><Text style={[styles.summary, { flex: 1, color: tokens.fg1 }]}>{capitalizeFirstLetter(label)}</Text><View style={styles.historyArrows}><ActionRow><PillButton variant="ghost" size="sm" iconOnly label={t('habits.detail.previousMonth')} disabled={!canNavigateHabitHistoryBack(month, habit.createdAtUtc)} onClick={() => changeMonth(-1)}><ChevronLeft size={20} color={tokens.fg1} /></PillButton><PillButton variant="ghost" size="sm" iconOnly label={t('habits.detail.nextMonth')} disabled={!canNavigateHabitHistoryForward(month, today)} onClick={() => changeMonth(1)}><ChevronRight size={20} color={tokens.fg1} /></PillButton></ActionRow></View></View></View>
      <View><MonthGrid weekdayLabels={weekdayLabels} gap={4} label={t('habits.detail.calendarLabel', { month: label })}>{days.map((day) => {
        const dateLabel = formatLocaleDate(day.date, locale, { dateStyle: 'full' })
        const cellLabel = day.loggedAt
          ? agreeHourArticle(t('habits.detail.loggedAt', {
              date: dateLabel,
              time: displayClock(day.loggedAt),
            }))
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
        return <DayCell key={day.dateStr} day={day.day} done={day.outcome === 'full' ? 1 : 0} scheduled={day.outcome === 'full' || day.outcome === 'none' ? 1 : 0} future={day.outcome === 'open'} outsideMonth={day.outsideMonth} today={day.today} label={cellLabel} words={wordsOf(day.outcome)} habitHistory />
      })}</MonthGrid></View>
    </Surface>
  )
}

function useHabitRescue({ habitId, isBadHabit, slipping, overdue, hasPro, locale }: Readonly<{ habitId: string; isBadHabit: boolean; slipping: boolean; overdue: boolean; hasPro: boolean; locale: string }>) {
  const eligible = !isBadHabit && slipping && overdue
  const query = useRescheduleSuggestion({ habitId, locale, enabled: eligible && hasPro })
  return { query, open: eligible && extractBackendErrorCode(query.error) !== 'HABIT_NOT_OVERDUE' }
}

function SlippingLine({ visible, tokens, labelRef }: Readonly<{ visible: boolean; tokens: ReturnType<typeof createTokensV2>; labelRef: React.Ref<Text> }>) {
  const { t } = useTranslation()
  if (!visible) return null
  return <Text ref={labelRef} style={[styles.rescueBody, { color: tokens.fg2 }]}>{t('habits.detail.orbit.slippingLine')}</Text>
}

function RescueValues({ suggestion, labels, finePrint }: Readonly<{ suggestion: RescheduleSuggestion; labels: ReturnType<typeof buildRescheduleProposalLabels>; finePrint: string }>) {
  const paper = usePaperTokens()
  return <>
    <View style={styles.rescueValues}>
      <Text testID="rescue-proposed-schedule" style={[styles.rescueDate, { color: paper.fg1 }]}>{labels.dateLabel}{labels.timeLabel ? ` · ${labels.timeLabel}` : ''}</Text>
      {labels.scheduleLabel ? <Text style={[styles.rescueSchedule, { color: paper.fg2 }]}>{labels.scheduleLabel}</Text> : null}
    </View>
    <Text style={[styles.rescueBody, { color: paper.fg2 }]}>{suggestion.rationale}</Text>
    <Text style={[styles.rescueFinePrint, { color: paper.fg3 }]}>{finePrint}</Text>
  </>
}

function RescuePaperWait({ query }: Readonly<{ query: Pick<ReturnType<typeof useRescheduleSuggestion>, 'error' | 'isPaused' | 'isFetching'> }>) {
  const paper = usePaperTokens()
  return <RescueWait query={query} tokens={paper} />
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
  const card = styles.rescueCard
  const notNow = <PillButton variant="ghost" size="sm" disabled={updateHabit.isPending} onClick={close}>{t('habits.reschedule.dismiss')}</PillButton>
  if (!hasPro) {
    return (
      <View testID="rescue-free-card" style={card}>
        <View><Badge>{t('habits.detail.proGate')}</Badge></View>
        <Text style={[styles.rescueBody, { color: tokens.fg2 }]}>{t('habits.reschedule.freePrompt')}</Text>
        <View style={styles.rescueActions}><ActionRow>
          {notNow}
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
    <View role="group" accessibilityLabel={t('habits.form.proposedByAi')}>
    <Band note={t('habits.form.proposedByAi')} ways={<ActionRow>
          {notNow}
          {suggestion ? <PillButton variant="primary" size="sm" loading={updateHabit.isPending} onClick={() => void accept(suggestion)}>{t('habits.detail.rescheduleAccept')}</PillButton> : query.error ? <PillButton leadingIcon={<OrbitMascot size={16} reading={query.isFetching} />} loading={query.isFetching} loadingFace="icon" variant="ghost" size="sm" onClick={() => void query.refetch()}>{t('habits.reschedule.suggestDate')}</PillButton> : null}
        </ActionRow>}>
      <View accessible accessibilityLiveRegion="polite" style={styles.rescueContent}>{suggestion ? <RescueValues suggestion={suggestion} labels={buildRescheduleProposalLabels(suggestion, { locale, today, translate: t, formatTime: displayTime })} finePrint={t('habits.detail.rescheduleFinePrint')} /> : <RescuePaperWait query={query} />}</View>
    </Band>
    </View>
  )
}

function RescueWait({ query, tokens }: Readonly<{ query: Pick<ReturnType<typeof useRescheduleSuggestion>, 'error' | 'isPaused' | 'isFetching'>; tokens: ReturnType<typeof createTokensV2> }>) {
  const { t } = useTranslation()
  if (query.error) return <Text style={[styles.muted, { color: tokens.fg3 }]}>{t('habits.detail.rescheduleError')}</Text>
  if (query.isPaused) return <CapacityNotice message={t('shell.composer.offline.reason')} />
  if (!query.isFetching) return null
  return <View testID="rescue-loading-skeleton" style={styles.rescueWait}>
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

function HabitDetailMenu({ title, items, onSelect, tokens }: Readonly<{ title: string; items: ReturnType<typeof buildHabitDetailMenuItems>; onSelect: (id: string) => void; tokens: ReturnType<typeof usePaperTokens> }>) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger asChild>
        <TopTool label={t('habits.actions.more')} onPress={() => setOpen(true)}><MoreVertical size={24} strokeWidth={2} color={tokens.fg1} /></TopTool>
      </Menu.Trigger>
      <Menu.Content title={title || t('habits.actions.menuTitle')} titleMode={title ? 'typed' : 'label'} items={items} onSelect={onSelect} />
    </Menu.Root>
  )
}

function useLeaveHabitDetail(parentId: string | null | undefined, date: string | null | undefined) {
  const router = useRouter()
  return useCallback(() => {
    if (parentId || router.canGoBack()) router.back()
    else router.replace(date ? { pathname: '/(tabs)', params: { date } } : '/(tabs)')
  }, [date, parentId, router])
}

function HabitDetailNavigation({ parentId, date, name, onBack, onEdit, editLabel, menu }: Readonly<{ parentId?: string | null; date?: string | null; name?: React.ReactNode; onBack: () => void; onEdit?: () => void; editLabel?: string; menu?: React.ReactNode }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const backLabel = useBackLabel(date ? `/?date=${date}` : '/')
  return <TopBar onBack={onBack} backLabel={parentId ? t('common.backToParentHabit') : backLabel} name={name}
    tools={onEdit ? <><TopTool label={editLabel ?? ''} onPress={onEdit}><Pencil size={24} strokeWidth={2} color={tokens.fg1} /></TopTool>{menu}</> : undefined} />
}

const PERCH = { target: 'day-circle', x: 0.5, size: 0.42, dy: -0.02 }

function DeclareComposerSlot({ slot }: Readonly<{ slot: PageComposerSlot }>) {
  useDeclarePageComposerSlot(slot)
  return null
}

function HabitDetailUnavailableView({ header, gone, error, retryLabel, onRetry }: Readonly<{ header: React.ReactNode; gone: boolean; error: unknown; retryLabel: string; onRetry: () => void }>) {
  if (gone) return <HabitDetailFrame header={header}><DeclareComposerSlot slot="none" /></HabitDetailFrame>
  return <><DeclareComposerSlot slot="none" /><HabitDetailLoadError top={header} error={error} retryLabel={retryLabel} onRetry={onRetry} /></>
}

function HabitDetailFrame({ header, children, kids = false, object, onScrollTo }: Readonly<{ onScrollTo?: (y: number) => void; header: React.ReactNode; children: React.ReactNode; kids?: boolean; object?: string }>) {
  const scene = kids
    ? { act: 'split', options: { target: 'sky', size: 0.62, scale: 1.05 } }
    : object
      ? { act: 'thing', options: { target: 'hub', name: object, size: 2.3, with: [{ act: 'perch', options: PERCH }] } }
      : { act: 'perch', options: PERCH }
  return <PageScreen top={header} scene={scene} talk onScrollTo={onScrollTo}>{children}</PageScreen>
}

function habitDetailLine(t: ReturnType<typeof useTranslation>['t'], summary: string | null, dueTime: string | null, rawDueTime: string | null | undefined) {
  if (summary && dueTime && !summary.includes(rawDueTime ?? dueTime)) return agreeHourArticle(t('habits.detail.summaryAt', { summary, time: dueTime }))
  return summary || dueTime || ''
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
  logHabit: ReturnType<typeof useLogHabit>
  showError: (message: string, action?: string) => void
  t: ReturnType<typeof useTranslation>['t']
}>

function useHabitLogWriter({ habitId, habit, habitsQuery, cachedHabitsQuery, dateStr, timeZone, setInvalidLogDate, setConfirm, setPendingDateLog, pendingToggleKeysRef, logHabit, showError, t }: LogWriterInput) {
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
      const response = await logHabit.mutateAsync({ habitId: targetHabitId, date: dateStr, intent, ...(takenAtUtc ? { takenAtUtc } : {}) })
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
}

function deriveHabitView(habit: NormalizedHabit | null, { t, logs, metrics, today, weekStartDay, timeZone }: Readonly<{ t: ReturnType<typeof useTranslation>['t']; logs: ReturnType<typeof useHabitLogs>['data']; metrics: ReturnType<typeof useHabitMetrics>['data']; today: Date; weekStartDay: 0 | 1; timeZone: string | null }>) {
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

function HabitDetailSheets({ habit, logs, today, language, weekStartDay, dateStr, logsFailed, onLogsRetry, historyOpen, onHistoryOpenChange, rescheduleOpen, onRescheduleOpenChange, moving, onMoveClose, editOpen, editStep, onEditClose, relationshipFieldsLoaded, onSaved, createOpen, onCreateClose }: Readonly<{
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
  moving: boolean
  onMoveClose: () => void
  editOpen: boolean
  editStep: HabitFlowStepKey | null
  onEditClose: () => void
  relationshipFieldsLoaded: boolean
  onSaved: () => Promise<void>
  createOpen: boolean
  onCreateClose: () => void
}>) {
  const { t } = useTranslation()
  return (
    <>
      {historyOpen ? <Sheet title={t('habits.detail.history')} onClose={() => onHistoryOpenChange(false)}>{logs ? <History habit={habit} logs={logs} today={today} locale={language} weekStartsOn={weekStartDay} /> : <LogsWait failed={logsFailed} onRetry={onLogsRetry} />}</Sheet> : null}
      {rescheduleOpen ? <RescheduleSheet open onOpenChange={onRescheduleOpenChange} habit={habit} /> : null}
      {moving ? <MoveParentHost habit={habit} onClose={onMoveClose} /> : null}
      <EditHabitModal open={editOpen} startStep={editStep ?? undefined} onClose={onEditClose} habit={habit} relationshipFieldsLoaded={relationshipFieldsLoaded} parentIsGeneral={inheritedGeneralLock(habit)} onSaved={onSaved} />
      {createOpen ? <CreateHabitModal open onClose={onCreateClose} initialDate={dateStr} parentHabit={habit} /> : null}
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

function buildDetailChildren({ detail, habit, habitsQuery, dateStr, todayStr, t, language, completionReason, childUnavailableReason }: Readonly<{ detail: HabitDetail; habit: NormalizedHabit; habitsQuery: Pick<ReturnType<typeof useHabits>, 'data' | 'isError' | 'isLoading'>; dateStr: string; todayStr: string; t: ReturnType<typeof useTranslation>['t']; language: string; completionReason: string | undefined; childUnavailableReason: string }>) {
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

export function HabitDetailScreen({ habitId, date, parentId }: Readonly<HabitDetailScreenProps>) {
  const { t } = useTranslation()
  const leave = useLeaveHabitDetail(parentId, date)
  const { profile, isError, refetch } = useProfile()
  if (!profile) {
    const header = <HabitDetailNavigation parentId={parentId} date={date} onBack={leave} />
    if (isError) return <><DeclareComposerSlot slot="none" /><HabitDetailLoadError top={header} retryLabel={t('habits.detail.retry')} onRetry={() => void refetch()} /></>
    return <><DeclareComposerSlot slot="none" /><PageSkeleton shape="habit" label={t('profile.loading')} top={header} /></>
  }
  return <HabitDetailContent habitId={habitId} date={date} parentId={parentId} profile={profile} />
}

function completionReasonOf(boundary: ReturnType<typeof getTodayBoundary>, t: ReturnType<typeof useTranslation>['t']): string | undefined {
  if (boundary === 'read-only') return t('habits.todayBoundary.readOnly')
  return boundary === 'future' ? t('habits.todayBoundary.future') : undefined
}

function HabitDetailContent({ habitId, date, parentId, profile }: Readonly<HabitDetailScreenProps & { profile: NonNullable<ReturnType<typeof useProfile>['profile']> }>) {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  const router = useRouter()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const todayStr = useCurrentDate(profile.timeZone)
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
  const deleteHabit = useDeleteHabit({ leavesPage: true })
  const { showError, showSuccess } = useAppToast()
  const [editOpen, setEditOpen] = useAccountScopedState(false)
  const [editStep, setEditStep] = useAccountScopedState<HabitFlowStepKey | null>(null)
  const openEdit = (step: HabitFlowStepKey | null = null) => { setEditStep(step); setEditOpen(true) }
  const [historyOpen, setHistoryOpen] = useState(false)
  const [rescheduleOpen, setRescheduleOpen] = useState(false)
  const [takenOpen, setTakenOpen] = useState(false)
  const [moving, setMoving] = useState(false)
  const { skip } = useSkipWithQuestion()
  const passedTitle = usePassedTitle()
  const duplicateHabit = useDuplicateHabit()
  const paper = usePaperTokens()
  const [createOpen, setCreateOpen] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmAction>(null)
  const resultHost = useHabitDetailResult(() => router.replace({ pathname: '/(tabs)', params: { date: dateStr } }))
  const [pendingDateLog, setPendingDateLog] = useState<PendingDateLog | null>(null)
  const [invalidLogDate, setInvalidLogDate] = useState<{ date: string; habitId: string } | null>(null)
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
  const askOrbit = useHabitAsk(habit ?? ({ id: habitId, title: '' } as NormalizedHabit))
  const relationshipControlsAvailable = detailQuery.data ? hasAuthoritativeHabitRelationshipState(detailQuery.data, cachedHabitsQuery.data?.habitsById.get(habitId), habitsQuery.data?.habitsById.get(habitId)) : false
  const logs = logsQuery.data ?? []
  const logsKnown = logsQuery.data !== undefined
  const { done: logged, known: doneKnown } = resolveHabitDetailDone(logsQuery.data, habitsQuery.data?.habitsById.get(habitId), dateStr)
  const language = profile.language ?? i18n.language
  const { summary, ring, recent, slipping } = deriveHabitView(habit, { t, logs: logsQuery.data, metrics: metricsQuery.data, today, weekStartDay: profile.weekStartDay, timeZone: profile.timeZone })
  const overdue = todayHabitsQuery.data?.habitsById.get(habitId)?.isOverdue === true
  const cleanDays = resolveDetailCleanDays(habit, todayHabitsQuery.data?.habitsById.get(habitId), logs, todayStr)
  const hasPro = profile.hasProAccess
  const rescue = useHabitRescue({ habitId, isBadHabit: habit?.isBadHabit === true, slipping, overdue, hasPro, locale: language })
  const dueTime = displayTime(habit?.dueTime)
  const line = habitDetailLine(t, summary, dueTime, habit?.dueTime)
  const boundary = getTodayBoundary(dateStr, todayStr)
  const completionDisabled = !doneKnown || isHabitDetailCompletionDisabled(habit, dateStr, todayStr)
  const completionReason = completionReasonOf(boundary, t)
  const back = useLeaveHabitDetail(parentId, dateStr)
  const runWrite = useCallback(async (write: () => Promise<unknown>, errorMessage: string | ((error: unknown) => string)): Promise<boolean> => {
    try {
      await write()
      return true
    } catch (error) {
      showError(typeof errorMessage === 'string' ? errorMessage : errorMessage(error))
      return false
    }
  }, [showError])
  const writeLog = useHabitLogWriter({ habitId, habit, habitsQuery, cachedHabitsQuery, dateStr, timeZone: profile.timeZone, setInvalidLogDate, setConfirm, setPendingDateLog, pendingToggleKeysRef, logHabit, showError, t })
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
    setConfirm(null)
    if (!await runWrite(() => deleteHabit.mutateAsync(habitId), t('habits.detail.deleteError'))) return
    resultHost.deleted()
  }
  const confirmDuplicate = async () => {
    setConfirm(null)
    await runWrite(async () => {
      if (!isQueuedResult(await duplicateHabit.mutateAsync(habitId))) showSuccess(t('habits.duplicated'))
    }, (error) => getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.errors.duplicateFailed'))
  }
  const openChild = (id: string) => router.push({ pathname: '/habits/[id]', params: { id, date: dateStr, parent: habitId } })
  const retryFailedQueries = () => {
    if (detailQuery.isError || !detailQuery.data) void detailQuery.refetch()
  }
  const childUnavailableReasonKey = getHabitDetailChildUnavailableReasonKey(
    habitsQuery.isError, habitsQuery.isLoading, !!habitsQuery.data,
  )
  const childUnavailableReason = t(childUnavailableReasonKey)

  const appBar = <HabitDetailNavigation parentId={parentId} date={dateStr} onBack={back} />
  if (detailQuery.isLoading) return <><DeclareComposerSlot slot="none" /><PageSkeleton shape="habit" label={t('habits.detail.loading')} top={appBar} /></>
  if (!habit || !detailQuery.data || isMissingResourceError(detailQuery.error)) return <HabitDetailUnavailableView header={appBar} gone={resultHost.gone} error={detailQuery.error} retryLabel={t('habits.detail.retry')} onRetry={retryFailedQueries} />

  const children = buildDetailChildren({ detail: detailQuery.data, habit, habitsQuery, dateStr, todayStr, t, language, completionReason, childUnavailableReason })

  const object = habit.emoji ? sceneObjectOf(habit.emoji) : undefined
  const kids = children.length > 0
  const menuItems = buildHabitDetailMenuItems(t, { canSkip: !completionDisabled && !habit.isGeneral && !logged, canReschedule: overdue && !completionDisabled, canAddSubHabit: true })
  const menuActions: Record<string, () => void> = {
    edit: () => openEdit(),
    skip: () => { void skip({ habit, date: dateStr, today: todayStr }) },
    reschedule: () => setRescheduleOpen(true),
    add: () => setCreateOpen(true),
    move: () => setMoving(true),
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
  const subHabitCreation = <ListRow title={t('habits.detail.addSubHabit')} chevron={false} onClick={() => setCreateOpen(true)} />
  const childProgress = computeHabitDayProgress(
    children.filter((child) => !child.dateStatusKey).map((child) => child.habit),
    (child) => hasHabitScheduleOnDate(child, dateStr),
  )
  const progressLine = childProgress.total > 0 ? t('habits.drillProgress', { done: childProgress.done, total: childProgress.total }) : ''

  return (
    <HabitDetailFrame kids={kids} object={object} onScrollTo={passedTitle.onScrollTo} header={<HabitDetailNavigation parentId={parentId} date={dateStr} name={<PassedName passed={passedTitle.passed}>{habit.title}</PassedName>} onBack={back} onEdit={() => openEdit()} editLabel={t(getHabitTypeLabelKey(habit) === 'habits.form.typeTask' ? 'habits.editTask' : 'habits.editHabit')} menu={<HabitDetailMenu title={habit.title} items={menuItems} onSelect={selectMenu} tokens={paper} />} />}>
      <View testID="habit-detail-content" style={styles.content}>
      <View>
        <Header passedTitle={passedTitle} emoji={habit.emoji} hasObject={Boolean(object)} ring={kids ? null : ring} habit={habit} cleanDays={cleanDays} line={kids ? progressLine : line} logged={logged} canUseReminderTime={Boolean(habit.dueTime) && !kids} tokens={tokens} onLog={() => { void writeLog(habitId, logged ? 'unlog' : 'log') }} onUseReminderTime={() => setTakenOpen(true)} onOpenHistory={openHistory} completionDisabled={completionDisabled} />
        <LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === habitId} tokens={tokens} />
        <CompletionBoundaryReason disabled={completionDisabled} reason={completionReason} tokens={tokens} />
        <LogsFailure failed={logsQuery.isError} known={logsKnown} onRetry={retryLogs} />
        <HabitDueDate habit={habit} language={language} />
      </View>
      <View style={styles.facts}>
        <Metrics onOpen={openHistory} onRetry={() => { void metricsQuery.refetch() }} visible={!kids && shouldShowHabitMetrics(habit)} loading={metricsQuery.isLoading} error={metricsQuery.isError} metrics={metricsQuery.data} isBadHabit={habit.isBadHabit} cleanDays={cleanDays} />
        <HabitDetailOrbitLine habit={habit} recent={recent} keepsRoom={shouldShowHabitMetrics(habit)} />
      </View>
      {hasRepeatReminder(habit) ? <RepeatReminderDetail habit={habit} logs={logs.filter((log) => log.date === dateStr)} /> : null}
      <HabitChecklist items={habit.checklistItems} interactive onToggle={(index) => void toggleItem(index)} onReset={() => { void setItems(habit.checklistItems.map((item) => ({ ...item, isChecked: false }))) }} />
      {kids ? <View>
        <DayHabitsStatus reasonKey={childUnavailableReasonKey} onRetry={() => { void habitsQuery.refetch() }} tokens={tokens} />
        <View testID="detail-children" accessibilityState={{ busy: habitsQuery.isLoading }}>{children.map(({ habit: child, completed: childCompleted, canLog, dateStatusKey, nextDueHint, completionReadOnly, completionReason: childCompletionReason, completionStatusUnavailable }) => <View key={child.id}><HabitKidRow habit={child} done={childCompleted} disabled={completionReadOnly || completionStatusUnavailable || (!canLog && !childCompleted)} meta={buildHabitKidMeta(child, [nextDueHint, dateStatusKey ? t(dateStatusKey) : null], t, displayTime)} onOpen={() => openChild(child.id)} onToggle={() => { void writeLog(child.id, childCompleted ? 'unlog' : 'log') }} /><LogDateError visible={invalidLogDate?.date === dateStr && invalidLogDate.habitId === child.id} tokens={tokens} /><UnscheduledChildReason reason={dateStatusKey ? undefined : childCompletionReason} notScheduledReason={t('calendar.dayCell.notScheduled')} tokens={tokens} /></View>)}</View>
      </View> : null}
      <Metrics onOpen={openHistory} onRetry={() => { void metricsQuery.refetch() }} visible={kids && shouldShowHabitMetrics(habit)} loading={metricsQuery.isLoading} error={metricsQuery.isError} metrics={metricsQuery.data} isBadHabit={habit.isBadHabit} cleanDays={cleanDays} />
      <View testID="habit-detail-strip-section" style={styles.stripSection}><SlippingLine visible={rescue.open} tokens={tokens} labelRef={stripLabelRef} /></View>
      <FocusedRescheduleBlock key={habit.id} habit={habit} rescue={rescue} hasPro={hasPro} locale={language} today={today} tokens={tokens} scheduleEditing={editOpen} returnFocus={focusStrip} onAccepted={resultHost.rescheduled} />
      <View>
        <HabitDetailFields key={habit.id} habit={habit} onEdit={openEdit} schedule={kids ? line : undefined} />
        {subHabitCreation}
        <ListRow danger title={t('habits.deleteHabit')} onClick={() => setConfirm('delete')} />
      </View>
      <HabitDetailSheets habit={habit} logs={logsQuery.data} today={today} language={language} weekStartDay={profile.weekStartDay} dateStr={dateStr} logsFailed={logsQuery.isError} onLogsRetry={retryLogs} historyOpen={historyOpen} onHistoryOpenChange={setHistoryOpen} rescheduleOpen={rescheduleOpen} onRescheduleOpenChange={setRescheduleOpen} moving={moving} onMoveClose={() => { setMoving(false); void detailQuery.refetch() }} editOpen={editOpen} editStep={editStep} onEditClose={() => setEditOpen(false)} relationshipFieldsLoaded={relationshipControlsAvailable} onSaved={async () => { await detailQuery.refetch() }} createOpen={createOpen} onCreateClose={() => setCreateOpen(false)} />
      <ChecklistCompletePrompt open={confirm === 'log'} name={habit.title} onCancel={() => setConfirm(null)} onConfirm={() => { void confirmLog() }} />
      <LogDatePrompt pending={pendingDateLog} fallbackName={habit.title} fallbackDate={dateStr} language={language} onCancel={() => setPendingDateLog(null)} onConfirm={() => confirmPendingDateLog(pendingDateLog, dateStr, () => setPendingDateLog(null), writeLog)} />
      <ConfirmSheet open={confirm === 'duplicate'} title={t('habits.duplicateConfirmTitle')} message={t('habits.duplicateConfirmMessage', { name: habit.title })} confirmLabel={t('habits.duplicateConfirm')} onCancel={() => setConfirm(null)} onConfirm={() => { void confirmDuplicate() }} />
      <ConfirmSheet open={confirm === 'delete'} title={t('habits.deleteConfirmTitle')} message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')} destructive onCancel={() => setConfirm(null)} onConfirm={() => { void confirmDelete() }} />
      <LogTimeSheet open={takenOpen} reminderTime={habit.dueTime} timeZone={profile.timeZone} onSave={logAt} onClose={() => setTakenOpen(false)} />
      <HabitDetailResultDialog movedTo={resultHost.movedTo} onSeeToday={resultHost.seeToday} onClose={resultHost.close} />
    </View>
    </HabitDetailFrame>
  )
}

const styles = StyleSheet.create({
  stripSection: { gap: 8 },
  facts: { gap: 8 },
  descriptionHead: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  content: { alignSelf: 'center', width: '100%', maxWidth: DETAIL_COLUMN, gap: 24 },
  summary: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  surface: { gap: 8 },
  header: { gap: 16 },
  compactHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.s24 },
  compactWords: { flex: 1, minWidth: 0 },
  centre: { position: 'absolute', textAlign: 'center' },
  headerCopy: { width: '100%', minWidth: 0, gap: 8 },
  muted: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  sectionTitle: { fontFamily: 'Geist_500Medium', fontSize: 14, lineHeight: 24 },
  sectionHeader: { gap: 8 },
  dayHabitsStatus: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingVertical: SPACING.s12 },
  dayHabitsSkeleton: { width: '50%', height: 20 },
  dayHabitsWait: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  childReason: { alignSelf: 'flex-end', paddingTop: SPACING.s4 + INTERACTION_FILL_CLEARANCE, paddingRight: SPACING.s12, paddingBottom: SPACING.s8 },
  historyActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  historyArrows: { width: TOUCH_TARGET_MIN * 2 + SIZES.ways.column },
  headerMetadata: { paddingTop: SPACING.s4 },
  rescueCard: { gap: 12 },
  rescueContent: { gap: 12 },
  rescueWait: { gap: 12 },
  rescueWaitRows: { gap: 8 },
  rescueValues: { gap: 4 },
  rescueDate: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 20, lineHeight: 26, fontVariant: ['tabular-nums'] },
  rescueSchedule: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
  rescueBody: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 22 },
  rescueFinePrint: { fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 18 },
  rescueActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
