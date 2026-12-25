import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationKeys } from '@orbit/shared/query'
import { useNotificationInbox, useVisibleUnreadCount } from '@/hooks/use-notification-inbox'
import { useMarkNotificationRead } from '@/hooks/use-notifications'
import { apiClient } from '@/lib/api-client'

vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('@/lib/offline-mutations', () => ({
  buildQueuedMutation: (options: object) => ({ id: 'mutation-1', ...options }), createQueuedAck: (id: string) => ({ queued: true, queuedMutationId: id }),
  isQueuedResult: () => false, queueOrExecute: ({ execute }: { execute: () => Promise<unknown> }) => execute(),
}))

const notices = Array.from({ length: 120 }, (_, index) => createMockNotification({ id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, isRead: index !== 60 }))
const request = vi.mocked(apiClient)
let client: QueryClient
let trees: ReactTestRenderer[] = []

function page(url: string) {
  const offset = Number(new URL(url, 'http://orbit.test').searchParams.get('offset') ?? 0)
  return { items: notices.slice(offset, offset + 50), unreadCount: 1, totalCount: notices.length }
}
async function settle(run: () => unknown = () => {}) {
  await act(async () => { run(); await new Promise(resolve => setTimeout(resolve, 20)) })
}
async function read<Value>(useValue: () => Value, ready: (value: Value) => boolean = () => true) {
  const held: { current: Value; tree: ReactTestRenderer } = {} as never
  function Reader() { held.current = useValue(); return null }
  await settle(() => { held.tree = create(<QueryClientProvider client={client}><Reader /></QueryClientProvider>); trees.push(held.tree) })
  for (let turn = 0; turn < 50 && !ready(held.current); turn++) await settle()
  return held
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  request.mockReset().mockImplementation((url) => Promise.resolve(page(url)))
})
afterEach(async () => { await settle(() => trees.forEach(tree => tree.unmount())); trees = []; client.clear() })

it('reads each older notice of the account, one page at a time, until the last one', async () => {
  const inbox = await read(useNotificationInbox, inbox => inbox.notifications.length > 0)
  expect(inbox.current.notifications).toHaveLength(50)
  expect(inbox.current.hasMore).toBe(true)
  await settle(() => inbox.current.loadMore())
  expect(inbox.current.notifications).toHaveLength(100)
  await settle(() => inbox.current.loadMore())
  expect(inbox.current.notifications).toHaveLength(120)
  expect(inbox.current.hasMore).toBe(false)
  expect(request.mock.calls.map(([url]) => url)).toEqual([API.notifications.list, `${API.notifications.list}?offset=50&limit=50`, `${API.notifications.list}?offset=100&limit=50`])
})

it('keeps the notices when an older page fails, and reads that page on a retry', async () => {
  const inbox = await read(useNotificationInbox, inbox => inbox.notifications.length > 0)
  request.mockRejectedValueOnce(new Error('Down'))
  await settle(() => inbox.current.loadMore())
  expect(inbox.current).toMatchObject({ loadMoreFailed: true, isError: false })
  expect(inbox.current.notifications).toHaveLength(50)
  await settle(() => inbox.current.loadMore())
  expect(inbox.current.notifications).toHaveLength(100)
})

it('marks an older notice as read in the list and in the count of the bell', async () => {
  const inbox = await read(useNotificationInbox, inbox => inbox.notifications.length > 0)
  const mark = await read(useMarkNotificationRead)
  await settle(() => inbox.current.loadMore())
  request.mockImplementation(() => new Promise(() => {}))
  await settle(() => mark.current.mutate(notices[60]!.id))
  expect(inbox.current.notifications[60]!.isRead).toBe(true)
  expect(inbox.current.visibleUnreadCount).toBe(0)
})

it('refreshes only the first page while the bell alone is on the screen', async () => {
  const bell = await read(useVisibleUnreadCount)
  const inbox = await read(useNotificationInbox, inbox => inbox.notifications.length > 0)
  await settle(() => inbox.current.loadMore())
  await settle(() => { inbox.tree.unmount(); trees = trees.filter(tree => tree !== inbox.tree) })
  request.mockClear()
  await settle(() => void client.invalidateQueries({ queryKey: notificationKeys.lists() }))
  expect(request.mock.calls.map(([url]) => url)).toEqual([API.notifications.list])
  expect(bell.current).toBe(1)
})
