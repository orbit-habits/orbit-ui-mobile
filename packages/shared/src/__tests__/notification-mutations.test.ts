import { QueryClient } from '@tanstack/query-core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { notificationKeys } from '../query/keys'
import { createNotificationMutationHandlers } from '../query/notification-mutations'
import type { NotificationItem, NotificationsResponse } from '../types/notification'
import { changeNotificationLists, markAllNotificationsReadInList } from '../utils/notification-cache'
import { createSessionScopedRunner } from '../utils/session-scope'

const notice = (id: string, isRead = false): NotificationItem => ({ id, title: id, body: '', url: null, habitId: null, isRead, createdAtUtc: '2026-01-01T00:00:00Z' })
const saved: NotificationsResponse = { items: [notice('new')], unreadCount: 2 }
const shown: NotificationsResponse = { items: [notice('new', true)], unreadCount: 0 }
const older = (isRead = false) => ({ pages: [{ items: [notice('old', isRead)], unreadCount: isRead ? 0 : 2 }], pageParams: [50] })
let epoch = 1

function mountHandlers({ isQueued, empty = false }: { isQueued?: (data: unknown) => boolean; empty?: boolean } = {}) {
  const queryClient = new QueryClient()
  if (!empty) queryClient.setQueryData(notificationKeys.lists(), saved)
  if (!empty) queryClient.setQueryData(notificationKeys.older(), older())
  const onFailure = vi.fn()
  const handlers = createNotificationMutationHandlers<{ sessionEpoch: number }>({ queryClient, runForSession: createSessionScopedRunner(() => epoch), change: () => changeNotificationLists(queryClient, markAllNotificationsReadInList), onFailure, isQueued })
  return { handlers, onFailure, list: () => queryClient.getQueryData(notificationKeys.lists()), olderPages: () => queryClient.getQueryData(notificationKeys.older()), readsAgain: () => queryClient.getQueryState(notificationKeys.lists())?.isInvalidated }
}

describe('createNotificationMutationHandlers', () => {
  beforeEach(() => { epoch = 1 })

  it('shows the change at once on each page, and gives the pages back before it reports a failure', async () => {
    const { handlers, onFailure, list, olderPages } = mountHandlers()
    const context = await handlers.onMutate({ sessionEpoch: 1 })
    expect(list()).toEqual(shown)
    expect(olderPages()).toEqual(older(true))
    onFailure.mockImplementation(() => { expect(list()).toEqual(saved); expect(olderPages()).toEqual(older()) })
    handlers.onError(new Error('offline'), { sessionEpoch: 1 }, context)
    expect(onFailure).toHaveBeenCalledTimes(1)
  })

  it('leaves a cache with no list empty after a failure', async () => {
    const { handlers, list } = mountHandlers({ empty: true })
    const context = await handlers.onMutate({ sessionEpoch: 1 })
    handlers.onError(new Error('offline'), { sessionEpoch: 1 }, context)
    expect(list()).toBeUndefined()
  })

  it('leaves the list of the next session alone', async () => {
    const { handlers, onFailure, list, readsAgain } = mountHandlers()
    epoch = 2
    const context = await handlers.onMutate({ sessionEpoch: 1 })
    handlers.onError(new Error('offline'), { sessionEpoch: 1 }, context)
    handlers.onSettled(undefined, null, { sessionEpoch: 1 }, context)
    expect(list()).toEqual(saved)
    expect(onFailure).not.toHaveBeenCalled()
    expect(readsAgain()).toBe(false)
  })

  it('reads the list again at the end, but not while the write waits offline', async () => {
    const { handlers, readsAgain } = mountHandlers({ isQueued: (data) => data === 'queued' })
    const context = await handlers.onMutate({ sessionEpoch: 1 })
    handlers.onSettled('queued', null, { sessionEpoch: 1 }, context)
    expect(readsAgain()).toBe(false)
    handlers.onSettled(undefined, null, { sessionEpoch: 1 }, context)
    expect(readsAgain()).toBe(true)
  })
})
