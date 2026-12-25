import type { QueryClient } from '@tanstack/query-core'
import { invalidateNotificationList, restoreNotificationLists, snapshotNotificationLists, type NotificationListsSnapshot } from '../utils/notification-cache'
import { notificationKeys } from './keys'

export interface NotificationMutationContext {
  previous: NotificationListsSnapshot | undefined
  sessionEpoch: number
}

interface NotificationMutationOptions<Operation> {
  queryClient: QueryClient
  runForSession: <Result>(sessionEpoch: number, operation: () => Result) => Result | undefined
  change: (operation: Operation) => void
  onFailure?: () => void
  isQueued?: (data: unknown) => boolean
}

export interface NotificationMutationHandlers<Operation> {
  onMutate: (operation: Operation) => Promise<NotificationMutationContext>
  onError: (error: unknown, operation: Operation, context: NotificationMutationContext | undefined) => void
  onSettled: (data: unknown, error: unknown, operation: Operation, context: NotificationMutationContext | undefined) => void
}

/**
 * The cache steps of each notification write: show the change at once on each page, give the pages back after a failure, and read them again at the end,
 * all only for the session that started the write. A write that waits offline keeps the shown pages, so nothing reads them again.
 */
export function createNotificationMutationHandlers<Operation extends { sessionEpoch: number }>({ queryClient, runForSession, change, onFailure, isQueued }: NotificationMutationOptions<Operation>): NotificationMutationHandlers<Operation> {
  return {
    onMutate: async (operation) => {
      const { sessionEpoch } = operation
      await runForSession(sessionEpoch, () => queryClient.cancelQueries({ queryKey: notificationKeys.lists() }))
      const previous = runForSession(sessionEpoch, () => {
        const snapshot = snapshotNotificationLists(queryClient)
        change(operation)
        return snapshot
      })
      return { previous, sessionEpoch }
    },
    onError: (_error, _operation, context) => {
      if (!context) return
      runForSession(context.sessionEpoch, () => {
        restoreNotificationLists(queryClient, context.previous)
        onFailure?.()
      })
    },
    onSettled: (data, _error, _operation, context) => {
      if (!context) return
      runForSession(context.sessionEpoch, () => {
        if (isQueued?.(data)) return
        void invalidateNotificationList(queryClient)
      })
    },
  }
}
