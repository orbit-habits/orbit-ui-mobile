import { useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import { afterToastNavigation } from '@orbit/shared/hooks'
import { prepareChatRequest } from '@orbit/shared/stores'
import type { Goal, GoalDetailWithMetrics, GoalMetrics } from '@orbit/shared/types/goal'
import { formatGoalMetricsDate, formatLocaleDayInSentence, getFriendlyErrorMessage, GOAL_HISTORY_PREVIEW, goalAmounts, goalClimb, goalFigures, goalHabitWords, goalHistoryRows, goalPaceKey, isMissingResourceError } from '@orbit/shared/utils'
import { motionEasings } from '@orbit/shared/theme'
import { useDeclarePageComposerSlot } from '@/stores/page-composer-slot'
import { BigTitle } from '@/components/kit/big-title'
import { Fact, Facts } from '@/components/kit/facts'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { Paper, usePaperTokens } from '@/components/kit/paper'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { TopBar, TopTool } from '@/components/kit/top-bar'
import { Caption, Lead, SectionHeading } from '@/components/kit/words'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { MoreVertical } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import * as Menu from '@/components/ui/dropdown-menu'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { useAppToast } from '@/hooks/use-app-toast'
import { useDeleteGoal, useGoalDetail, useGoals } from '@/hooks/use-goals'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { useEntrance } from '@/components/ui/entrance'
import { usePrefersReducedMotion } from '@/lib/motion'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { RetryWay } from '@/components/kit/ways'
import { GuidedGoalEditFlow } from './guided/guided-goal-edit-flow'
import { GoalProgressSentence } from './goal-progress-sentence'
import { GoalProgressStep, useGoalProgressTaps } from './goal-progress-step'
import { useGoalStatusActions } from './use-goal-status-actions'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'

const CLIMB = { height: 190, top: 70, gap: 5 }

function Step({ index, count, on }: Readonly<{ index: number; count: number; on: boolean }>) {
  const tokens = usePaperTokens()
  const reduced = usePrefersReducedMotion()
  const anchor = useSceneAnchor('step', index)
  const height = ((index + 1) / count) * (CLIMB.height - CLIMB.top)
  // WHY: the `entering` prop of Reanimated leaves a part hidden when its first frame is lost on Android, so a step moves in through its style https://github.com/software-mansion/react-native-reanimated/issues/5971
  const entrance = useEntrance(reduced ? undefined : { delay: (index + 1) * 45, duration: 260, easing: motionEasings.standard })
  return <Animated.View testID="goal-step" ref={anchor} collapsable={false} style={[{ flex: 1, height, borderTopLeftRadius: 5, borderTopRightRadius: 5, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: on ? tokens.fg1 : tokens.bgElev2 }, entrance]} />
}

function Steps({ goal }: Readonly<{ goal: Goal }>) {
  const { t, i18n } = useTranslation()
  const { count, on } = goalClimb(goal)
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${t('goals.progressPercentage', { pct: Math.round(goal.progressPercentage) })}. ${t('goals.progressOf', goalAmounts(goal, i18n.language))}`} style={styles.climb}>
      {Array.from({ length: count }, (_, index) => <Step key={index} index={index} count={count} on={index < on} />)}
    </View>
  )
}

function Rows({ goal, metrics, onEdit }: Readonly<{ goal: Goal; metrics?: GoalMetrics; onEdit: () => void }>) {
  const { t, i18n } = useTranslation()
  const today = useCurrentDate()
  const router = useRouter()
  const locale = i18n.language
  return (
    <>
      <SettingsGroup>
        {goal.status === 'Active' && metrics?.projectedCompletionDate ? <ListRow placement="column" textMode="label" readOnly title={t('goals.metrics.projectedCompletion')} value={formatGoalMetricsDate(metrics.projectedCompletionDate, locale)} /> : null}
        <ListRow placement="column" textMode="label" title={t('goals.form.deadline')} value={goal.deadline ? formatLocaleDayInSentence(goal.deadline, today, locale) : t('goals.metrics.noDeadline')} onClick={onEdit} />
        {goal.linkedHabits.map((habit) => <ListRow key={habit.id} placement="column" textMode="personal" title={habit.title} {...goalHabitWords(habit.id, metrics, (key, values) => t(key, values), locale)} onClick={() => { useUIStore.getState().setAiConversationOpen(false); router.push(`/habits/${habit.id}` as never) }} />)}
      </SettingsGroup>
      {goal.linkedHabits.length === 0 ? <Caption>{t('goals.noLinkedHabits')}</Caption> : null}
    </>
  )
}

function History({ goal }: Readonly<{ goal: GoalDetailWithMetrics['goal'] }>) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const [all, setAll] = useState(false)
  const rows = goalHistoryRows(goal, locale)
  if (rows.length === 0) return null
  return (
    <>
      <SectionHeading>{t('goals.progressHistory')}</SectionHeading>
      <SettingsGroup>
        {rows.slice(0, all ? undefined : GOAL_HISTORY_PREVIEW).map((row) => <ListRow key={row.id} placement="column" textMode="personal" readOnly title={row.title} description={row.description} value={row.value} />)}
        {rows.length > GOAL_HISTORY_PREVIEW ? <ListRow placement="column" textMode="label" chevron={false} title={all ? t('common.seeLess') : t('common.seeMore')} value={all ? undefined : String(rows.length)} onClick={() => setAll(!all)} /> : null}
      </SettingsGroup>
    </>
  )
}

function goalMenuItems(goal: Goal, t: (key: string) => string): MenuItem[] {
  return [
    { id: 'edit', label: t('goals.detail.edit'), icon: 'pencil' },
    goal.status === 'Active' ? { id: 'complete', label: t('goals.detail.markCompleted'), icon: 'flag' } : { id: 'reactivate', label: t('goals.detail.reactivate'), icon: 'refresh' },
    ...(goal.status === 'Active' ? [{ id: 'abandon', label: t('goals.detail.markAbandoned'), icon: 'archive' }] : []),
    { id: 'review', label: t('goals.detail.askAiEyebrow'), icon: 'ai' },
    { id: 'delete', label: t('goals.detail.delete'), icon: 'trash', destructive: true },
  ]
}

function GoalMenu({ goal, onClose, actions, run }: Readonly<{ goal: Goal; onClose: () => void; actions: ReturnType<typeof useGoalStatusActions>; run: Readonly<{ edit: () => void; review: () => void; remove: () => void }> }>) {
  const { t } = useTranslation()
  const choose = (id: string) => {
    onClose()
    if (id === 'edit') run.edit()
    else if (id === 'review') run.review()
    else if (id === 'delete') run.remove()
    else if (id === 'complete') void actions.markCompleted()
    else if (id === 'abandon') void actions.markAbandoned()
    else if (id === 'reactivate') void actions.reactivate()
  }
  return (
    <Menu.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Menu.Content presentation="sheet" title={goal.title} titleMode="typed" items={goalMenuItems(goal, t)} onSelect={choose} />
    </Menu.Root>
  )
}

function Reached({ actions, onLater, onBack, backLabel }: Readonly<{ actions: ReturnType<typeof useGoalStatusActions>; onLater: () => void; onBack: () => void; backLabel: string }>) {
  const { t } = useTranslation()
  return (
    <Paper tone="moment" style={{ flex: 1 }}>
      <MomentScreen top={<TopBar onBack={onBack} backLabel={backLabel} />} paper="moment" max={44} scene={{ act: 'cup', options: { target: 'sky' } }} title={t('progressScreen.goals.targetReached')} line={t('goals.detail.completeWhy')} ways={<><PillButton loading={actions.isUpdatingStatus} onPress={() => void actions.markCompleted()}>{t('progressScreen.goals.finish')}</PillButton><PillButton variant="ghost" onPress={onLater}>{t('common.notNow')}</PillButton></>} />
    </Paper>
  )
}

function GoalWait({ top }: Readonly<{ top: ReactNode }>) {
  const { t } = useTranslation()
  useDeclarePageComposerSlot('none')
  return <PageSkeleton shape="habit" top={top} label={t('progressScreen.loading')} />
}

function GoalLoadError({ top, error, onBack, onRetry }: Readonly<{ top: ReactNode; error: unknown; onBack: () => void; onRetry: () => void }>) {
  const { t } = useTranslation()
  useDeclarePageComposerSlot('none')
  if (isMissingResourceError(error)) return <MomentScreen announce="alert" top={top} scene={{ act: 'search', options: { target: 'sky', size: 1.4 } }} title={t('progressScreen.goalGoneTitle')} line={t('progressScreen.goalGoneLine')} ways={<PillButton onPress={onBack}>{t('progressScreen.goalGoneAction')}</PillButton>} />
  return <MomentScreen announce="alert" top={top} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.goalErrorTitle')} line={t('progressScreen.goalError')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={onRetry} />} />
}

function ProgressWays({ goal, taps, onAdd }: Readonly<{ goal: Goal; taps: ReturnType<typeof useGoalProgressTaps>; onAdd: () => void }>) {
  const { t } = useTranslation()
  if (goal.isProgressDerived) return <Caption>{t(goal.type === 'Streak' ? 'goals.detail.derivedStreak' : 'goals.detail.derivedHabits', { count: goal.linkedHabits.length })}</Caption>
  if (goal.status !== 'Active') return null
  return <View style={styles.start}><GoalProgressStep goal={goal} taps={taps} /><PillButton onPress={onAdd}>{t('goals.updateProgress')}</PillButton></View>
}

/** One goal as a page: its steps, its figures, its linked habits and the actions of its menu. */
export function GoalPage({ goalId, onBack, backLabel }: Readonly<{ goalId: string; onBack: () => void; backLabel: string }>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  const { showError, showSuccess } = useAppToast()
  const { data: goalsData } = useGoals()
  const detail = useGoalDetail(goalId)
  const goal = detail.data?.goal ?? goalsData?.goalsById.get(goalId) ?? null
  const metrics = detail.data?.metrics
  const [mode, setMode] = useAccountScopedState<'page' | 'add' | 'edit'>('page')
  const [menu, setMenu] = useAccountScopedState(false)
  const [deleting, setDeleting] = useAccountScopedState(false)
  const [later, setLater] = useState(false)
  const actions = useGoalStatusActions({ goalId, goalName: goal?.title, goalCount: goal?.targetValue, goalUnit: goal?.unit, refetchDetail: () => void detail.refetch(), onStatusSaved: (status) => showSuccess(t(status === 'Active' ? 'result.goal.reactivated' : 'result.goal.abandoned', { title: goal?.title ?? '' })) })
  const taps = useGoalProgressTaps(goalId, goal, detail.refetch)
  const showUndoToast = useUndoToast()
  const deleteGoal = useDeleteGoal({
    onDeleted: ({ undo, queuedMutationId }) => {
      afterToastNavigation(() => showUndoToast(t('undo.goalDeleted'), undo, queuedMutationId))
      onBack()
    },
  })
  const back = <TopBar onBack={onBack} backLabel={backLabel} />
  if (detail.isError && (!goal || isMissingResourceError(detail.error))) return <GoalLoadError top={back} error={detail.error} onBack={onBack} onRetry={() => void detail.refetch()} />
  if (!goal) return <GoalWait top={back} />
  if (mode === 'edit') return <GuidedGoalEditFlow goal={goal} onClose={() => setMode('page')} />
  if (mode === 'add') return <GoalProgressSentence goal={goal} refetch={detail.refetch} onClose={() => setMode('page')} />
  if (goal.status === 'Active' && goal.progressPercentage >= 100 && !later) return <Reached actions={actions} onLater={() => setLater(true)} onBack={onBack} backLabel={backLabel} />
  const openAi = () => {
    prepareChatRequest(useChatStore.getState(), { id: `goal-detail:${goal.id}`, label: t('nav.ai'), prompt: t('goals.detail.askAiSeedDefault', { title: goal.title }) })
    useUIStore.getState().setAiConversationOpen(true)
  }
  const confirmDelete = async () => {
    setDeleting(false)
    try { await deleteGoal.mutateAsync(goalId) } catch (error: unknown) { showError(getFriendlyErrorMessage(error, t, 'goals.errors.delete', 'goal')) }
  }
  const { lead, speed } = goalFigures(goal, metrics, (key, values) => t(key, values), i18n.language)
  const top = <TopBar onBack={onBack} backLabel={backLabel} tools={<TopTool label={t('habits.actions.more')} onPress={() => setMenu(true)}><MoreVertical size={20} strokeWidth={2} color={tokens.fg1} /></TopTool>} />
  return (
    <PageScreen top={top} talk scene={{ act: 'stairs', options: { target: 'step', now: Math.max(0, goalClimb(goal).on - 1) } }}>
      <View style={styles.gap44} />
      <Steps goal={goal} />
      <View style={styles.gap28} />
      <BigTitle level={2}>{`${goal.title}|${t('goals.progressOf', goalAmounts(goal, i18n.language))}`}</BigTitle>
      <View style={styles.gap8} />
      <Lead>{lead}</Lead>
      <ProgressWays goal={goal} taps={taps} onAdd={() => setMode('add')} />
      <View style={styles.gap28} />
      <Facts><Fact value={`${Math.round(goal.progressPercentage)}%`} label={t(goalPaceKey(goal.status, metrics))} />{speed === null ? null : <Fact value={speed} label={t('goals.metrics.velocity')} />}</Facts>
      <View style={styles.gap28} />
      {detail.isError ? <InlineLoadError message={t('goals.detail.loadError')} onRetry={() => void detail.refetch()} /> : null}
      <Rows goal={goal} metrics={metrics} onEdit={() => setMode('edit')} />
      {detail.data ? <History goal={detail.data.goal} /> : null}
      {menu ? <GoalMenu goal={goal} actions={actions} onClose={() => setMenu(false)} run={{ edit: () => setMode('edit'), review: openAi, remove: () => setDeleting(true) }} /> : null}
      <ConfirmSheet open={deleting} destructive title={t('progressSun.deleteGoalTitle')} message={t('goals.detail.deleteNamed', { title: goal.title })} confirmLabel={t('goals.detail.delete')} onCancel={() => setDeleting(false)} onConfirm={() => void confirmDelete()} />
    </PageScreen>
  )
}

const styles = StyleSheet.create({
  climb: { flexDirection: 'row', alignItems: 'flex-end', gap: CLIMB.gap, height: CLIMB.height, paddingTop: CLIMB.top },
  start: { alignItems: 'flex-start', gap: 16, marginTop: 12 },
  gap8: { height: 8 }, gap28: { height: 28 }, gap44: { height: 44 },
})
