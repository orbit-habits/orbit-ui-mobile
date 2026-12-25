'use client'

import type { HabitDetailUpdates, HabitListKey, HabitListSnapshots } from '@orbit/shared/query'
import { snapshotHabitLists } from '@/lib/habit-mutation-helpers'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { habitKeys, refetchHabitLists, tagKeys, QUERY_STALE_TIMES, restoreCachedHabitDetails, updateCachedHabitDetails, restoreCachedHabitLists } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import type { Tag } from '@orbit/shared/types/tag'
import {
  appendTag,
  mapHabitTagReferences,
  removeTagFromList,
  resolveHabitTags,
  setHabitTags,
  updateTagInList,
  getFriendlyErrorMessage,
} from '@orbit/shared/utils'
import { assignTags, createTag, deleteTag, getTags, restoreTag, suggestTags, updateTag } from '@/lib/actions/tags'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'

export type { Tag } from '@orbit/shared/types/tag'

type TagQueryClient = ReturnType<typeof useQueryClient>
type TagMutationContext = {
  previousLists?: ReadonlyArray<readonly [readonly unknown[], Tag[] | undefined]>
  previousHabitLists?: HabitListSnapshots
  previousHabitDetails?: HabitDetailUpdates
  tempId?: string
}

function restoreQueryLists<TData>(
  queryClient: TagQueryClient,
  previousLists: ReadonlyArray<readonly [readonly unknown[], TData | undefined]>,
): void {
  for (const [key, value] of previousLists) {
    if (value) queryClient.setQueryData(key, value)
  }
}

function renameHabitTagReferences(
  tagId: string,
  name: string,
  color: string,
): (tags: Tag[]) => Tag[] {
  return (tags) => tags.map((tag) => (tag.id === tagId ? { ...tag, name, color } : tag))
}

function removeHabitTagReferences(tagId: string): (tags: Tag[]) => Tag[] {
  return (tags) => tags.filter((tag) => tag.id !== tagId)
}

function restoreTagMutationContext(
  queryClient: TagQueryClient,
  context: TagMutationContext | undefined,
): void {
  if (context?.previousLists) {
    restoreQueryLists(queryClient, context.previousLists)
  }
  if (context?.previousHabitLists) {
    restoreCachedHabitLists(queryClient, context.previousHabitLists)
  }
  if (context?.previousHabitDetails) restoreCachedHabitDetails(queryClient, context.previousHabitDetails)
}

async function invalidateTagMutationQueries(queryClient: TagQueryClient): Promise<void> {
  void refetchHabitLists(queryClient)
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: tagKeys.all }),
    queryClient.invalidateQueries({ queryKey: habitKeys.details() }),
    queryClient.invalidateQueries({ queryKey: habitKeys.searches() }),
  ])
}

function getAvailableTags(queryClient: TagQueryClient): Tag[] {
  return queryClient
    .getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
    .flatMap(([, tags]) => tags ?? [])
}

function updateHabitTagReferences(
  queryClient: TagQueryClient,
  updater: (tags: Tag[]) => Tag[],
): HabitDetailUpdates {
  queryClient.setQueriesData<HabitScheduleItem[], { queryKey: HabitListKey }>(
    { queryKey: habitKeys.lists() },
    (old) => mapHabitTagReferences(old, updater),
  )
  return updateCachedHabitDetails(queryClient, (habit) => habit.tags ? { tags: updater(habit.tags) } : {})
}

function appendOptimisticTag(
  queryClient: TagQueryClient,
  tempId: string,
  name: string,
  color: string,
): void {
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    appendTag(old, { id: tempId, name, color }),
  )
}

function syncCreatedTagId(
  queryClient: TagQueryClient,
  tempId: string,
  nextId: string,
): void {
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    updateTagInList(old, tempId, { id: nextId }),
  )
}

function setOptimisticTagDetails(
  queryClient: TagQueryClient,
  tagId: string,
  name: string,
  color: string,
): void {
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    updateTagInList(old, tagId, { name, color }),
  )
}

function setOptimisticDeletedTag(queryClient: TagQueryClient, tagId: string): void {
  queryClient.setQueriesData<Tag[]>({ queryKey: tagKeys.lists() }, (old) =>
    removeTagFromList(old, tagId),
  )
}

function setOptimisticAssignedTags(
  queryClient: TagQueryClient,
  habitId: string,
  nextTags: Tag[],
): HabitDetailUpdates {
  queryClient.setQueriesData<HabitScheduleItem[], { queryKey: HabitListKey }>(
    { queryKey: habitKeys.lists() },
    (old) => setHabitTags(old, habitId, nextTags),
  )
  return updateCachedHabitDetails(queryClient, (habit) => habit.id === habitId ? { tags: nextTags } : {})
}

