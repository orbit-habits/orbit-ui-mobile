import { beforeEach, describe, expect, it, vi } from 'vitest'
import { configKeys, gamificationKeys, habitKeys, notificationKeys } from '@orbit/shared/query'
import { createMockNotification } from '@orbit/shared/__tests__/factories'
import { createApiClientError } from '@orbit/shared/utils'

import {
  queryClient,
  persistQueryCache,
  restoreQueryCache,
  setQueryCacheScope,
  clearPersistedQueryCache,
  QUERY_CACHE_VERSION,
} from '@/lib/query-client'

const { getItemMock, setItemMock, removeItemMock } = vi.hoisted(() => ({
  getItemMock: vi.fn(),
  setItemMock: vi.fn(),
  removeItemMock: vi.fn(),
}))

const { captureExceptionMock } = vi.hoisted(() => ({ captureExceptionMock: vi.fn() }))

vi.mock('@sentry/react-native', () => ({ captureException: captureExceptionMock }))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: getItemMock,
    setItem: setItemMock,
    removeItem: removeItemMock,
  },
}))

describe('mobile query client', () => {
  beforeEach(async () => {
    getItemMock.mockReset()
    setItemMock.mockReset()
    removeItemMock.mockReset()
    queryClient.clear()
    await setQueryCacheScope(null)
    getItemMock.mockReset()
    setItemMock.mockReset()
    removeItemMock.mockReset()
    captureExceptionMock.mockReset()
  })

  it('uses the expected retry and stale defaults', () => {
    const defaults = queryClient.getDefaultOptions()
    const retry = defaults.queries?.retry as (failureCount: number, error: Error) => boolean

    expect(defaults.queries?.staleTime).toBe(5 * 60 * 1000)
    expect(defaults.queries?.gcTime).toBe(24 * 60 * 60 * 1000)
    expect(defaults.mutations?.retry).toBe(false)
    expect(defaults.queries?.refetchOnWindowFocus).toBe(true)
    expect(defaults.queries?.refetchOnReconnect).toBe(true)
    expect(retry(2, new Error('network'))).toBe(true)
    expect(retry(3, new Error('network'))).toBe(false)
  })

  it('persists and restores the unread count before notification consumers mount', async () => {
    await setQueryCacheScope('user-1')
    const notifications = { items: [createMockNotification({ isRead: false })], unreadCount: 15 }
    queryClient.setQueryData(notificationKeys.lists(), notifications, { updatedAt: 123 })
    await persistQueryCache()
    const persisted = setItemMock.mock.calls[0]![1] as string
    queryClient.clear()
    getItemMock.mockResolvedValue(persisted)
    await restoreQueryCache()
    expect(queryClient.getQueryData(notificationKeys.lists())).toEqual(notifications)
    expect(queryClient.getQueryState(notificationKeys.lists())?.dataUpdatedAt).toBe(123)
  })

  it('keeps data a fetch wrote while a slow cache read was pending', async () => {
    await setQueryCacheScope('user-1')
    const staleKey = notificationKeys.lists()
    const otherKey = gamificationKeys.all
    const persisted = JSON.stringify({
      version: QUERY_CACHE_VERSION,
      entries: [
        { queryKey: staleKey, state: { data: 'stale-from-disk', dataUpdatedAt: 1000 } },
        { queryKey: otherKey, state: { data: 'other-from-disk', dataUpdatedAt: 1000 } },
      ],
    })
    let releaseRead: (value: string) => void = () => {}
    getItemMock.mockReturnValue(new Promise<string>((resolve) => { releaseRead = resolve }))

    const restoring = restoreQueryCache()
    await queryClient.fetchQuery({ queryKey: staleKey, queryFn: () => Promise.resolve('fresh-from-server') })
    releaseRead(persisted)
    await restoring

    expect(queryClient.getQueryData(staleKey)).toBe('fresh-from-server')
    expect(queryClient.getQueryData(otherKey)).toBe('other-from-disk')
  })

  it.each([
    createApiClientError(401, { error: 'Unauthorized' }, 'Unauthorized'),
    createApiClientError(403, { error: 'Pro access required', errorCode: 'PAY_GATE' }, 'Forbidden'),
  ])('does not retry a final response with status $status', (error) => {
    const retry = queryClient.getDefaultOptions().queries?.retry as (
      failureCount: number,
      error: Error
    ) => boolean

    expect(retry(0, error)).toBe(false)
  })

  it.each([
    habitKeys.retrospective('month'),
    gamificationKeys.profile(),
  ])('settles a gated query on the first response: %s', async (...queryKey) => {
    vi.useFakeTimers()
    const client = queryClient
    const error = createApiClientError(403, { error: 'Pro access required', errorCode: 'PAY_GATE' }, 'Forbidden')
    const queryFn = vi.fn().mockRejectedValue(error)
    const result = client.fetchQuery({ queryKey, queryFn }).catch((failure: unknown) => failure)

    try {
      await vi.advanceTimersByTimeAsync(0)
      expect(client.getQueryState(queryKey)?.status).toBe('error')
      expect(client.getQueryState(queryKey)?.error).toBe(error)
      await vi.advanceTimersByTimeAsync(8000)
      expect(queryFn).toHaveBeenCalledTimes(1)
      expect(await result).toBe(error)
    } finally {
      client.clear()
      await vi.advanceTimersByTimeAsync(8000)
      vi.useRealTimers()
    }
  })

  it('persists only successful query results under the active account scope', async () => {
    await setQueryCacheScope('user-1')
    queryClient.setQueryData(['good'], { ok: true }, { updatedAt: 123 })

    await persistQueryCache()

    expect(setItemMock).toHaveBeenCalledWith(
      '@orbit/query-cache:user-1',
      JSON.stringify({
        version: QUERY_CACHE_VERSION,
        entries: [
          {
            queryKey: ['good'],
            state: {
              data: { ok: true },
              dataUpdatedAt: 123,
            },
          },
        ],
      }),
    )
  })

  it('restores cached query results for the active account scope', async () => {
    await setQueryCacheScope('user-1')
    getItemMock.mockResolvedValue(
      JSON.stringify({
        version: QUERY_CACHE_VERSION,
        entries: [
          {
            queryKey: ['restored'],
            state: {
              data: { value: 1 },
              dataUpdatedAt: 456,
            },
          },
        ],
      }),
    )

    await restoreQueryCache()

    expect(getItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
    expect(queryClient.getQueryData(['restored'])).toEqual({ value: 1 })
  })

  it('does not trust a persisted analytics flag before a fresh config response', async () => {
    await setQueryCacheScope('user-1')
    queryClient.setQueryData(configKeys.detail(), { features: { analytics: { enabled: true, planRequirement: null } } })
    await persistQueryCache()
    const written = JSON.parse(setItemMock.mock.calls[0]![1] as string) as { entries: { queryKey: unknown[] }[] }
    expect(written.entries).not.toContainEqual(expect.objectContaining({ queryKey: configKeys.detail() }))

    queryClient.clear()
    getItemMock.mockResolvedValue(JSON.stringify({
      version: QUERY_CACHE_VERSION,
      entries: [{
        queryKey: configKeys.detail(),
        state: { data: { features: { analytics: { enabled: true, planRequirement: null } } }, dataUpdatedAt: 456 },
      }],
    }))
    await restoreQueryCache()
    expect(queryClient.getQueryData(configKeys.detail())).toBeUndefined()
  })

  it('discards a persisted cache written by an older schema version', async () => {
    await setQueryCacheScope('user-1')
    getItemMock.mockResolvedValue(
      JSON.stringify({
        version: QUERY_CACHE_VERSION - 1,
        entries: [
          { queryKey: ['stale'], state: { data: { old: true }, dataUpdatedAt: 1 } },
        ],
      }),
    )

    await restoreQueryCache()

    expect(queryClient.getQueryData(['stale'])).toBeUndefined()
    expect(removeItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
  })

  it.each([3, 4])('discards a version %i snapshot whose habit detail holds a reminder time with seconds', async (version) => {
    await setQueryCacheScope('user-1')
    const detailKey = habitKeys.detail('habit-1')
    getItemMock.mockResolvedValue(
      JSON.stringify({
        version,
        entries: [
          {
            queryKey: detailKey,
            state: {
              data: { id: 'habit-1', scheduledReminders: [{ when: 'day_before', time: '18:00:00' }] },
              dataUpdatedAt: 1,
            },
          },
        ],
      }),
    )

    await restoreQueryCache()

    expect(queryClient.getQueryData(detailKey)).toBeUndefined()
    expect(removeItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
  })

  it('discards the legacy unversioned array cache format', async () => {
    await setQueryCacheScope('user-1')
    getItemMock.mockResolvedValue(
      JSON.stringify([
        { queryKey: ['legacy'], state: { data: { old: true }, dataUpdatedAt: 1 } },
      ]),
    )

    await restoreQueryCache()

    expect(queryClient.getQueryData(['legacy'])).toBeUndefined()
    expect(removeItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
  })

  it('does not persist or restore when no account scope is set', async () => {
    queryClient.setQueryData(['good'], { ok: true }, { updatedAt: 123 })

    await persistQueryCache()
    await restoreQueryCache()

    expect(setItemMock).not.toHaveBeenCalled()
    expect(getItemMock).not.toHaveBeenCalled()
  })

  it('does not restore one account cache under a different account', async () => {
    getItemMock.mockImplementation((key: string) =>
      key === '@orbit/query-cache:user-1'
        ? JSON.stringify([
            { queryKey: ['secret'], state: { data: { a: 1 }, dataUpdatedAt: 1 } },
          ])
        : null,
    )

    await setQueryCacheScope('user-2')
    await restoreQueryCache()

    expect(getItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-2')
    expect(queryClient.getQueryData(['secret'])).toBeUndefined()
  })

  it('clears the previous account cache when switching scope', async () => {
    await setQueryCacheScope('user-1')
    removeItemMock.mockClear()

    await setQueryCacheScope('user-2')

    expect(removeItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
  })

  it('clears the scoped and legacy persisted caches on demand', async () => {
    await setQueryCacheScope('user-1')
    removeItemMock.mockClear()

    await clearPersistedQueryCache()

    expect(removeItemMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
    expect(removeItemMock).toHaveBeenCalledWith('@orbit/query-cache')
  })

  it('reports storage and parse failures across scope switch, persist, clear and restore', async () => {
    await setQueryCacheScope('user-1')
    queryClient.setQueryData(['good'], { ok: true }, { updatedAt: 123 })

    const writeFailure = new Error('disk full')
    setItemMock.mockRejectedValueOnce(writeFailure)
    await expect(persistQueryCache()).resolves.toBeUndefined()

    getItemMock.mockResolvedValueOnce('{corrupt')
    await expect(restoreQueryCache()).resolves.toBeUndefined()

    const clearFailure = new Error('storage unavailable')
    removeItemMock.mockRejectedValueOnce(clearFailure)
    await expect(clearPersistedQueryCache()).resolves.toBeUndefined()

    const scopeFailure = new Error('remove failed on scope switch')
    removeItemMock.mockRejectedValueOnce(scopeFailure)
    await expect(setQueryCacheScope('user-2')).resolves.toBeUndefined()

    expect(captureExceptionMock.mock.calls).toEqual([
      [writeFailure],
      [expect.any(SyntaxError)],
      [clearFailure],
      [scopeFailure],
    ])
  })
})

it('keeps a 429 read pending until the retry returns data', async () => {
  vi.useFakeTimers()
  const client = queryClient
  const queryKey = habitKeys.list({})
  const error = Object.assign(createApiClientError(429, null, 'Unavailable'), { retryAfter: '60' })
  const queryFn = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(['Recovered'])
  const states: string[] = []
  const unsubscribe = client.getQueryCache().subscribe(() => {
    const status = client.getQueryState(queryKey)?.status
    if (status) states.push(status)
  })
  const result = client.fetchQuery({ queryKey, queryFn }).catch((failure: unknown) => failure)
  try {
    await vi.advanceTimersByTimeAsync(59_999)
    expect(client.getQueryState(queryKey)?.status).toBe('pending')
    expect(queryFn).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(await result).toEqual(['Recovered'])
    expect(states).not.toContain('error')
    queryFn.mockRejectedValueOnce(error).mockResolvedValue(['Updated'])
    const refetch = client.fetchQuery({ queryKey, queryFn, staleTime: 0 })
    await vi.advanceTimersByTimeAsync(59_999)
    expect(client.getQueryData(queryKey)).toEqual(['Recovered'])
    expect(client.getQueryState(queryKey)?.status).toBe('success')
    await vi.advanceTimersByTimeAsync(1)
    expect(await refetch).toEqual(['Updated'])
    const exhaustedKey = habitKeys.list({ search: 'exhausted' })
    const exhausted = client.fetchQuery({
      queryKey: exhaustedKey,
      queryFn: () => Promise.reject(createApiClientError(429, null, 'Unavailable')),
    }).catch((failure: unknown) => failure)
    await vi.advanceTimersByTimeAsync(124_999)
    expect(client.getQueryState(exhaustedKey)?.status).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(await exhausted).toMatchObject({ status: 429 })
    expect(client.getQueryState(exhaustedKey)?.status).toBe('error')
  } finally {
    unsubscribe()
    client.clear()
    vi.useRealTimers()
  }
})
