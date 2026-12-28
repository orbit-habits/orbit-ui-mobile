'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import {
  appendOptimisticTag,
  applyOptimisticAssignedTags,
  applyOptimisticTagDelete,
  applyOptimisticTagUpdate,
  invalidateTagMutationQueries,
  QUERY_STALE_TIMES,
  restoreTagMutationContext,
  syncCreatedTagId,
  tagKeys,
} from '@orbit/shared/query'
import type { Tag } from '@orbit/shared/types/tag'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { assignTags, createTag, deleteTag, getTags, restoreTag, suggestTags, updateTag } from '@/lib/actions/tags'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'

export type { Tag } from '@orbit/shared/types/tag'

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
    isError: query.isError && query.data === undefined,
    error: query.error,
    retry: () => { void query.refetch() },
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

    onMutate: ({ tagId, name, color }) => applyOptimisticTagUpdate(queryClient, tagId, name, color),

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

    onMutate: (tagId) => applyOptimisticTagDelete(queryClient, tagId),

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: () => {
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useSuggestTags() {
  // react-doctor-disable-next-line query-mutation-missing-invalidation -- on-demand AI tag suggestions are a query-shaped mutation that mutates no server or cached state, so there is nothing to invalidate; https://github.com/orbit-habits/orbit-ui-mobile/issues/243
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

    onMutate: ({ habitId, tagIds }) => applyOptimisticAssignedTags(queryClient, habitId, tagIds),

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: () => {
      void invalidateTagMutationQueries(queryClient)
    },
  })
}
