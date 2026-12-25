'use client'

import { useTranslations } from 'next-intl'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { createUseGoalLinking } from '@orbit/shared/hooks'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { useLinkableGoals } from '@/components/habits/use-linkable-goals'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { PickList } from '@/components/kit/pick-list'
import { Caption } from '@/components/kit/words'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { Target } from '@/components/ui/icons'

const useGoalLinking = createUseGoalLinking(useAccountScopedState)

export interface GoalLinkStepProps {
  /** Absent while the habit is not saved yet. */
  habitId?: string
  /** The title the person gave the habit: the goal create flow shows it on its summary. */
  habitTitle: string
  selectedGoalIds: string[]
  atGoalLimit: boolean
  onToggleGoal: (goalId: string) => void
  /** Selects a goal created from this step. Defaults to `onToggleGoal`. */
  onGoalCreated?: (goalId: string) => void
  onContinue: () => void
}

/** The goal step "Isso ajuda em alguma meta?": a multi-select over the active goals, with `Criar meta` opening the goal create flow. */
export function useGoalLinkStepView(props: Readonly<GoalLinkStepProps>): FlowStepView {
  const { habitTitle, atGoalLimit, onToggleGoal, onContinue } = props
  const t = useTranslations()
  const goalsQuery = useLinkableGoals()
  const goals = goalsQuery.data
  const linking = useGoalLinking({ ...props, onGoalCreated: props.onGoalCreated ?? onToggleGoal }, goals, (afterDismiss) => afterDismiss())
  const limitReason = t('habits.flow.goals.limit')
  const { activeGoals, selectedSet } = linking
  return {
    question: t('habits.flow.optional.goals'),
    line: !goalsQuery.isSuccess || activeGoals.length > 0 ? t('habits.flow.goals.line') : t('habits.flow.goals.lineEmpty'),
    free: <>
      {atGoalLimit ? <Caption>{limitReason}</Caption> : null}
      {goalsQuery.isLoading ? <Skeleton variant="settings" rows={2} label={t('common.loading')} /> : null}
      {goalsQuery.isError ? <InlineLoadError message={t('habits.flow.goals.loadError')} onRetry={() => void goalsQuery.refetch()} /> : null}
      {activeGoals.length > 0 ? <PickList label={t('habits.flow.optional.goals')} items={activeGoals.map((goal) => ({ id: goal.id, title: goal.title, note: `${Math.round(goal.progressPercentage)}%` }))} selected={selectedSet} full={atGoalLimit} searchLabel={t('habits.form.searchGoals')} searchMiss={t('habits.flow.goals.searchMiss')} onToggle={onToggleGoal} /> : null}
      {linking.creating ? <CreateGoalSheet open initialHabitIds={linking.initialHabitIds} fromHabit={{ title: habitTitle }} onCreated={linking.handleCreated} onClose={() => linking.setCreating(false)} /> : null}
    </>,
    primary: { label: t('habits.flow.continue'), onPress: onContinue },
    secondary: atGoalLimit ? undefined : { label: t('habits.form.createGoal'), icon: Target, onPress: linking.openCreateGoal },
  }
}
