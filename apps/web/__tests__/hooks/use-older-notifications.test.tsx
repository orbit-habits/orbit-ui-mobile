import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { notificationKeys } from '@orbit/shared/query'
import { useNotificationInbox, useVisibleUnreadCount } from '@/hooks/use-notification-inbox'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const notices = Array.from({ length: 120 }, (_, index) => createMockNotification({ id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, isRead: true }))
const fetchMock = vi.fn<(url: string) => Promise<Response>>()
let client: QueryClient

function page(url: string) {
  const offset = Number(new URL(url, 'http://orbit.test').searchParams.get('offset') ?? 0)
  return Response.json({ items: notices.slice(offset, offset + 50), unreadCount: 0, totalCount: notices.length })
}

async function openInbox() {
  const view = renderHook(() => useNotificationInbox(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  })
  await waitFor(() => expect(view.result.current.notifications).toHaveLength(50))
  return view.result
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  fetchMock.mockReset().mockImplementation(async (url) => page(url))
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => fetchMock(input instanceof Request ? input.url : input.toString()))
})
afterEach(() => { client.clear(); vi.unstubAllGlobals() })

it('reads each older page once, until the last notice', async () => {
  const inbox = await openInbox()
  expect(inbox.current.hasMore).toBe(true)
  act(() => inbox.current.loadMore())
  await waitFor(() => expect(inbox.current.notifications).toHaveLength(100))
  act(() => inbox.current.loadMore())
  await waitFor(() => expect(inbox.current.notifications).toHaveLength(120))
  expect(inbox.current.hasMore).toBe(false)
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([API.notifications.list, `${API.notifications.list}?offset=50&limit=50`, `${API.notifications.list}?offset=100&limit=50`])
})

it('keeps the notices on the screen when an older page fails, and reads that page on a retry', async () => {
  const inbox = await openInbox()
  fetchMock.mockImplementationOnce(async () => Response.json({ error: 'Down' }, { status: 500 }))
  act(() => inbox.current.loadMore())
  await waitFor(() => expect(inbox.current.loadMoreFailed).toBe(true))
  expect(inbox.current.notifications).toHaveLength(50)
  expect(inbox.current.isError).toBe(false)
  act(() => inbox.current.loadMore())
  await waitFor(() => expect(inbox.current.notifications).toHaveLength(100))
  expect(inbox.current.loadMoreFailed).toBe(false)
})

it('stops when the API answers with the first page again', async () => {
  fetchMock.mockImplementation(async () => page(API.notifications.list))
  const inbox = await openInbox()
  act(() => inbox.current.loadMore())
  await waitFor(() => expect(inbox.current.hasMore).toBe(false))
  expect(inbox.current.notifications).toHaveLength(50)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('refreshes only the first page while the bell alone is on the screen', async () => {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const bell = renderHook(() => useVisibleUnreadCount(), { wrapper })
  const inbox = renderHook(() => useNotificationInbox(), { wrapper })
  await waitFor(() => expect(inbox.result.current.notifications).toHaveLength(50))
  act(() => inbox.result.current.loadMore())
  await waitFor(() => expect(inbox.result.current.notifications).toHaveLength(100))
  inbox.unmount()
  fetchMock.mockClear()
  await act(() => client.invalidateQueries({ queryKey: notificationKeys.lists() }))
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([API.notifications.list])
  expect(bell.result.current).toBe(0)
})
