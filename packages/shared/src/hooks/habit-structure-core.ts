import type { QueryClient } from '@tanstack/query-core'
import type { ChecklistItem,HabitDetail,HabitFullDetail,HabitScheduleItem,UpdateHabitRequest } from '../types/habit'
import { habitKeys } from '../query/keys'
import { isCachedValueUnchanged,updateCachedHabitDetails } from '../query/habit-cache'
import { updateCachedHabitLists } from '../query/habit-cache'
import { optimisticPatchHabit } from '../utils/habit-optimistic'
import { optimisticMoveHabitParent } from '../utils/habit-parent-optimistic'



export function applyHabitStructurePatch(queryClient: QueryClient, habitId: string, request: UpdateHabitRequest, patch: Partial<HabitScheduleItem>) {
  const parentId = request.clearParent === true ? null : request.parentId ?? undefined
  const parentChange = parentId === undefined ? undefined : { habitId, parentId }
  const previousDetails = updateCachedHabitDetails(queryClient, habit => habit.id === habitId
    ? { ...patch, ...(parentChange ? { parentId } : {}) } : {}, parentChange)
  updateCachedHabitLists(queryClient, items => {
    const patched = optimisticPatchHabit(items, habitId, patch)
    return parentChange ? optimisticMoveHabitParent(patched, habitId, parentChange.parentId, true) : patched
  })
  return previousDetails
}

export function applyHabitChecklistDetails(queryClient: QueryClient, habitId: string, items: ChecklistItem[]) {
  const previousDetail = queryClient.getQueryData<HabitDetail>(habitKeys.detail(habitId))
  const previousFullDetail = queryClient.getQueryData<HabitFullDetail>(habitKeys.fullDetail(habitId))
  queryClient.setQueryData<HabitDetail>(habitKeys.detail(habitId), old => old ? { ...old, checklistItems: items } : old)
  queryClient.setQueryData<HabitFullDetail>(habitKeys.fullDetail(habitId), old => old ? { ...old, habit: { ...old.habit, checklistItems: items } } : old)
  return { previousDetail, previousFullDetail }
}

/** Restores the checklist of one habit in its detail caches, only while a cache still holds the failed value, so a newer write to the detail stays. */
export function rollbackHabitChecklistDetails(
  queryClient: QueryClient,
  habitId: string,
  failedItems: ChecklistItem[],
  { previousDetail, previousFullDetail }: ReturnType<typeof applyHabitChecklistDetails>,
) {
  queryClient.setQueryData<HabitDetail>(habitKeys.detail(habitId), old => old && previousDetail && isCachedValueUnchanged(old.checklistItems, failedItems)
    ? { ...old, checklistItems: previousDetail.checklistItems } : old)
  queryClient.setQueryData<HabitFullDetail>(habitKeys.fullDetail(habitId), old => old && previousFullDetail && isCachedValueUnchanged(old.habit.checklistItems, failedItems)
    ? { ...old, habit: { ...old.habit, checklistItems: previousFullDetail.habit.checklistItems } } : old)
}
