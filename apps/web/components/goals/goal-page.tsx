'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import { afterToastNavigation } from '@orbit/shared/hooks'
import { prepareChatRequest } from '@orbit/shared/stores'
import type { Goal, GoalDetailWithMetrics, GoalMetrics } from '@orbit/shared/types/goal'
import { formatGoalMetricsDate, formatLocaleDayInSentence, getFriendlyErrorMessage, GOAL_HISTORY_PREVIEW, goalAmounts, goalClimb, goalFigures, goalHabitWords, goalHistoryRows, goalPaceKey, isMissingResourceError } from '@orbit/shared/utils'
import { useDeclarePageComposerSlot } from '@/stores/page-composer-slot'
import { BigTitle } from '@/components/kit/big-title'
import { Fact, Facts } from '@/components/kit/facts'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { Paper } from '@/components/kit/paper'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, Lead, SectionHeading } from '@/components/kit/words'
import { pageParts, useWide } from '@/components/progress/split'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { IconButton } from '@/components/ui/icon-button'
import { MoreVertical } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import * as Menu from '@/components/ui/dropdown-menu'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { useAppToast } from '@/hooks/use-app-toast'
import { useDeleteGoal, useGoalDetail, useGoals } from '@/hooks/use-goals'
import { closeChatForNavigation } from '@/hooks/use-chat-navigation'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { useToday } from '@/app/(app)/today-provider'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'
import { useHeldAccountId } from '@/stores/auth-store'
import { takeDraftResume } from '@/lib/draft-resume'
import { RetryWay } from '@/components/kit/ways'
import { GuidedGoalEditFlow } from './guided/guided-goal-edit-flow'
import { GoalProgressSentence } from './goal-progress-sentence'
import { GoalProgressStep, useGoalProgressTaps } from './goal-progress-step'
import { useGoalStatusActions } from './use-goal-status-actions'

function Steps({ goal }: Readonly<{ goal: Goal }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { count, on } = goalClimb(goal)
  return (
    <div className="k-climb" style={{ '--n': count } as CSSProperties} role="img" aria-label={`${t('goals.progressPercentage', { pct: Math.round(goal.progressPercentage) })}. ${t('goals.progressOf', goalAmounts(goal, locale))}`}>
      {Array.from({ length: count }, (_, index) => <i key={index} data-scene="step" className={index < on ? 'k-on' : undefined} style={{ '--k': index + 1 } as CSSProperties} />)}
    </div>
  )
}

function Rows({ goal, metrics, onEdit }: Readonly<{ goal: Goal; metrics?: GoalMetrics; onEdit: () => void }>) {
  const t = useTranslations()
  const today = useToday()
  const locale = useLocale()
  return (
    <>
      <SettingsGroup>
        {goal.status === 'Active' && metrics?.projectedCompletionDate ? <ListRow placement="column" textMode="label" readOnly title={t('goals.metrics.projectedCompletion')} value={formatGoalMetricsDate(metrics.projectedCompletionDate, locale)} /> : null}
        <ListRow placement="column" textMode="label" title={t('goals.form.deadline')} value={goal.deadline ? formatLocaleDayInSentence(goal.deadline, today, locale) : t('goals.metrics.noDeadline')} onClick={onEdit} />
        {goal.linkedHabits.map((habit) => <ListRow key={habit.id} placement="column" textMode="personal" title={habit.title} {...goalHabitWords(habit.id, metrics, (key, values) => t(key, values), locale)} href={`/habits/${habit.id}`} onClick={closeChatForNavigation} />)}
      </SettingsGroup>
      {goal.linkedHabits.length === 0 ? <Caption>{t('goals.noLinkedHabits')}</Caption> : null}
    </>
  )
}

