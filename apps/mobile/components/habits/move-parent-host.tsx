import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { createMoveParentActions, createMoveParentState, type MoveParentState } from '@orbit/shared/hooks/move-parent-core'
import { getMoveParentInventory, getSharedMoveParentId } from '@orbit/shared/utils/move-parent'
import { getMoveParentSelection, validateMoveTarget } from '@/components/habit-list/tree-helpers'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { useHabits } from '@/hooks/use-habit-queries'
import { useMoveHabitParent } from '@/hooks/use-move-habit-parent'
import { useConfig } from '@/hooks/use-config'
import { getAccountGeneration } from '@/lib/session-epoch'
import { MoveParentDialog } from '@/components/habit-list/move-parent-dialog'

/** The page that moves one habit under another habit, opened from the menu of the page of the habit. */
export function MoveParentHost({ habit, onClose }: Readonly<{ habit: NormalizedHabit; onClose: () => void }>) {
  const { t } = useTranslation()
  const { config } = useConfig()
  const maxHabitDepth = config.limits.maxHabitDepth
  const [accountGeneration] = useState(getAccountGeneration)
  const [state, setState] = useState<MoveParentState>(() => ({
    ...createMoveParentState(), open: true, habitId: habit.id, bulkIds: null,
    selectedParentId: getSharedMoveParentId(new Map([[habit.id, habit]]), [habit.id]),
  }))
  const operation = useRef<object | null>(null)
  useLayoutEffect(() => {
    operation.current = state.operation
    return () => { operation.current = null }
  }, [state.operation])
  const scheduledQuery = useHabits({}, { enabled: true })
  const generalQuery = useHabits({ isGeneral: true }, { enabled: true })
  const inventory = getMoveParentInventory(scheduledQuery, generalQuery)
  const moveSingle = useMoveHabitParent()
  const { moveIds, sharedMoveParentId, moveParentOptions, selectedMoveOption, inventoryState } = getMoveParentSelection(
    { ...inventory, maxHabitDepth, t, validateMoveTarget: (target, source) => validateMoveTarget({ ...inventory, maxHabitDepth, t }, target, source) },
    state.habitId, state.selectedParentId, state.targetChosen,
  )
  const canSubmit = !inventoryState && state.targetChosen && moveIds.length > 0 && !state.pending && selectedMoveOption !== null && !selectedMoveOption.disabled
  const { confirm, select } = createMoveParentActions({
    state, applyState: setState, habitsById: inventory.habitsById, selectedHabitIds: undefined,
    canSubmit, getAccountGeneration,
    moveSingle: (habitId, parentId) => moveSingle.mutateAsync({ habitId, data: { parentId } }),
    partialError: t('habits.moveParent.errorPartial'),
    formatError: (error) => getFriendlyErrorMessage(error, t, 'habits.moveParent.errorPartial'),
  })
  return <MoveParentDialog t={t} visible isPending={state.pending}
    movingHabitTitle={inventory.habitsById.get(habit.id)?.title ?? habit.title}
    movingHabitParentId={sharedMoveParentId} movingHabitCount={undefined}
    error={state.error} inventoryState={inventoryState} onRetryInventory={() => { void scheduledQuery.refetch(); void generalQuery.refetch() }}
    options={moveParentOptions} selectedMoveParentId={state.selectedParentId} canSubmit={canSubmit}
    onClose={onClose} onConfirm={() => confirm(() => operation.current === state.operation && getAccountGeneration() === accountGeneration)} onSelectOption={select} />
}
