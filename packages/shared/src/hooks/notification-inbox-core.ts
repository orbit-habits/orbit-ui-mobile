import { pickQueryFields } from '../query/pick-query-fields'
import type { NotificationItem, NotificationsResponse } from '../types/notification'
import { getNotificationInboxState } from '../utils/notification-actions'
import {
  getPendingNotificationDeleteIdsSnapshot,
  subscribePendingNotificationDeleteIds,
} from '../utils/pending-notification-deletes'

interface OlderNotificationsView {
  items: NotificationItem[]
  hasMore: boolean
  loadMore: () => void
  isLoadingMore: boolean
  loadMoreFailed: boolean
}

interface NotificationQueryResult {
  data: NotificationsResponse | undefined
  notifications: NotificationItem[]
  unreadCount: number
  error: Error | null
  errorUpdateCount: number
  isError: boolean
  isFetching: boolean
  isLoading: boolean
  isPending: boolean
  isSuccess: boolean
  refetch: () => Promise<unknown>
}

interface NotificationInboxAdapters<TQuery extends NotificationQueryResult> {
  useSyncExternalStore: <Snapshot>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => Snapshot,
    getServerSnapshot?: () => Snapshot,
  ) => Snapshot
  useReadNotifications: () => TQuery
  useReadOlderNotifications: (data: NotificationsResponse | undefined) => OlderNotificationsView
}

export function createNotificationInboxHooks<TQuery extends NotificationQueryResult>({
  useSyncExternalStore,
  useReadNotifications,
  useReadOlderNotifications,
}: NotificationInboxAdapters<TQuery>) {
  function usePendingDeleteIds() {
    return useSyncExternalStore(
      subscribePendingNotificationDeleteIds,
      getPendingNotificationDeleteIdsSnapshot,
      getPendingNotificationDeleteIdsSnapshot,
    )
  }

  function useVisibleUnreadCount(): number {
    const { notifications, unreadCount } = useReadNotifications()
    return getNotificationInboxState(notifications, unreadCount, usePendingDeleteIds()).visibleUnreadCount
  }

  function useNotificationInbox() {
    const query = useReadNotifications()
    const older = useReadOlderNotifications(query.data)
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

  return { useVisibleUnreadCount, useNotificationInbox }
}
