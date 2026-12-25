import { QueryClient } from '@tanstack/query-core'
import { describe, expect, it } from 'vitest'
import { notificationKeys } from '../query/keys'
import type { NotificationsResponse } from '../types/notification'
import { changeNotificationLists, deleteNotificationFromList, markNotificationReadInList, mergeNotificationPages, nextNotificationsOffset, restoreNotificationLists, snapshotNotificationLists, type OlderNotifications } from '../utils/notification-cache'

const item = (id: string, isRead = false) => ({ id, title: id, body: '', url: null, habitId: null, isRead, createdAtUtc: '2026-12-24T10:00:00Z' })
const page = (...ids: string[]): NotificationsResponse => ({ items: ids.map((id) => item(id)), unreadCount: 4, totalCount: 120 })

function seeded() {
  const client = new QueryClient()
  client.setQueryData(notificationKeys.lists(), page('a', 'b'))
  client.setQueryData(notificationKeys.older(), { pages: [page('c', 'd')], pageParams: [50] })
  return client
}
const list = (client: QueryClient) => client.getQueryData<NotificationsResponse>(notificationKeys.lists())!
const older = (client: QueryClient) => client.getQueryData<OlderNotifications>(notificationKeys.older())!

describe('the pages of the notices', () => {
  it('reads on until the total of the account', () => {
    expect(nextNotificationsOffset(page(), 0)).toBe(50)
    expect(nextNotificationsOffset(page(), 50)).toBe(100)
    expect(nextNotificationsOffset(page(), 100)).toBeUndefined()
    expect(nextNotificationsOffset({ items: [], unreadCount: 0 }, 0)).toBeUndefined()
  })

  it('shows a notice that two pages hold one time', () => {
    expect(mergeNotificationPages(page('a', 'b'), { pages: [page('b', 'c')], pageParams: [50] }).map(({ id }) => id)).toEqual(['a', 'b', 'c'])
  })

  it('moves the counts of the account when an older notice is read or deleted, and rolls back', () => {
    const client = seeded()
    const before = snapshotNotificationLists(client)
    changeNotificationLists(client, (old) => markNotificationReadInList(old, 'c'))
    expect(older(client).pages[0]!.items[0]!.isRead).toBe(true)
    expect(list(client).unreadCount).toBe(3)
    changeNotificationLists(client, (old) => deleteNotificationFromList(old, 'd'))
    expect(older(client).pages[0]!.items.map(({ id }) => id)).toEqual(['c'])
    expect(list(client)).toMatchObject({ unreadCount: 2, totalCount: 119 })
    expect(list(client).items).toHaveLength(2)
    restoreNotificationLists(client, before)
    expect(list(client).unreadCount).toBe(4)
    expect(older(client).pages[0]!.items).toHaveLength(2)
  })
})
