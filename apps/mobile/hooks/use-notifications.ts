import { useCallback, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  useInfiniteQuery,
  useQuery,
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import {
  notificationKeys,
  attachNotificationPolling,
  QUERY_STALE_TIMES,
  pickQueryFields,
} from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import {
  notificationsResponseSchema,
  type NotificationsResponse,
} from '@orbit/shared/types/notification'
import { apiClient } from '@/lib/api-client'
import {
  changeNotificationLists,
  createEmptyNotificationsResponse,
  deleteNotificationFromList,
  invalidateNotificationList,
  markAllNotificationsReadInList,
  markNotificationReadInList,
  mergeNotificationPages,
  nextNotificationsOffset,
  NOTIFICATIONS_PAGE_SIZE,
  restoreNotificationLists,
  snapshotNotificationLists,
} from '@/lib/notification-cache-helpers'
import {
  buildQueuedMutation,
  createQueuedAck,
  isQueuedResult,
  queueOrExecute,
} from '@/lib/offline-mutations'
import { createSessionScopedRunner } from '@orbit/shared/utils/session-scope'
import { useAppToast } from '@/hooks/use-app-toast'
import { getSessionEpoch } from '@/lib/session-epoch'

const runForNotificationSession = createSessionScopedRunner(getSessionEpoch)

async function cancelNotificationListForSession(
  queryClient: QueryClient,
  sessionEpoch: number,
): Promise<void> {
  await runForNotificationSession(
    sessionEpoch,
    () => queryClient.cancelQueries({ queryKey: notificationKeys.lists() }),
  )
}

export function useNotifications() {
  const queryClient = useQueryClient()
  useEffect(() => attachNotificationPolling(queryClient), [queryClient])

  const query = useQuery({
    queryKey: notificationKeys.lists(),
    queryFn: () => apiClient<NotificationsResponse>(API.notifications.list, undefined, notificationsResponseSchema),
    staleTime: QUERY_STALE_TIMES.notifications,
  })

  const notifications = query.data?.items ?? []
  const unreadCount = query.data?.unreadCount ?? 0

  return pickQueryFields(query, ['data', 'error', 'errorUpdateCount', 'isError', 'isFetching', 'isLoading', 'isPending', 'isSuccess', 'refetch'], {
    notifications,
    unreadCount,
  })
}

/** The notices after the first page. A page is read when `loadMore` runs, and an error of it stays here until `loadMore` runs again. */
export function useOlderNotifications(list: NotificationsResponse | undefined) {
  const query = useInfiniteQuery({
    queryKey: notificationKeys.older(),
    queryFn: ({ pageParam }) => apiClient<NotificationsResponse>(`${API.notifications.list}?offset=${pageParam}&limit=${NOTIFICATIONS_PAGE_SIZE}`, undefined, notificationsResponseSchema),
    initialPageParam: NOTIFICATIONS_PAGE_SIZE,
    getNextPageParam: (page: NotificationsResponse, _pages: NotificationsResponse[], offset: number) => nextNotificationsOffset(page, offset),
    enabled: ({ state }) => state.data !== undefined,
    staleTime: QUERY_STALE_TIMES.notifications,
  })
  const { data: older, fetchNextPage, hasNextPage } = query
  const items = useMemo(() => mergeNotificationPages(list, older), [list, older])
  const lastPage = older?.pages.at(-1)
  // WHY: an API without the two parameters answers with the first page again, so a page with no new notice is the end. https://github.com/thomasluizon/orbit-api/blob/main/src/Orbit.Api/Controllers/NotificationController.cs
  const repeated = lastPage !== undefined && !lastPage.items.some((item) => !list?.items.some((first) => first.id === item.id))
  const hasMore = lastPage === undefined
    ? list !== undefined && nextNotificationsOffset(list, 0) !== undefined
    : hasNextPage && !repeated
  const loadMore = useCallback(() => { void fetchNextPage({ cancelRefetch: false }) }, [fetchNextPage])
  return { items, hasMore, loadMore, isLoadingMore: query.isFetchingNextPage || query.isLoading, loadMoreFailed: query.isError }
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showError } = useAppToast()

  const mutation = useMutation({
    mutationFn: async ({ notificationId, sessionEpoch }: {
      notificationId: string
      sessionEpoch: number
    }) => {
      return runForNotificationSession(sessionEpoch, () => {
        const isCurrent = () => sessionEpoch === getSessionEpoch()
        const queuedMutation = buildQueuedMutation({
          type: 'markNotificationRead',
          scope: 'notifications',
          endpoint: API.notifications.markRead(notificationId),
          method: 'PUT',
          payload: null,
          entityType: 'notification',
          targetEntityId: notificationId,
          dedupeKey: `notification:${notificationId}:read`,
        })

        return queueOrExecute({
          mutation: queuedMutation,
          execute: async () => apiClient<void>(API.notifications.markRead(notificationId), {
            method: 'PUT',
            isCurrent,
          }),
          queuedResult: createQueuedAck(queuedMutation.id),
          isCurrent,
        })
      })
    },

    onMutate: async ({ notificationId, sessionEpoch }) => {
      await cancelNotificationListForSession(queryClient, sessionEpoch)

      const previous = runForNotificationSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        changeNotificationLists(queryClient, (old) => markNotificationReadInList(old, notificationId))
        return snapshot
      })

      return { previous, sessionEpoch }
    },

    onError: (_err, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        restoreNotificationLists(queryClient, context.previous)
        showError(t('notifications.markReadError'))
      })
    },

    onSettled: (data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        if (isQueuedResult(data)) return
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: (notificationId: string) => mutation.mutate({
      notificationId,
      sessionEpoch: getSessionEpoch(),
    }),
    mutateAsync: (notificationId: string) => mutation.mutateAsync({
      notificationId,
      sessionEpoch: getSessionEpoch(),
    }),
  }
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showError } = useAppToast()

  const mutation = useMutation({
    mutationFn: async ({ sessionEpoch }: { sessionEpoch: number }) => {
      return runForNotificationSession(sessionEpoch, () => {
        const isCurrent = () => sessionEpoch === getSessionEpoch()
        const queuedMutation = buildQueuedMutation({
          type: 'markAllNotificationsRead',
          scope: 'notifications',
          endpoint: API.notifications.markAllRead,
          method: 'PUT',
          payload: null,
          dedupeKey: 'notifications:mark-all-read',
        })

        return queueOrExecute({
          mutation: queuedMutation,
          execute: async () => apiClient<void>(API.notifications.markAllRead, { method: 'PUT', isCurrent }),
          queuedResult: createQueuedAck(queuedMutation.id),
          isCurrent,
        })
      })
    },

    onMutate: async ({ sessionEpoch }) => {
      await cancelNotificationListForSession(queryClient, sessionEpoch)

      const previous = runForNotificationSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        changeNotificationLists(queryClient, (old) => markAllNotificationsReadInList(old))
        return snapshot
      })

      return { previous, sessionEpoch }
    },

    onError: (_err, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        restoreNotificationLists(queryClient, context.previous)
        showError(t('notifications.markAllReadError'))
      })
    },

    onSettled: (data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        if (isQueuedResult(data)) return
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: () => mutation.mutate({ sessionEpoch: getSessionEpoch() }),
    mutateAsync: () => mutation.mutateAsync({ sessionEpoch: getSessionEpoch() }),
  }
}