function History({ goal }: Readonly<{ goal: GoalDetailWithMetrics['goal'] }>) {
  const t = useTranslations()
  const locale = useLocale()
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

function GoalMenu({ goal, actions, run, children }: Readonly<{ goal: Goal; actions: ReturnType<typeof useGoalStatusActions>; run: Readonly<{ edit: () => void; review: () => void; remove: () => void }>; children: ReactNode }>) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState(() => goalMenuItems(goal, t))
  const pressed = useRef<string | null>(null)
  const status = { complete: actions.markCompleted, abandon: actions.markAbandoned, reactivate: actions.reactivate } as Record<string, (() => Promise<void>) | undefined>
  // WHY: a sheet item runs onSelect only after the sheet closes, and the new status shows at the press. https://github.com/orbit-habits/orbit-tickets/issues/3191
  const press = (id: string) => {
    const save = status[id]
    if (!save) return
    pressed.current = id
    void save()
  }
  const choose = (id: string) => {
    setOpen(false)
    if (pressed.current === id) pressed.current = null
    else if (id === 'edit') run.edit()
    else if (id === 'review') run.review()
    else if (id === 'delete') run.remove()
    else void status[id]?.()
  }
  const openChange = (next: boolean) => {
    if (next) {
      pressed.current = null
      setItems(goalMenuItems(goal, t))
    }
    setOpen(next)
  }
  return (
    <Menu.Root open={open} onOpenChange={openChange}>
      <Menu.Trigger asChild>{children}</Menu.Trigger>
      <Menu.Content title={goal.title} titleMode="typed" items={items} onItemPress={press} onSelect={choose} />
    </Menu.Root>
  )
}

function Reached({ actions, onLater, onBack, backLabel }: Readonly<{ actions: ReturnType<typeof useGoalStatusActions>; onLater: () => void; onBack: () => void; backLabel: string }>) {
  const t = useTranslations()
  return (
    <Paper tone="moment" className="flex min-h-0 flex-1 flex-col">
      <MomentScreen top={<TopBar onBack={onBack} backLabel={backLabel} />} paper="moment" max={44} scene={{ act: 'cup', options: { target: 'sky' } }} title={t('progressScreen.goals.targetReached')} line={t('goals.detail.completeWhy')} ways={<><PillButton loading={actions.isUpdatingStatus} onClick={() => void actions.markCompleted()}>{t('progressScreen.goals.finish')}</PillButton><PillButton variant="ghost" onClick={onLater}>{t('common.notNow')}</PillButton></>} />
    </Paper>
  )
}

function GoalWait({ top }: Readonly<{ top: ReactNode }>) {
  const t = useTranslations()
  useDeclarePageComposerSlot('none')
  return <PageSkeleton shape="habit" top={top} label={t('progressScreen.loading')} />
}

function GoalLoadError({ top, error, onBack, onRetry }: Readonly<{ top: ReactNode; error: unknown; onBack: () => void; onRetry: () => void }>) {
  const t = useTranslations()
  useDeclarePageComposerSlot('none')
  if (isMissingResourceError(error)) return <MomentScreen announce="alert" top={top} scene={{ act: 'search', options: { target: 'sky', size: 1.4 } }} title={t('progressScreen.goalGoneTitle')} line={t('progressScreen.goalGoneLine')} ways={<PillButton onClick={onBack}>{t('progressScreen.goalGoneAction')}</PillButton>} />
  return <MomentScreen announce="alert" top={top} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.goalErrorTitle')} line={t('progressScreen.goalError')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={onRetry} />} />
}

