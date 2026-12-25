'use client'

import { useCallback, useContext, useEffect, useMemo } from 'react'
import { useTranslations } from 'next-intl'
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
} from '@orbit/shared/utils'
import {
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification as deleteNotificationAction,
  deleteAllNotifications as deleteAllNotificationsAction,
} from '@/lib/actions/notifications'
import { createSessionScopedRunner } from '@orbit/shared/utils/session-scope'
import { fetchJson } from '@/lib/api-fetch'
import { getQueryGcTime } from '@/lib/query-gc-time'
import { useAppToast } from '@/hooks/use-app-toast'
import { getSessionEpoch } from '@/lib/session-epoch'
import { getHeldAccountId } from '@/stores/auth-store'
import { PreloadedNotificationsContext } from '@/lib/notifications-preload'

const runForNotificationSession = createSessionScopedRunner(getSessionEpoch)

interface NotificationWriteIntent {
  sessionEpoch: number
  intendedAccountId: string | null
}

function captureNotificationWriteIntent(): NotificationWriteIntent {
  return { sessionEpoch: getSessionEpoch(), intendedAccountId: getHeldAccountId() }
}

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
  const initialNotifications = useContext(PreloadedNotificationsContext)
  useEffect(() => attachNotificationPolling(queryClient), [queryClient])

  const query = useQuery({
    queryKey: notificationKeys.lists(),
    queryFn: () => fetchJson<NotificationsResponse>(API.notifications.list, notificationsResponseSchema),
    initialData: initialNotifications?.notifications,
    initialDataUpdatedAt: initialNotifications?.updatedAt,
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
    queryFn: ({ pageParam }) => fetchJson<NotificationsResponse>(
      `${API.notifications.list}?offset=${pageParam}&limit=${NOTIFICATIONS_PAGE_SIZE}`, notificationsResponseSchema, { handlesError: true },
    ),
    initialPageParam: NOTIFICATIONS_PAGE_SIZE,
    getNextPageParam: (page: NotificationsResponse, _pages: NotificationsResponse[], offset: number) => nextNotificationsOffset(page, offset),
    enabled: ({ state }) => state.data !== undefined,
    staleTime: QUERY_STALE_TIMES.notifications,
    gcTime: getQueryGcTime(5 * 60 * 1000),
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
  const t = useTranslations()
  const { showError } = useAppToast()

  const mutation = useMutation({
    mutationFn: ({ notificationId, sessionEpoch, intendedAccountId }: NotificationWriteIntent & {
      notificationId: string
    }) => {
      return runForNotificationSession(
        sessionEpoch,
        () => markNotificationRead(notificationId, intendedAccountId),
      ) ?? Promise.resolve(undefined)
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

    onSettled: (_data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: (notificationId: string) => mutation.mutate({
      notificationId,
      ...captureNotificationWriteIntent(),
    }),
    mutateAsync: (notificationId: string) => mutation.mutateAsync({
      notificationId,
      ...captureNotificationWriteIntent(),
    }),
  }
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showError } = useAppToast()

  const mutation = useMutation({
    mutationFn: ({ sessionEpoch, intendedAccountId }: NotificationWriteIntent) => {
      return runForNotificationSession(
        sessionEpoch,
        () => markAllNotificationsRead(intendedAccountId),
      ) ?? Promise.resolve(undefined)
    },

    onMutate: async ({ sessionEpoch }) => {
      await cancelNotificationListForSession(queryClient, sessionEpoch)

      const previous = runForNotificationSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        changeNotificationLists(queryClient, markAllNotificationsReadInList)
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

    onSettled: (_data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: () => mutation.mutate(captureNotificationWriteIntent()),
    mutateAsync: () => mutation.mutateAsync(captureNotificationWriteIntent()),
  }
}

export function useDeleteNotification() {
  const queryClient = useQueryClient()

  const mutation = useMutation({
    mutationFn: ({ notificationId, sessionEpoch, intendedAccountId }: NotificationWriteIntent & {
      notificationId: string
    }) => {
      return runForNotificationSession(
        sessionEpoch,
        () => deleteNotificationAction(notificationId, intendedAccountId),
      ) ?? Promise.resolve(undefined)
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

    onSettled: (_data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: (notificationId: string) => mutation.mutate({
      notificationId,
      ...captureNotificationWriteIntent(),
    }),
    mutateAsync: (notificationId: string) => mutation.mutateAsync({
      notificationId,
      ...captureNotificationWriteIntent(),
    }),
  }
}

export function useDeleteAllNotifications() {
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showError } = useAppToast()

  const mutation = useMutation({
    mutationFn: ({ sessionEpoch, intendedAccountId }: NotificationWriteIntent) => {
      return runForNotificationSession(
        sessionEpoch,
        () => deleteAllNotificationsAction(intendedAccountId),
      ) ?? Promise.resolve(undefined)
    },

    onMutate: async ({ sessionEpoch }) => {
      await cancelNotificationListForSession(queryClient, sessionEpoch)

      const previous = runForNotificationSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        changeNotificationLists(queryClient, createEmptyNotificationsResponse)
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

    onSettled: (_data, _error, _operation, context) => {
      if (!context) return
      runForNotificationSession(context.sessionEpoch, () => {
        void invalidateNotificationList(queryClient)
      })
    },
  })

  return {
    ...mutation,
    mutate: () => mutation.mutate(captureNotificationWriteIntent()),
    mutateAsync: () => mutation.mutateAsync(captureNotificationWriteIntent()),
  }
}
