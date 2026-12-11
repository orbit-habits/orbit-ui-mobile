'use client'

import { IconButton } from '@/components/ui/icon-button'

import { lazy, Suspense } from 'react'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { Plus, X } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { GoalHabitsSelectionNote } from './goal-habits-selection-note'
import { createGoalHabitPicker, type GoalHabitsPickerProps } from '@orbit/shared/hooks'
import { MAX_HABITS_PER_GOAL } from '@orbit/shared/validation'
import { toggleSelectedId } from '@orbit/shared/utils'
import { useHabits } from '@/hooks/use-habit-queries'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { PickerList } from '@/components/ui/picker-list'
import { PickerRow } from '@/components/ui/picker-row'
import { PillButton } from '@/components/ui/pill-button'
import { CapacityNotice } from '@/components/ui/capacity-notice'

/** The habit list and the lazy habit form of a goal. The guided goal flow shares this one instance. */
export const goalHabitPicker = createGoalHabitPicker({
  useState: useAccountScopedState, getAccountGeneration, useHabits: () => useHabits({}),
  loadModule: () => import('@/components/habits/create-habit-modal'), lazy,
})
const { CreateHabitModal, useGoalHabitCreation } = goalHabitPicker

export function GoalHabitsPicker({ selectedIds, goalType, onChange, disabled, onClose }: Readonly<GoalHabitsPickerProps>) {
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const { creatingHabit, setCreatingHabit, habitFormState, openHabitForm, habits, items } = useGoalHabitCreation(closeSheet)
  const atLimit = selectedIds.length >= MAX_HABITS_PER_GOAL
  if (creatingHabit) return <Suspense fallback={null}><CreateHabitModal open onOpenChange={(open) => { if (!open) setCreatingHabit(false) }} /></Suspense>
  return <Sheet ref={sheetRef} open actions={<PillButton onClick={() => closeSheet()}>{t('common.done')}</PillButton>} title={t('goals.linkedHabits')} onClose={onClose} virtualizedBody={items.length >= 21}>
    {habits.isLoading ? <Skeleton variant="settings" rows={3} label={t('common.loading')} /> : habits.isError ? <InlineLoadError message={t('goals.form.habitsError')} onRetry={() => void habits.refetch()} /> : <PickerList inset={false} items={items} getKey={(habit) => habit.id} getName={(habit) => habit.title} searchLabel={t('goals.form.searchHabits')} empty={<EmptyState title={t('goals.form.habitsInvitation')} action={<IconButton label={t('habits.createHabit')} disabled={disabled || habitFormState === 'loading'} loading={habitFormState === 'loading'} onClick={() => void openHabitForm()}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} />} emptySearch={<EmptyState title={t('habits.moveParent.noSearchResults')} action={<IconButton label={t('common.close')} onClick={() => closeSheet()}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} />} renderRow={(habit) => {
      const selected = selectedIds.includes(habit.id)
      return <PickerRow name={habit.title} selected={selected} disabled={disabled || (!selected && atLimit)} onToggle={() => onChange(toggleSelectedId(selectedIds, habit.id))} value={selected ? '✓' : ''} valueHidden />
    }} />}
    {habitFormState === 'error' ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{t('goals.form.habitFormError')}</p> : null}
    <GoalHabitsSelectionNote selectedIds={selectedIds} goalType={goalType} />
    {atLimit ? <CapacityNotice message={t('goals.detail.linkedLimit', { count: MAX_HABITS_PER_GOAL })} /> : null}
  </Sheet>
}
