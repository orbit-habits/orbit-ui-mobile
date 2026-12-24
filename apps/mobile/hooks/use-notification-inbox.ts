
import { useSyncExternalStore } from 'react'
import { pickQueryFields } from '@orbit/shared/query'
import { getNotificationInboxState } from '@orbit/shared/utils'
import { useNotifications } from './use-notifications'
import {
  getPendingNotificationDeleteIdsSnapshot,
  subscribePendingNotificationDeleteIds,
} from '@/lib/pending-notification-deletes'

export function useNotificationInbox() {
  const query = useNotifications()
  const pendingDeleteIds = useSyncExternalStore(
    subscribePendingNotificationDeleteIds,
    getPendingNotificationDeleteIdsSnapshot,
    getPendingNotificationDeleteIdsSnapshot,
  )
  return pickQueryFields(query, ['data', 'error', 'errorUpdateCount', 'isError', 'isFetching', 'isLoading', 'isPending', 'isSuccess', 'refetch', 'notifications', 'unreadCount'], {
    ...getNotificationInboxState(query.notifications, query.unreadCount, pendingDeleteIds),
    pendingDeleteIds,
  })
}