export function useTags() {
  const query = useQuery({
    queryKey: tagKeys.lists(),
    queryFn: () => getTags(),
    staleTime: QUERY_STALE_TIMES.tags,
  })

  return {
    tags: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
  }
}

export function useCreateTag() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: ({ name, color }: { name: string; color: string }, intendedAccountId) =>
      createTag(name, color, intendedAccountId),

    onMutate: async ({ name, color }) => {
      await queryClient.cancelQueries({ queryKey: tagKeys.all })

      const previousLists = queryClient.getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
      const tempId = `web-tag-${crypto.randomUUID()}`

      appendOptimisticTag(queryClient, tempId, name, color)

      return { previousLists, tempId }
    },

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSuccess: (result, _vars, context) => {
      if (!context.tempId) return

      syncCreatedTagId(queryClient, context.tempId, result.id)
    },

    onSettled: () => {
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useUpdateTag() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: (
      { tagId, name, color }: { tagId: string; name: string; color: string },
      intendedAccountId,
    ) => updateTag(tagId, name, color, intendedAccountId),

    onMutate: async ({ tagId, name, color }) => {
      await queryClient.cancelQueries({ queryKey: tagKeys.all })
      await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
      await queryClient.cancelQueries({ queryKey: habitKeys.details() })

      const previousLists = queryClient.getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
      const previousHabitLists = snapshotHabitLists(queryClient)

      setOptimisticTagDetails(queryClient, tagId, name, color)
      const previousHabitDetails = updateHabitTagReferences(queryClient, renameHabitTagReferences(tagId, name, color))

      return { previousLists, previousHabitLists, previousHabitDetails }
    },

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: () => {
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useRestoreTag() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showSuccess, showError } = useAppToast()

  return useAccountScopedMutation({
    mutationFn: (tagId: string, intendedAccountId) => restoreTag(tagId, intendedAccountId),

    onSuccess: () => {
      void invalidateTagMutationQueries(queryClient)
      showSuccess(t('undo.restored'))
    },

    onError: (error) => {
      showError(getFriendlyErrorMessage(error, t, 'undo.restoreFailed'))
    },
  })
}

export function useDeleteTag() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const restoreTagMutation = useRestoreTag()
  const showUndoToast = useUndoToast()

  return useAccountScopedMutation({
    mutationFn: (tagId: string, intendedAccountId) => deleteTag(tagId, intendedAccountId),

    onSuccess: (_data, tagId) => {
      showUndoToast(t('undo.tagDeleted'), () => restoreTagMutation.mutate(tagId))
    },

    onMutate: async (tagId) => {
      await queryClient.cancelQueries({ queryKey: tagKeys.all })
      await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
      await queryClient.cancelQueries({ queryKey: habitKeys.details() })

      const previousLists = queryClient.getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
      const previousHabitLists = snapshotHabitLists(queryClient)

      setOptimisticDeletedTag(queryClient, tagId)
      const previousHabitDetails = updateHabitTagReferences(queryClient, removeHabitTagReferences(tagId))

      return { previousLists, previousHabitLists, previousHabitDetails }
    },

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: () => {
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useSuggestTags() {
  // react-doctor-disable-next-line query-mutation-missing-invalidation -- on-demand AI tag suggestions are a query-shaped mutation that mutates no server or cached state, so there is nothing to invalidate; https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  return useAccountScopedMutation({
    mutationFn: ({
      title,
      description,
      language,
    }: {
      title: string
      description: string | null
      language: string
    }, intendedAccountId) => suggestTags(title, description, language, intendedAccountId),
  })
}

export function useAssignTags() {
  const queryClient = useQueryClient()

  return useAccountScopedMutation({
    mutationFn: ({ habitId, tagIds }: { habitId: string; tagIds: string[] }, intendedAccountId) =>
      assignTags(habitId, tagIds, intendedAccountId),

    onMutate: async ({ habitId, tagIds }) => {
      await queryClient.cancelQueries({ queryKey: habitKeys.lists() })
      await queryClient.cancelQueries({ queryKey: habitKeys.details() })

      const previousHabitLists = snapshotHabitLists(queryClient)
      const availableTags = getAvailableTags(queryClient)
      const nextTags = resolveHabitTags(availableTags, tagIds)

      const previousHabitDetails = setOptimisticAssignedTags(queryClient, habitId, nextTags)

      return { previousHabitLists, previousHabitDetails }
    },

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: () => {
      void invalidateTagMutationQueries(queryClient)
    },
  })
}
