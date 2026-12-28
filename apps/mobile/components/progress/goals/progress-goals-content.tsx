import { useCallback, useEffect, useRef } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Plus } from '@/components/ui/icons'
import { filterProgressGoals, type ProgressGoalFilter } from '@orbit/shared/utils'
import { getBackLabel } from '@orbit/shared/utils/back-label'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { GoalPage } from '@/components/goals/goal-page'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { usePaperTokens } from '@/components/kit/paper'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar, TopTool } from '@/components/kit/top-bar'
import { PillButton } from '@/components/ui/pill-button'
import { useGoals } from '@/hooks/use-goals'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { GoalsSection } from './goals-section'
import { useGoalSeenProgress } from './use-goal-seen-progress'
import { usePrefersReducedMotion } from '@/lib/motion'
import { RetryWay } from '@/components/kit/ways'

function useGoalFocusReturn(creating: boolean, createdGoalId: string | null) {
  const openingGoalIdRef = useRef<string | null>(null)
  const goalRefs = useRef(new Map<string, View>())
  const registerGoal = useCallback((goalId: string, instance: View | null) => {
    if (instance) goalRefs.current.set(goalId, instance)
    else goalRefs.current.delete(goalId)
  }, [])
  const focusGoal = (goalId: string) => {
    const destination = goalRefs.current.get(goalId)
    if (destination) AccessibilityInfo.sendAccessibilityEvent(destination, 'focus')
  }
  useFocusEffect(useCallback(() => {
    const openingGoalId = openingGoalIdRef.current
    if (!openingGoalId) return
    focusGoal(openingGoalId)
    openingGoalIdRef.current = null
  }, []))
  useEffect(() => {
    if (!creating && createdGoalId) focusGoal(createdGoalId)
  }, [creating, createdGoalId])
  return { openingGoalIdRef, registerGoal }
}

/** The goals: the list with its views, the page of one goal, and the sentence that creates a goal. */
export function ProgressGoalsContent({ goalId }: Readonly<{ goalId?: string }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const tokens = usePaperTokens()
  const reducedMotion = usePrefersReducedMotion()
  const [filter, setFilter] = useAccountScopedState<ProgressGoalFilter>('active')
  const [creating, setCreating] = useAccountScopedState(false)
  const [createdGoalId, setCreatedGoalId] = useAccountScopedState<string | null>(null)
  const focus = useGoalFocusReturn(creating, createdGoalId)
  const goals = useGoals()
  const all = goals.data?.allGoals ?? []
  const seen = useGoalSeenProgress(all, !reducedMotion)
  const openCreate = () => { setCreatedGoalId(null); setCreating(true) }
  const openGoal = (id: string) => { focus.openingGoalIdRef.current = id; router.push(`/progress/goals/${id}` as never) }
  const create = creating ? <CreateGoalSheet open onCreated={(goalId) => { setFilter('active'); setCreatedGoalId(goalId) }} onOpenGoal={(goalId) => { setCreatedGoalId(null); openGoal(goalId) }} onClose={() => setCreating(false)} /> : null
  if (goalId) return <GoalPage key={goalId} goalId={goalId} onBack={() => router.dismissTo('/progress/goals')} backLabel={getBackLabel('/progress/goals', t)} />
  const back = <TopBar onBack={() => router.dismissTo('/progress')} backLabel={t('progressScreen.back')} />
  if (goals.isError && !goals.data) {
    return <MomentScreen announce="alert" top={back} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }} title={t('progressSun.goalsErrorTitle')} line={t('progressScreen.goalsError')} ways={<RetryWay label={t('progressScreen.retry')} onRetry={() => void goals.refetch()} />} />
  }
  if (goals.isLoading || !seen.ready) return <PageSkeleton shape="goals" top={back} label={t('progressScreen.loading')} />
  if (all.length === 0) {
    return <><MomentScreen top={back} scene={{ act: 'goalFlag', options: { target: 'sky', size: 1.15 } }} title={t('progressScreen.goals.empty')} ways={<PillButton onPress={openCreate}>{t('progressScreen.goals.createAction')}</PillButton>} />{create}</>
  }
  const top = (
    <TopBar
      onBack={() => router.dismissTo('/progress')} backLabel={t('progressScreen.back')}
      tools={<TopTool label={t('goals.create')} onPress={openCreate}><Plus size={20} strokeWidth={2} color={tokens.fg1} /></TopTool>}
    />
  )
  return (
    <>
      <PageScreen name={t('progressScreen.sections.goals')} top={top} talk fill scene={{ act: 'perch', options: { target: 'lane', x: Math.max(0.06, Math.min(1, (filterProgressGoals(all, filter)[0]?.progressPercentage ?? 0) / 100)), size: 0.46, looks: [['lane', 0.5, 0.5, 0], ['goal', 0.4, 0.5, 1], ['goal', 0.4, 0.5, 2]] } }}>
        <GoalsSection goals={all} filter={filter} setFilter={setFilter} onOpenGoal={openGoal} onRegisterGoal={focus.registerGoal} sweepFrom={seen.sweepFrom} onSwept={seen.markSwept} />
      </PageScreen>
      {create}
    </>
  )
}
