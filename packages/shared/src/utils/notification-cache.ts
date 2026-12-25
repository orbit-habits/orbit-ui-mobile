import { notificationKeys } from '../query/keys'
import type { NotificationItem, NotificationsResponse } from '../types/notification'

type QueryKey = readonly unknown[]

type NotificationCacheReader = {
  getQueryData(queryKey: QueryKey): unknown
}

type NotificationCacheWriter = {
  setQueryData(queryKey: QueryKey, value: unknown): unknown
}

type NotificationCacheInvalidator = {
  invalidateQueries(filters: { queryKey: QueryKey }): Promise<void>
}

/** The API gives at most this number of notices for one read. */
export const NOTIFICATIONS_PAGE_SIZE = 50

/** The pages after the first one. Their key starts with the key of the list, so one invalidation reads each page again and no notice falls between two of them. */
export interface OlderNotifications {
  pages: NotificationsResponse[]
  pageParams: unknown[]
}

export interface NotificationListsSnapshot {
  list: NotificationsResponse | undefined
  older: OlderNotifications | undefined
}

/** The place of the page after this one, or nothing at the end. */
export function nextNotificationsOffset(page: NotificationsResponse, offset: number): number | undefined {
  const next = offset + NOTIFICATIONS_PAGE_SIZE
  return next < (page.totalCount ?? 0) ? next : undefined
}

/** The first page and the older ones as one list. A notice that moved to a later page between two reads stays there one time. */
export function mergeNotificationPages(list: NotificationsResponse | undefined, older: OlderNotifications | undefined): NotificationItem[] {
  const items = [list, ...older?.pages ?? []].flatMap((page) => page?.items ?? [])
  return [...new Map(items.map((item) => [item.id, item])).values()]
}

export function snapshotNotificationLists(queryClient: NotificationCacheReader): NotificationListsSnapshot {
  return {
    list: snapshotNotificationList(queryClient),
    older: queryClient.getQueryData(notificationKeys.older()) as OlderNotifications | undefined,
  }
}

export function restoreNotificationLists(queryClient: NotificationCacheWriter, previous: NotificationListsSnapshot | undefined): void {
  restoreNotificationList(queryClient, previous?.list)
  if (previous?.older) queryClient.setQueryData(notificationKeys.older(), previous.older)
}

/** Writes one change into each saved page. The change gets a page that holds each count of the account, so an older notice moves the count of the first page too. */
export function changeNotificationLists(
  queryClient: NotificationCacheReader & NotificationCacheWriter,
  change: (notifications: NotificationsResponse) => NotificationsResponse,
): void {
  const { list, older } = snapshotNotificationLists(queryClient)
  if (!list) return
  const counts = change({ ...list, items: mergeNotificationPages(list, older) })
  queryClient.setQueryData(notificationKeys.lists(), { ...counts, items: change(list).items })
  if (older) queryClient.setQueryData(notificationKeys.older(), { ...older, pages: older.pages.map(change) })
}

export function createEmptyNotificationsResponse(): NotificationsResponse {
  return {
    items: [],
    unreadCount: 0,
    totalCount: 0,
  }
}

export function snapshotNotificationList(
  queryClient: NotificationCacheReader,
): NotificationsResponse | undefined {
  return queryClient.getQueryData(notificationKeys.lists()) as NotificationsResponse | undefined
}

export function restoreNotificationList(
  queryClient: NotificationCacheWriter,
  previous: NotificationsResponse | undefined,
): void {
  if (!previous) return
  queryClient.setQueryData(notificationKeys.lists(), previous)
}

export async function invalidateNotificationList(
  queryClient: NotificationCacheInvalidator,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: notificationKeys.lists() })
}

export function markNotificationReadInList(
  notifications: NotificationsResponse,
  notificationId: string,
): NotificationsResponse {
  const item = notifications.items.find((entry) => entry.id === notificationId)
  if (!item || item.isRead) return notifications

  return {
    ...notifications,
    items: notifications.items.map((entry) =>
      entry.id === notificationId ? { ...entry, isRead: true } : entry,
    ),
    unreadCount: Math.max(0, notifications.unreadCount - 1),
  }
}

export function markAllNotificationsReadInList(
  notifications: NotificationsResponse,
): NotificationsResponse {
  if (notifications.unreadCount === 0) return notifications

  return {
    ...notifications,
    items: notifications.items.map((entry) => ({ ...entry, isRead: true })),
    unreadCount: 0,
  }
}

export function deleteNotificationFromList(
  notifications: NotificationsResponse,
  notificationId: string,
): NotificationsResponse {
  const item = notifications.items.find((entry) => entry.id === notificationId)
  if (!item) return notifications

  return {
    ...notifications,
    items: notifications.items.filter((entry) => entry.id !== notificationId),
    unreadCount: item.isRead
      ? notifications.unreadCount
      : Math.max(0, notifications.unreadCount - 1),
    ...(notifications.totalCount == null ? {} : { totalCount: Math.max(0, notifications.totalCount - 1) }),
  }
}
