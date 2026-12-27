'use client'

import { useSyncExternalStore } from 'react'
import { pickQueryFields } from '@orbit/shared/query'
import { getNotificationInboxState } from '@orbit/shared/utils'
import { useNotifications, useOlderNotifications } from './use-notifications'
import {
  getPendingNotificationDeleteIdsSnapshot,
  subscribePendingNotificationDeleteIds,
} from '@orbit/shared/utils/pending-notification-deletes'

function usePendingDeleteIds() {
  return useSyncExternalStore(
    subscribePendingNotificationDeleteIds,
    getPendingNotificationDeleteIdsSnapshot,
    getPendingNotificationDeleteIdsSnapshot,
  )
}

/** The unread count of the bell. The bell is on each screen, so it never watches the older pages: a refresh then reads one page and not each page that the inbox loaded. */
export function useVisibleUnreadCount(): number {
  const { notifications, unreadCount } = useNotifications()
  return getNotificationInboxState(notifications, unreadCount, usePendingDeleteIds()).visibleUnreadCount
}

export function useNotificationInbox() {
  const query = useNotifications()
  const older = useOlderNotifications(query.data)
  const pendingDeleteIds = usePendingDeleteIds()
  return pickQueryFields(query, ['data', 'error', 'errorUpdateCount', 'isError', 'isFetching', 'isLoading', 'isPending', 'isSuccess', 'refetch', 'unreadCount'], {
    notifications: older.items,
    ...getNotificationInboxState(older.items, query.unreadCount, pendingDeleteIds),
    hasMore: older.hasMore,
    loadMore: older.loadMore,
    isLoadingMore: older.isLoadingMore,
    loadMoreFailed: older.loadMoreFailed,
    pendingDeleteIds,
  })
}
