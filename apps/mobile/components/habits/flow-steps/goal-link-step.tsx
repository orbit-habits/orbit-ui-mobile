import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import type { Goal } from '@orbit/shared/types/goal'
import { createUseGoalLinking } from '@orbit/shared/hooks'
import { searchByTitle } from '@orbit/shared/utils'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { useLinkableGoals } from '@/components/habits/use-linkable-goals'
import { Input } from '@/components/ui/input'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ChoiceRow } from '@/components/kit/choice-row'
import { Caption } from '@/components/kit/words'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useThemeTokens } from '@/hooks/use-theme-tokens'
import { Target } from '@/components/ui/icons'

const useGoalLinking = createUseGoalLinking(useAccountScopedState)

const SEARCH_ABOVE = 4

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

function GoalRows({ goals, selected, atGoalLimit, label, onToggleGoal }: Readonly<{ goals: Goal[]; selected: Set<string>; atGoalLimit: boolean; label: string; onToggleGoal: (goalId: string) => void }>) {
  const { t } = useTranslation()
  const tokens = useThemeTokens()
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const [query, setQuery] = useState('')
  const searching = query.trim() !== ''
  const matches = searching ? searchByTitle(goals, query) : goals
  return <>
    {goals.length > SEARCH_ABOVE ? <Input kind="search" label={t('habits.form.searchGoals')} hideLabel placeholder={t('habits.form.searchGoals')} value={query} onChange={setQuery} /> : null}
    {searching && matches.length === 0 ? <Text accessibilityLiveRegion="polite" style={styles.miss}>{t('habits.flow.goals.searchMiss')}</Text> : null}
    <ScrollView accessibilityRole="list" accessibilityLabel={label} nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.list}>
      {matches.map((goal) => {
        const isSelected = selected.has(goal.id)
        return <ChoiceRow key={goal.id} multiple personal label={goal.title} note={`${Math.round(goal.progressPercentage)}%`} selected={isSelected} disabled={!isSelected && atGoalLimit} onSelect={() => onToggleGoal(goal.id)} />
      })}
    </ScrollView>
  </>
}

/** The goal step "Isso ajuda em alguma meta?": a multi-select over the active goals, with `Criar meta` opening the goal create flow. */
export function useGoalLinkStepView(props: Readonly<GoalLinkStepProps>): FlowStepView {
  const { habitTitle, atGoalLimit, onToggleGoal, onContinue } = props
  const { t } = useTranslation()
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
      {activeGoals.length > 0 ? <GoalRows goals={activeGoals} selected={selectedSet} atGoalLimit={atGoalLimit} label={t('habits.flow.optional.goals')} onToggleGoal={onToggleGoal} /> : null}
      {linking.creating ? <CreateGoalSheet open initialHabitIds={linking.initialHabitIds} fromHabit={{ title: habitTitle }} onCreated={linking.handleCreated} onClose={() => linking.setCreating(false)} /> : null}
    </>,
    primary: { label: t('habits.flow.continue'), onPress: onContinue },
    secondary: atGoalLimit ? undefined : { label: t('habits.form.createGoal'), icon: Target, onPress: linking.openCreateGoal },
  }
}

function createStyles(tokens: ReturnType<typeof useThemeTokens>) {
  return StyleSheet.create({
    list: { maxHeight: 216, flexGrow: 0 },
    miss: { color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  })
}
