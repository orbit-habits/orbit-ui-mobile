'use client'

import { Chip } from '@/components/ui/chip'
import { IconButton } from '@/components/ui/icon-button'
import { Plus } from '@/components/ui/icons'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { PickerRow } from '@/components/ui/picker-row'
import { PickerList } from '@/components/ui/picker-list'

import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { goalKeys, QUERY_STALE_TIMES } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import type { Goal } from '@orbit/shared/types/goal'
import { fetchJson } from '@/lib/api-fetch'
import { ListRow } from '@/components/ui/list-row'

import { ActionRow } from '@/components/ui/action-row'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { CreateGoalSheet } from '@/components/goals/create-goal-sheet'
import { createUseGoalLinking, type GoalLinkingFieldProps } from '@orbit/shared/hooks'

const useGoalLinking = createUseGoalLinking(useAccountScopedState)

interface GoalsListResponse { items: Goal[] }

interface GoalPickerListProps {
  goals: Goal[]
  selectedIds: Set<string>
  atLimit: boolean
  onToggle: (goalId: string) => void
}

function GoalPickerRow({ goal, selected, disabled, onToggle }: Readonly<{
  goal: Goal
  selected: boolean
  disabled: boolean
  onToggle: (goalId: string) => void
}>) {
  return (
    <PickerRow
      name={goal.title}
      selected={selected}
      disabled={disabled}
      onToggle={() => onToggle(goal.id)}
      value={selected ? '✓' : `${Math.round(goal.progressPercentage)}%`}
      valueHidden={selected}
      valueClassName="font-mono text-xs text-[var(--fg-2)]"
      controlClassName="orbit-list-row-body flex min-h-12 w-full min-w-0 items-center rounded-[12px] px-2 py-1 text-left disabled:opacity-40"
      actionsClassName="flex items-center justify-between gap-2"
    />
  )
}

function GoalPickerList({ goals, selectedIds, atLimit, onToggle }: Readonly<GoalPickerListProps>) {
  const t = useTranslations()
  return <PickerList items={goals} getName={(goal) => goal.title} getKey={(goal) => goal.id} searchLabel={t('habits.form.searchGoals')} renderRow={(goal) => {
    const selected = selectedIds.has(goal.id)
    return <GoalPickerRow goal={goal} selected={selected} disabled={!selected && atLimit} onToggle={onToggle} />
  }} />
}

/** Every goal of the account, the list a habit links its goals from. */
export function useLinkableGoals() {
  return useQuery({
    queryKey: goalKeys.lists(),
    queryFn: async (): Promise<Goal[]> => {
      const response = await fetchJson<GoalsListResponse | Goal[]>(API.goals.list)
      return Array.isArray(response) ? response : response.items
    },
    staleTime: QUERY_STALE_TIMES.goals,
  })
}

export function GoalLinkingField(props: Readonly<GoalLinkingFieldProps>) {
  const { selectedGoalIds, atGoalLimit, onToggleGoal } = props
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const { data: goals } = useLinkableGoals()
  const { open, setOpen, creating, setCreating, activeGoals, selectedSet, selectedGoals,
    openCreateGoal, handleCreated, initialHabitIds } = useGoalLinking(props, goals, closeSheet)

  return (
    <>
      <ListRow title={t('habits.form.goals')} value={t('habits.form.selectedCount', { count: selectedGoalIds.length })} placement="field" onClick={() => setOpen(true)} />
      {selectedGoals.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-2">
          {selectedGoals.slice(0, 3).map((goal) => <div key={goal.id} className="min-w-0 max-w-full rounded-[8px] bg-[var(--bg-well)] text-sm font-medium text-[var(--fg-2)]"><PersonalTextDetails lines={1}>{goal.title}</PersonalTextDetails></div>)}
          {selectedGoals.length > 3 ? <Chip>{t('habits.form.moreSelected', { count: selectedGoals.length - 3 })}</Chip> : null}
        </div>
      ) : null}
      {open ? (
        <Sheet ref={sheetRef} open virtualizedBody={activeGoals.length >= 21} title={t('habits.form.goals')} actions={activeGoals.length ? <ActionRow><IconButton label={t('goals.create')} onClick={openCreateGoal} disabled={atGoalLimit}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton></ActionRow> : undefined} onClose={() => setOpen(false)}>
          {activeGoals.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-8 text-center" style={{ gap: 12 }}>
              <p className="max-w-full text-xl font-medium text-[var(--fg-1)]">{t('habits.form.goalInvitation')}</p>
              <IconButton label={t('habits.form.createGoal')} onClick={openCreateGoal} disabled={atGoalLimit}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
            </div>
          ) : (
            <GoalPickerList goals={activeGoals} selectedIds={selectedSet} atLimit={atGoalLimit} onToggle={onToggleGoal} />
          )}
        </Sheet>
      ) : null}
      {creating ? <CreateGoalSheet open initialHabitIds={initialHabitIds} onCreated={handleCreated} onClose={() => setCreating(false)} /> : null}
    </>
  )
}
