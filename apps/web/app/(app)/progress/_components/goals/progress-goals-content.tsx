'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { filterProgressGoals, type ProgressGoalFilter } from '@orbit/shared/utils'
import { getBackLabel } from '@orbit/shared/utils/back-label'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { GoalPage } from '@/components/goals/goal-page'
import { useWide } from '@/components/progress/split'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { IconButton } from '@/components/ui/icon-button'
import { Plus } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { useGoals } from '@/hooks/use-goals'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { RetryWay } from '@/components/kit/ways'
import { GoalsSection } from './goals-section'

/** The goals: the list with its views, the page of one goal, and the sentence that creates a goal. */
export function ProgressGoalsContent({ goalId }: Readonly<{ goalId?: string }>) {
  const t = useTranslations()
  const router = useRouter()
  const wide = useWide()
  const [filter, setFilter] = useAccountScopedState<ProgressGoalFilter>('active')
  const [creating, setCreating] = useAccountScopedState(false)
  const openGoal = (id: string) => router.push(`/progress/goals/${id}`)
  const goals = useGoals()
  const all = goals.data?.allGoals ?? []
  const create = creating ? <CreateGoalSheet open restoreFocusOnCreate={false} onCreated={() => setFilter('active')} onOpenGoal={openGoal} onClose={() => setCreating(false)} /> : null
  if (goalId) return <GoalPage key={goalId} goalId={goalId} onBack={() => router.replace('/progress/goals')} backLabel={getBackLabel('/progress/goals', t)} />
  const back = <TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} />
  if (goals.isLoading) return <PageSkeleton shape="goals" top={back} label={t('progressScreen.loading')} />
  if (goals.isError && !goals.data) {
    return <MomentScreen announce="alert" top={back} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.goalsErrorTitle')} line={t('progressScreen.goalsError')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={() => void goals.refetch()} />} />
  }
  if (all.length === 0) {
    return <><MomentScreen top={back} scene={{ act: 'goalFlag', options: { target: 'sky', size: 1.15 } }} title={t('progressScreen.goals.empty')} ways={<PillButton onClick={() => setCreating(true)}>{t('progressScreen.goals.createAction')}</PillButton>} />{create}</>
  }
  const top = (
    <TopBar
      onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')}
      tools={<IconButton label={t('goals.create')} onClick={() => setCreating(true)}><Plus size={20} strokeWidth={2} aria-hidden="true" /></IconButton>}
    />
  )
  return (
    <>
      <PageScreen name={wide ? undefined : t('progressScreen.sections.goals')} top={top} talk scene={{ act: 'perch', options: { target: 'lane', x: Math.max(0.06, Math.min(1, (filterProgressGoals(all, filter)[0]?.progressPercentage ?? 0) / 100)), size: 0.46, looks: [['lane', 0.5, 0.5, 0], ['goal', 0.4, 0.5, 1], ['goal', 0.4, 0.5, 2]] } }}
        title={wide ? `${t('progressScreen.sections.goals')}|${t('progressSun.goalsValue', { count: all.filter((goal) => goal.status === 'Active').length })}` : undefined}>
        <div className="min-w-0"><GoalsSection goals={all} filter={filter} setFilter={setFilter} onOpenGoal={openGoal} /></div>
      </PageScreen>
      {create}
    </>
  )
}