/** One goal as a page: its steps, its figures, its linked habits and the actions of its menu. */
export function GoalPage({ goalId, onBack, backLabel }: Readonly<{ goalId: string; onBack: () => void; backLabel: string }>) {
  const t = useTranslations()
  const locale = useLocale()
  const wide = useWide()
  const { showError, showSuccess } = useAppToast()
  const { data: goalsData } = useGoals()
  const detail = useGoalDetail(goalId)
  const goal = detail.data?.goal ?? goalsData?.goalsById.get(goalId) ?? null
  const metrics = detail.data?.metrics
  const [mode, setMode] = useAccountScopedState<'page' | 'add' | 'edit'>('page')
  const [deleting, setDeleting] = useAccountScopedState(false)
  const heldAccountId = useHeldAccountId()
  const hasGoal = goal !== null
  useEffect(() => {
    if (!hasGoal) return
    if (takeDraftResume('goal-edit', goalId, heldAccountId)) setMode('edit')
    else if (takeDraftResume('goal-progress', goalId, heldAccountId)) setMode('add')
  }, [goalId, hasGoal, heldAccountId, setMode])
  const [later, setLater] = useState(false)
  const actions = useGoalStatusActions({ goalId, goalName: goal?.title, goalCount: goal?.targetValue, goalUnit: goal?.unit, refetchDetail: detail.refetch, onStatusSaved: (status) => showSuccess(t(status === 'Active' ? 'result.goal.reactivated' : 'result.goal.abandoned', { title: goal?.title ?? '' })) })
  const taps = useGoalProgressTaps(goalId, goal, detail.refetch)
  const showUndoToast = useUndoToast()
  const deleteGoal = useDeleteGoal({
    onDeleted: (undo) => {
      afterToastNavigation(() => showUndoToast(t('undo.goalDeleted'), undo))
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
    const request = { id: `goal-detail:${goal.id}`, label: t('nav.ai'), prompt: t('goals.detail.askAiSeedDefault', { title: goal.title }) }
    prepareChatRequest(useChatStore.getState(), request)
    useUIStore.getState().setAiConversationOpen(true)
  }
  const confirmDelete = async () => {
    setDeleting(false)
    try { await deleteGoal.mutateAsync(goalId) } catch (error: unknown) { showError(getFriendlyErrorMessage(error, t, 'goals.errors.delete', 'goal')) }
  }
  const { lead, speed } = goalFigures(goal, metrics, (key, values) => t(key, values), locale)
  const main = (
    <>
      <div className="k-s44" />
      <Steps goal={goal} />
      <div className="k-s28" />
      <div style={{ containerType: 'inline-size' }}>
        <BigTitle level={2}>{`${goal.title}|${t('goals.progressOf', goalAmounts(goal, locale))}`}</BigTitle>
      </div>
      <div className="k-s8" />
      <Lead>{lead}</Lead>
      {goal.status === 'Active' && !goal.isProgressDerived ? <div className="flex flex-col items-start gap-4 pt-3"><GoalProgressStep goal={goal} taps={taps} /><PillButton onClick={() => setMode('add')}>{t('goals.updateProgress')}</PillButton></div> : null}
      {goal.isProgressDerived ? <Caption>{t(goal.type === 'Streak' ? 'goals.detail.derivedStreak' : 'goals.detail.derivedHabits', { count: goal.linkedHabits.length })}</Caption> : null}
    </>
  )
  const rest = (
    <>
      <div className="k-s28" />
      <Facts><Fact value={`${Math.round(goal.progressPercentage)}%`} label={t(goalPaceKey(goal.status, metrics))} />{speed === null ? null : <Fact value={speed} label={t('goals.metrics.velocity')} />}</Facts>
      <div className="k-s28" />
      {detail.isError ? <InlineLoadError message={t('goals.detail.loadError')} onRetry={() => void detail.refetch()} /> : null}
      <Rows goal={goal} metrics={metrics} onEdit={() => setMode('edit')} />
      {detail.data ? <History goal={detail.data.goal} /> : null}
      <ConfirmSheet open={deleting} destructive title={t('progressSun.deleteGoalTitle')} message={t('goals.detail.deleteNamed', { title: goal.title })} confirmLabel={t('goals.detail.delete')} onCancel={() => setDeleting(false)} onConfirm={() => void confirmDelete()} />
    </>
  )
  const top = <TopBar onBack={onBack} backLabel={backLabel} tools={<GoalMenu goal={goal} actions={actions} run={{ edit: () => setMode('edit'), review: openAi, remove: () => setDeleting(true) }}><IconButton label={t('habits.actions.more')}><MoreVertical size={20} strokeWidth={2} aria-hidden="true" /></IconButton></GoalMenu>} />
  return <PageScreen name={goal.title} top={top} talk scene={{ act: 'stairs', options: { target: 'step', now: Math.max(0, goalClimb(goal).on - 1) } }} {...pageParts(wide, main, rest)} />
}
