'use client'

import { useEffect,useLayoutEffect,useRef } from 'react'
import { createUseParentPromptQueue, type ParentPromptInputs } from '@orbit/shared/hooks'
import { useAccountScopedState,useResetOnAccountChange } from '@/hooks/use-session-reset'
import type { useHabitListQueries,useHabitListVisibility,useHabitRecentCompletions } from './use-habit-list-state'
import type { HabitView } from './habit-list/tree-helpers'
/** @public packages/shared/src/__tests__/hook-ownership.test.ts reads these to prove that both apps run the one shared queue. */
export { createParentPromptQueue, transitionParentPromptQueue } from '@orbit/shared/hooks'

const useSharedParentPromptQueue = createUseParentPromptQueue({ useState: useAccountScopedState, useEffect, useLayoutEffect, useRef, useResetOnAccountChange })

type ParentPromptQueueInputs = Pick<ParentPromptInputs, 'additionalHabitsById' | 'additionalHabitsUpdatedAtById'> & Pick<ReturnType<typeof useHabitListQueries>, 'selectedDateStr' | 'getChildren' | 'habitsById' | 'habitsQuery' | 'profile' | 'skipHabit' | 'logHabit' | 'bulkLog' | 'bulkSkip' | 'showError' | 't' | 'selectedDate'> & Pick<ReturnType<typeof useHabitListVisibility>, 'visibility'> & { view: HabitView } & Pick<ReturnType<typeof useHabitRecentCompletions>, 'markRecentlyCompleted' | 'clearRecentlyCompleted'>

export function useParentPromptQueue(inputs: ParentPromptQueueInputs) {
  return useSharedParentPromptQueue({ ...inputs, updatedAt: inputs.habitsQuery.dataUpdatedAt,
    logHabit: inputs.logHabit.mutateAsync, skipHabit: inputs.skipHabit.mutateAsync,
    bulkLog: (items) => inputs.bulkLog.mutateAsync(items), bulkSkip: (items) => inputs.bulkSkip.mutateAsync(items),
    bulkSkipGroup: inputs.bulkSkip.mutateAsync,
    showToggle: inputs.logHabit.showToggle,
  })
}
