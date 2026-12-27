import type { QueryClient } from '@tanstack/query-core'
import type { HabitScheduleItem } from '../types/habit'
import type { Tag } from '../types/tag'
import {
  appendTag,
  mapHabitTagReferences,
  removeTagFromList,
  resolveHabitTags,
  setHabitTags,
  updateTagInList,
} from '../utils/tag-cache'
import {
  refetchHabitLists,
  restoreCachedHabitDetails,
  restoreCachedHabitLists,
  updateCachedHabitDetails,
  type HabitDetailUpdates,
} from './habit-cache'
import { habitKeys, tagKeys, type HabitListKey, type HabitListSnapshots } from './keys'

export interface TagMutationContext {
  previousLists?: readonly (readonly [readonly unknown[], Tag[] | undefined])[]
  previousHabitLists?: HabitListSnapshots
  previousHabitDetails?: HabitDetailUpdates
  tempId?: string
}

function snapshotTagHabitLists(queryClient: QueryClient): HabitListSnapshots {
  return queryClient.getQueriesData<HabitScheduleItem[]>({
    queryKey: habitKeys.lists(),
  }).filter((entry): entry is [HabitListKey, HabitScheduleItem[] | undefined] => entry[0][0] === 'habits' && entry[0][1] === 'list')
}

function updateHabitTagReferences(
  queryClient: QueryClient,
  updater: (tags: Tag[]) => Tag[],
): HabitDetailUpdates {
  queryClient.setQueriesData<HabitScheduleItem[], { queryKey: HabitListKey }>(
    { queryKey: habitKeys.lists() },
    (old) => mapHabitTagReferences(old, updater),
  )
  return updateCachedHabitDetails(queryClient, (habit) => habit.tags ? { tags: updater(habit.tags) } : {})
}

export function restoreTagMutationContext(
  queryClient: QueryClient,
  context: TagMutationContext | undefined,
): void {
  if (context?.previousLists) {
    for (const [key, value] of context.previousLists) {
      if (value) queryClient.setQueryData(key, value)
    }
  }
  if (context?.previousHabitLists) {
    restoreCachedHabitLists(queryClient, context.previousHabitLists)
  }
  if (context?.previousHabitDetails) restoreCachedHabitDetails(queryClient, context.previousHabitDetails)
}

export async function invalidateTagMutationQueries(queryClient: QueryClient): Promise<void> {
  void refetchHabitLists(queryClient)
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: tagKeys.all }),
    queryClient.invalidateQueries({ queryKey: habitKeys.details() }),
    queryClient.invalidateQueries({ queryKey: habitKeys.searches() }),
  ])
}

export function appendOptimisticTag(
  queryClient: QueryClient,
  tempId: string,
  name: string,
  color: string,
): void {
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    appendTag(old, { id: tempId, name, color }),
  )
}

export function syncCreatedTagId(
  queryClient: QueryClient,
  tempId: string,
  nextId: string,
): void {
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    updateTagInList(old, tempId, { id: nextId }),
  )
}

export async function applyOptimisticTagUpdate(
  queryClient: QueryClient,
  tagId: string,
  name: string,
  color: string,
): Promise<TagMutationContext> {
  await queryClient.cancelQueries({ queryKey: tagKeys.all })
  await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
  await queryClient.cancelQueries({ queryKey: habitKeys.details() })
  const previousLists = queryClient.getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
  const previousHabitLists = snapshotTagHabitLists(queryClient)
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    updateTagInList(old, tagId, { name, color }),
  )
  const previousHabitDetails = updateHabitTagReferences(
    queryClient,
    (tags) => tags.map((tag) => (tag.id === tagId ? { ...tag, name, color } : tag)),
  )
  return { previousLists, previousHabitLists, previousHabitDetails }
}

export async function applyOptimisticTagDelete(
  queryClient: QueryClient,
  tagId: string,
): Promise<TagMutationContext> {
  await queryClient.cancelQueries({ queryKey: tagKeys.all })
  await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
  await queryClient.cancelQueries({ queryKey: habitKeys.details() })
  const previousLists = queryClient.getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
  const previousHabitLists = snapshotTagHabitLists(queryClient)
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    removeTagFromList(old, tagId),
  )
  const previousHabitDetails = updateHabitTagReferences(
    queryClient,
    (tags) => tags.filter((tag) => tag.id !== tagId),
  )
  return { previousLists, previousHabitLists, previousHabitDetails }
}

export async function applyOptimisticAssignedTags(
  queryClient: QueryClient,
  habitId: string,
  tagIds: readonly string[],
): Promise<TagMutationContext> {
  await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
  await queryClient.cancelQueries({ queryKey: habitKeys.details() })
  const previousHabitLists = snapshotTagHabitLists(queryClient)
  const availableTags = queryClient
    .getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
    .flatMap(([, tags]) => tags ?? [])
  const nextTags = resolveHabitTags(availableTags, [...tagIds])
  queryClient.setQueriesData<HabitScheduleItem[], { queryKey: HabitListKey }>(
    { queryKey: habitKeys.lists() },
    (old) => setHabitTags(old, habitId, nextTags),
  )
  const previousHabitDetails = updateCachedHabitDetails(queryClient, (habit) => habit.id === habitId ? { tags: nextTags } : {})
  return { previousHabitLists, previousHabitDetails }
}
