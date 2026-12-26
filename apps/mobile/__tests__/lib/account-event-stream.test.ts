import { API_BASE } from '@/lib/api-base'
import { beforeEach, expect, it, vi } from 'vitest'
import { openAccountEventStream } from '@/lib/account-event-stream'

const mocks = vi.hoisted(() => ({
  expoFetch: vi.fn(),
  getToken: vi.fn(),
  refreshSession: vi.fn(),
}))
vi.mock('expo/fetch', () => ({ fetch: mocks.expoFetch }))
vi.mock('@/lib/secure-store', () => ({ getToken: mocks.getToken }))
vi.mock('@/stores/auth-store', () => ({ refreshSession: mocks.refreshSession }))

beforeEach(() => {
  mocks.expoFetch.mockReset()
  mocks.getToken.mockReset()
  mocks.refreshSession.mockReset()
})

it('replays with Last-Event-ID after refreshing an expired bearer token', async () => {
  mocks.getToken.mockResolvedValue('stale-token')
  mocks.refreshSession.mockResolvedValue({ status: 'refreshed', token: 'fresh-token' })
  mocks.expoFetch.mockResolvedValueOnce({ status: 401 }).mockResolvedValueOnce({ status: 200 })
  await openAccountEventStream(new AbortController().signal, 'epoch.3')
  expect(mocks.refreshSession).toHaveBeenCalledWith()
  expect(mocks.expoFetch).toHaveBeenNthCalledWith(2,
    `${API_BASE}/api/events`,
    expect.objectContaining({ headers: {
      Authorization: 'Bearer fresh-token', 'Last-Event-ID': 'epoch.3',
    } }),
  )
})

it('sends the age that is true when each request leaves', async () => {
  mocks.getToken.mockResolvedValue('stale-token')
  mocks.refreshSession.mockResolvedValue({ status: 'refreshed', token: 'fresh-token' })
  mocks.expoFetch.mockResolvedValueOnce({ status: 401 }).mockResolvedValueOnce({ status: 200 })
  const readAge = vi.fn().mockReturnValueOnce(700).mockReturnValueOnce(950)
  await openAccountEventStream(new AbortController().signal, null, readAge)
  expect(mocks.expoFetch.mock.calls.map(([url]) => url as string))
    .toEqual([`${API_BASE}/api/events?since=700`, `${API_BASE}/api/events?since=950`])
})