export function useDeleteNotification() {
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: async ({ notificationId, sessionEpoch }: {
      notificationId: string
      sessionEpoch: number
    }) => {
      return runForNotificationSession(sessionEpoch, () => {
        const isCurrent = () => sessionEpoch === getSessionEpoch()
        const queuedMutation = buildQueuedMutation({
          type: 'deleteNotification',
          scope: 'notifications',
          endpoint: API.notifications.delete(notificationId),
          method: 'DELETE',
          payload: null,
          entityType: 'notification',
          targetEntityId: notificationId,
        })

        return queueOrExecute({
          mutation: queuedMutation,
          execute: async () => apiClient<void>(API.notifications.delete(notificationId), {
            method: 'DELETE',
            isCurrent,
          }),
          queuedResult: createQueuedAck(queuedMutation.id),
          isCurrent,
        })
      })
    },

    onMutate: async ({ notificationId, sessionEpoch }) => {
      await cancelNotificationListForSession(queryClient, sessionEpoch)

      const previous = runForNotificationSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        changeNotificationLists(queryClient, (old) => deleteNotificationFromList(old, notificationId))
        return snapshot
      })

      return { previous, sessionEpoch }
    },

    onError: (_err, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        restoreNotificationLists(queryClient, context.previous)
      })
    },

    onSettled: (data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        if (isQueuedResult(data)) return
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: (notificationId: string) => mutation.mutate({
      notificationId,
      sessionEpoch: getSessionEpoch(),
    }),
    mutateAsync: (notificationId: string) => mutation.mutateAsync({
      notificationId,
      sessionEpoch: getSessionEpoch(),
    }),
  }
}

export function useDeleteAllNotifications() {
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const { showError } = useAppToast()

  const mutation = useMutation({
    mutationFn: async ({ sessionEpoch }: { sessionEpoch: number }) => {
      return runForNotificationSession(sessionEpoch, () => {
        const isCurrent = () => sessionEpoch === getSessionEpoch()
        const queuedMutation = buildQueuedMutation({
          type: 'deleteAllNotifications',
          scope: 'notifications',
          endpoint: API.notifications.deleteAll,
          method: 'DELETE',
          payload: null,
          dedupeKey: 'notifications:delete-all',
        })

        return queueOrExecute({
          mutation: queuedMutation,
          execute: async () => apiClient<void>(API.notifications.deleteAll, { method: 'DELETE', isCurrent }),
          queuedResult: createQueuedAck(queuedMutation.id),
          isCurrent,
        })
      })
    },

    onMutate: async ({ sessionEpoch }) => {
      await cancelNotificationListForSession(queryClient, sessionEpoch)

      const previous = runForNotificationSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        queryClient.setQueryData<NotificationsResponse>(
          notificationKeys.lists(),
          () => createEmptyNotificationsResponse(),
        )
        queryClient.removeQueries({ queryKey: notificationKeys.older() })
        return snapshot
      })

      return { previous, sessionEpoch }
    },

    onError: (_err, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        restoreNotificationLists(queryClient, context.previous)
        showError(t('notifications.deleteAllError'))
      })
    },

    onSettled: (data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        if (isQueuedResult(data)) return
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: () => mutation.mutate({ sessionEpoch: getSessionEpoch() }),
    mutateAsync: () => mutation.mutateAsync({ sessionEpoch: getSessionEpoch() }),
  }
}
