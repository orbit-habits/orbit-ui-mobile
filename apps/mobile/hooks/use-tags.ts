import { discardCachedHabitSearches } from '@/lib/habit-mutation-helpers'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
import { API } from '@orbit/shared/api'
import type { SuggestTagsResponse } from '@orbit/shared/types/habit'
import { tagListSchema, type Tag } from '@orbit/shared/types/tag'
import { apiClient } from '@/lib/api-client'
import {
  buildQueuedMutation,
  cancelQueuedDeleteForUndo,
  createQueuedAck,
  createTempEntityId,
  isQueuedResult,
  queueOrExecute,
  withQueuedMarker,
} from '@/lib/offline-mutations'
import { useTranslation } from 'react-i18next'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'

export type { Tag } from '@orbit/shared/types/tag'

const pendingCreateTagIds = new WeakMap<{ name: string; color: string }, string>()

export function useTags() {
  const query = useQuery({
    queryKey: tagKeys.lists(),
    queryFn: () => apiClient(API.tags.list, {}, tagListSchema),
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

  return useMutation({
    mutationFn: async (vars: { name: string; color: string }) => {
      const tempId = pendingCreateTagIds.get(vars) ?? createTempEntityId('tag')
      const mutation = buildQueuedMutation({
        type: 'createTag',
        scope: 'tags',
        endpoint: API.tags.create,
        method: 'POST',
        payload: vars,
        entityType: 'tag',
        clientEntityId: tempId,
      })

      return queueOrExecute({
        mutation,
        execute: async () => apiClient<{ id: string }>(API.tags.create, {
          method: 'POST',
          body: JSON.stringify(vars),
        }),
        queuedResult: withQueuedMarker({ id: tempId }, mutation.id),
      })
    },

    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: tagKeys.all })
      const previousLists = queryClient.getQueriesData<Tag[]>({ queryKey: tagKeys.lists() })
      const tempId = createTempEntityId('tag')
      pendingCreateTagIds.set(vars, tempId)
      appendOptimisticTag(queryClient, tempId, vars.name, vars.color)
      return { previousLists, tempId, request: vars }
    },

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
      if (context?.request) pendingCreateTagIds.delete(context.request)
    },

    onSuccess: (result, _vars, context) => {
      pendingCreateTagIds.delete(context.request)
      if (isQueuedResult(result) || !context.tempId) return
      syncCreatedTagId(queryClient, context.tempId, result.id)
    },

    onSettled: (data) => {
      if (isQueuedResult(data)) {
        discardCachedHabitSearches(queryClient)
        return
      }
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useUpdateTag() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ tagId, name, color }: { tagId: string; name: string; color: string }) => {
      const payload = { name, color }
      const mutation = buildQueuedMutation({
        type: 'updateTag',
        scope: 'tags',
        endpoint: API.tags.update(tagId),
        method: 'PUT',
        payload,
        entityType: 'tag',
        targetEntityId: tagId,
      })

      return queueOrExecute({
        mutation,
        execute: async () => apiClient<void>(API.tags.update(tagId), {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
        queuedResult: createQueuedAck(mutation.id),
      })
    },

    onMutate: ({ tagId, name, color }) => applyOptimisticTagUpdate(queryClient, tagId, name, color),

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: (data) => {
      if (isQueuedResult(data)) {
        discardCachedHabitSearches(queryClient)
        return
      }
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useRestoreTag() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showSuccess, showError } = useAppToast()

  return useMutation({
    mutationFn: async (tagId: string) => {
      const mutation = buildQueuedMutation({
        type: 'restoreTag',
        scope: 'tags',
        endpoint: API.tags.restore(tagId),
        method: 'POST',
        payload: null,
        entityType: 'tag',
        targetEntityId: tagId,
      })

      return queueOrExecute({
        mutation,
        execute: async () => apiClient<void>(API.tags.restore(tagId), { method: 'POST' }),
        queuedResult: createQueuedAck(mutation.id),
      })
    },

    onSuccess: () => {
      showSuccess(t('undo.restored'))
    },

    onError: () => {
      showError(t('undo.restoreFailed'))
    },

    onSettled: (data) => {
      if (isQueuedResult(data)) {
        discardCachedHabitSearches(queryClient)
        return
      }
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useDeleteTag() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const restoreTagMutation = useRestoreTag()
  const showUndoToast = useUndoToast()

  return useMutation({
    mutationFn: async (tagId: string) => {
      const mutation = buildQueuedMutation({
        type: 'deleteTag',
        scope: 'tags',
        endpoint: API.tags.delete(tagId),
        method: 'DELETE',
        payload: null,
        entityType: 'tag',
        targetEntityId: tagId,
      })

      return queueOrExecute({
        mutation,
        execute: async () => apiClient<void>(API.tags.delete(tagId), { method: 'DELETE' }),
        queuedResult: createQueuedAck(mutation.id),
      })
    },

    onSuccess: (data, tagId, context) => {
      const queuedMutationId = isQueuedResult(data) ? data.queuedMutationId : undefined
      showUndoToast(t('undo.tagDeleted'), () => {
        if (!queuedMutationId) {
          restoreTagMutation.mutate(tagId)
          return
        }
        void cancelQueuedDeleteForUndo(queuedMutationId).then((outcome) => {
          if (outcome !== 'replayed') {
            restoreTagMutationContext(queryClient, context)
            void invalidateTagMutationQueries(queryClient)
          }
          if (outcome === 'dropped') useOfflineSyncStore.getState().dismissDrop(queuedMutationId)
          else if (outcome === 'replayed' || outcome === 'uncertain') restoreTagMutation.mutate(tagId)
        })
      }, queuedMutationId)
    },

    onMutate: (tagId: string) => applyOptimisticTagDelete(queryClient, tagId),

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: (data) => {
      if (isQueuedResult(data)) {
        discardCachedHabitSearches(queryClient)
        return
      }
      void invalidateTagMutationQueries(queryClient)
    },
  })
}

export function useSuggestTags() {
  // react-doctor-disable-next-line query-mutation-missing-invalidation -- Returns AI tag suggestions for the picker; it mutates no persisted state, so there is nothing to invalidate. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  return useMutation({
    mutationFn: ({
      title,
      description,
      language,
    }: {
      title: string
      description: string | null
      language: string
    }) =>
      apiClient<SuggestTagsResponse>(API.tags.suggest, {
        method: 'POST',
        body: JSON.stringify({ title, description, language }),
      }),
  })
}

export function useAssignTags() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ habitId, tagIds }: { habitId: string; tagIds: string[] }) => {
      const payload = { tagIds }
      const mutation = buildQueuedMutation({
        type: 'assignTags',
        scope: 'tags',
        endpoint: API.tags.assign(habitId),
        method: 'PUT',
        payload,
        targetEntityId: habitId,
        dependsOn: tagIds.filter((tagId) => tagId.startsWith('offline-')),
      })

      return queueOrExecute({
        mutation,
        execute: async () => apiClient<void>(API.tags.assign(habitId), {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
        queuedResult: createQueuedAck(mutation.id),
      })
    },

    onMutate: ({ habitId, tagIds }) => applyOptimisticAssignedTags(queryClient, habitId, tagIds),

    onError: (_err, _vars, context) => {
      restoreTagMutationContext(queryClient, context)
    },

    onSettled: (data) => {
      if (isQueuedResult(data)) {
        discardCachedHabitSearches(queryClient)
        return
      }
      void invalidateTagMutationQueries(queryClient)
    },
  })
}
