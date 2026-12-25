import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adjacentHabitDayFilters, configKeys, gamificationKeys, habitKeys, notificationKeys, profileKeys } from '@orbit/shared/query'
import { createMockNotification, createMockProfile } from '@orbit/shared/__tests__/factories'
import type { HabitsFilter } from '@orbit/shared/types/habit'
import { buildHabitViewFilters, createApiClientError, habitListQueryFilters, shiftCalendarDate } from '@orbit/shared/utils'

import {
  queryClient,
  persistQueryCache,
  restoreQueryCache,
  setQueryCacheScope,
  clearPersistedQueryCache,
  QUERY_CACHE_VERSION,
} from '@/lib/query-client'

const { store, previousStore, getItemMock, setItemMock, removeItemMock, previousGetMock, previousSetMock, previousRemoveMock } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  previousStore: new Map<string, string>(),
  getItemMock: vi.fn(),
  setItemMock: vi.fn(),
  removeItemMock: vi.fn(),
  previousGetMock: vi.fn(),
  previousSetMock: vi.fn(),
  previousRemoveMock: vi.fn(),
}))

const { captureExceptionMock } = vi.hoisted(() => ({ captureExceptionMock: vi.fn() }))

vi.mock('@sentry/react-native', () => ({ captureException: captureExceptionMock }))

vi.mock('expo-sqlite/kv-store', () => ({
  default: { getItem: getItemMock, setItem: setItemMock, removeItem: removeItemMock },
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: previousGetMock, setItem: previousSetMock, removeItem: previousRemoveMock },
}))

const CURSOR_WINDOW_BYTES = 2_097_152

function installStores(): void {
  store.clear()
  previousStore.clear()
  getItemMock.mockReset().mockImplementation((key: string) => Promise.resolve(store.get(key) ?? null))
  setItemMock.mockReset().mockImplementation((key: string, value: string) => { store.set(key, value); return Promise.resolve() })
  removeItemMock.mockReset().mockImplementation((key: string) => { store.delete(key); return Promise.resolve() })
  previousGetMock.mockReset().mockImplementation((key: string) => {
    const value = previousStore.get(key) ?? null
    if (value !== null && Buffer.byteLength(value) > CURSOR_WINDOW_BYTES) return Promise.reject(new Error('Row too big to fit into CursorWindow'))
    return Promise.resolve(value)
  })
  previousSetMock.mockReset().mockImplementation((key: string, value: string) => { previousStore.set(key, value); return Promise.resolve() })
  previousRemoveMock.mockReset().mockImplementation((key: string) => { previousStore.delete(key); return Promise.resolve() })
}

function savedCache(...entries: [name: string, data: string, dataUpdatedAt?: number][]): string {
  return JSON.stringify({
    version: QUERY_CACHE_VERSION,
    entries: entries.map(([name, data, dataUpdatedAt = 1]) => ({ queryKey: [name], state: { data, dataUpdatedAt } })),
  })
}

describe('mobile query client', () => {
  beforeEach(async () => {
    installStores()
    queryClient.clear()
    await setQueryCacheScope(null)
    installStores()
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
    expect(defaults.queries?.networkMode).toBe('always')
    expect(retry(1, new Error('network'))).toBe(true)
    expect(retry(2, new Error('network'))).toBe(false)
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

  it('keeps the saved data of a query whose later read failed, and drops a query that never had data', async () => {
    await setQueryCacheScope('user-1')
    queryClient.setQueryData(['kept'], { ok: true }, { updatedAt: 123 })
    await expect(queryClient.fetchQuery({ queryKey: ['kept'], queryFn: () => Promise.reject(new Error('offline')), staleTime: 0, retry: false })).rejects.toThrow('offline')
    await expect(queryClient.fetchQuery({ queryKey: ['never'], queryFn: () => Promise.reject(new Error('offline')), retry: false })).rejects.toThrow('offline')
    expect(queryClient.getQueryState(['kept'])?.status).toBe('error')

    await persistQueryCache()

    const saved = JSON.parse(setItemMock.mock.calls.at(-1)![1] as string) as { entries: { queryKey: unknown[]; state: { data: unknown } }[] }
    expect(saved.entries.map((entry) => entry.queryKey)).toEqual([['kept']])
    expect(saved.entries[0]!.state.data).toEqual({ ok: true })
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
    expect(previousRemoveMock).toHaveBeenCalledWith('@orbit/query-cache:user-1')
    expect(previousRemoveMock).toHaveBeenCalledWith('@orbit/query-cache')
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

  it('restores a saved cache over the 2 MB AsyncStorage row limit in full', async () => {
    await setQueryCacheScope('user-1')
    const names = ['a', 'b', 'c']
    for (const name of names) queryClient.setQueryData([name], name.repeat(1_000_000), { updatedAt: 1 })
    await persistQueryCache()
    expect(Buffer.byteLength(store.get('@orbit/query-cache:user-1')!)).toBeGreaterThan(CURSOR_WINDOW_BYTES)
    expect(previousSetMock).not.toHaveBeenCalled()

    queryClient.clear()
    await restoreQueryCache()

    for (const name of names) expect(queryClient.getQueryData([name])).toBe(name.repeat(1_000_000))
  })

  it('moves a cache that an older build saved to the new store once', async () => {
    await setQueryCacheScope('user-1')
    const saved = savedCache(['habit', 'from-old-build'])
    previousStore.set('@orbit/query-cache:user-1', saved)

    await restoreQueryCache()
    await restoreQueryCache()

    expect(queryClient.getQueryData(['habit'])).toBe('from-old-build')
    expect(store.get('@orbit/query-cache:user-1')).toBe(saved)
    expect(previousStore.size).toBe(0)
    expect(setItemMock).toHaveBeenCalledOnce()
  })

  it('deletes an old value that cannot be read and goes on with an empty cache', async () => {
    await setQueryCacheScope('user-1')
    previousStore.set('@orbit/query-cache:user-1', savedCache(['habit', 'x'.repeat(CURSOR_WINDOW_BYTES)]))

    await restoreQueryCache()

    expect(previousStore.size).toBe(0)
    expect(store.size).toBe(0)
    expect(queryClient.getQueryData(['habit'])).toBeUndefined()
    expect(captureExceptionMock).not.toHaveBeenCalled()
  })

  it('writes nothing when neither store holds a cache', async () => {
    await setQueryCacheScope('user-1')

    await restoreQueryCache()

    expect(setItemMock).not.toHaveBeenCalled()
    expect(captureExceptionMock).not.toHaveBeenCalled()
  })

  it('takes the new store over an old key that is still there, and deletes the old key', async () => {
    await setQueryCacheScope('user-1')
    store.set('@orbit/query-cache:user-1', savedCache(['habit', 'newer']))
    previousStore.set('@orbit/query-cache:user-1', savedCache(['habit', 'older', 2]))

    await restoreQueryCache()

    expect(queryClient.getQueryData(['habit'])).toBe('newer')
    expect(previousStore.size).toBe(0)
  })

  it('keeps the old key and still restores it when the new store cannot be written', async () => {
    await setQueryCacheScope('user-1')
    previousStore.set('@orbit/query-cache:user-1', savedCache(['habit', 'from-old-build']))
    const writeFailure = new Error('disk full')
    setItemMock.mockRejectedValueOnce(writeFailure)

    await restoreQueryCache()

    expect(queryClient.getQueryData(['habit'])).toBe('from-old-build')
    expect(previousStore.size).toBe(1)
    expect(captureExceptionMock.mock.calls).toEqual([[writeFailure]])
  })

  it('leaves no cache in either store when a logout lands during the move', async () => {
    await setQueryCacheScope('user-1')
    const saved = savedCache(['habit', 'from-old-build'])
    previousStore.set('@orbit/query-cache:user-1', saved)
    let releaseRead: (value: string) => void = () => {}
    previousGetMock.mockReturnValueOnce(new Promise<string>((resolve) => { releaseRead = resolve }))

    const restoring = restoreQueryCache()
    await clearPersistedQueryCache()
    releaseRead(saved)
    await restoring

    expect(store.size).toBe(0)
    expect(previousStore.size).toBe(0)
    expect(queryClient.getQueryData(['habit'])).toBeUndefined()
  })

  it('drops an entry that is more than 30 days older than the newest entry of the save', async () => {
    await setQueryCacheScope('user-1')
    const day = 24 * 60 * 60 * 1000
    const newest = 200 * day
    for (const age of [0, 29, 30, 31]) queryClient.setQueryData([`age-${age}`], age, { updatedAt: newest - age * day })

    await persistQueryCache()
    queryClient.clear()
    await restoreQueryCache()

    expect(queryClient.getQueryCache().getAll().map((query) => query.queryKey[0])).toEqual(['age-0', 'age-29', 'age-30'])
  })

  it('keeps every entry of a cache that is 90 days old as a whole', async () => {
    await setQueryCacheScope('user-1')
    const ninetyDaysAgo = Date.now() - 90 * 24 * 60 * 60 * 1000
    for (const offset of [0, 1000, 2000]) queryClient.setQueryData([`old-${offset}`], offset, { updatedAt: ninetyDaysAgo + offset })

    await persistQueryCache()
    queryClient.clear()
    await restoreQueryCache()

    expect(queryClient.getQueryCache().getAll()).toHaveLength(3)
  })

  it('stops the date keys of 60 days of use at the 8 days that a person can still log', async () => {
    await setQueryCacheScope('user-1')
    for (let day = 1; day <= 60; day += 1) {
      queryClient.clear()
      await restoreQueryCache()
      const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10)
      queryClient.setQueryData(habitKeys.list({ dateFrom: date, dateTo: date }), [], { updatedAt: Date.UTC(2026, 0, day, 12) })
      await persistQueryCache()
    }
    queryClient.clear()
    await restoreQueryCache()

    expect(queryClient.getQueryCache().getAll()).toHaveLength(8)
  })

  describe('the saved lists of single days', () => {
    const listKey = (filters: HabitsFilter) => habitKeys.list(habitListQueryFilters(filters, true))
    const daysFrom = (first: string, count: number) => Array.from({ length: count }, (_, index) => shiftCalendarDate(first, index))
    const noonOf = (day: string) => Date.parse(`${day}T12:00:00Z`)

    async function restart() {
      queryClient.clear()
      await restoreQueryCache()
    }

    function loadToday(today: string) {
      const filters = buildHabitViewFilters({ dateStr: today, isTodayDate: true, searchQuery: '', selectedFrequency: null, selectedTagIds: [], showGeneralOnToday: false })
      for (const day of [filters, ...adjacentHabitDayFilters(filters, today)]) queryClient.setQueryData(listKey(day), [], { updatedAt: noonOf(today) })
    }

    async function openDaily(first: string, count: number) {
      for (const today of daysFrom(first, count)) {
        await restart()
        loadToday(today)
        await persistQueryCache()
      }
      await restart()
    }

    const savedLists = () => queryClient.getQueryCache().findAll({ queryKey: habitKeys.lists() }).map((query) => query.queryKey[2] as HabitsFilter)
    const daysOf = (lists: HabitsFilter[]) => [...new Set(lists.map((filters) => filters.dateFrom ?? ''))].sort((a, b) => a.localeCompare(b))

    it('holds the last week, today and tomorrow after 40 days of use, and every entry that is not a day', async () => {
      await setQueryCacheScope('user-1')
      const others = [habitKeys.list({}), habitKeys.list({ dateFrom: '2026-01-01', dateTo: '2026-01-31' }), habitKeys.detail('habit-1'), habitKeys.calendar('2026-01-01', '2026-01-31')]
      for (const key of others) queryClient.setQueryData(key, [], { updatedAt: noonOf('2026-02-01') })
      await persistQueryCache()

      await openDaily('2026-01-20', 40)

      const days = savedLists().filter((filters) => filters.dateFrom === filters.dateTo && filters.dateFrom)
      expect(days).toHaveLength(17)
      expect(daysOf(days)).toEqual(daysFrom('2026-02-21', 9))
      for (const key of others) expect(queryClient.getQueryData(key)).toEqual([])
    })

    it('keeps the last 8 loaded days of a phone that is offline for three weeks, also after an offline log', async () => {
      await setQueryCacheScope('user-1')
      await openDaily('2026-01-20', 10)

      queryClient.setQueryData(listKey({ dateFrom: '2026-01-29', dateTo: '2026-01-29', includeOverdue: false }), ['logged offline'], { updatedAt: noonOf('2026-02-19') })
      await persistQueryCache()
      await restart()

      expect(daysOf(savedLists())).toEqual(daysFrom('2026-01-23', 8))
    })

    it('counts the days again when the account moves to another timezone', async () => {
      await setQueryCacheScope('user-1')
      const now = Date.parse('2026-03-10T10:30:00Z')
      for (const day of daysFrom('2026-02-25', 16)) queryClient.setQueryData(listKey({ dateFrom: day, dateTo: day, includeOverdue: false }), [], { updatedAt: now })
      const saveIn = async (timeZone: string) => {
        queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone }), { updatedAt: now })
        await persistQueryCache()
        const { entries } = JSON.parse(store.get('@orbit/query-cache:user-1')!) as { entries: { queryKey: [string, string, HabitsFilter?] }[] }
        return entries.filter(({ queryKey }) => queryKey[1] === 'list').map(({ queryKey }) => queryKey[2]!.dateFrom)
      }

      expect(await saveIn('Pacific/Kiritimati')).toEqual(daysFrom('2026-03-04', 9))
      expect(await saveIn('Pacific/Pago_Pago')).toEqual(daysFrom('2026-03-02', 11))
    })

    it('counts the days of the next account from its own lists', async () => {
      await setQueryCacheScope('user-1')
      await openDaily('2026-03-01', 10)

      await setQueryCacheScope('user-2')
      queryClient.clear()
      await openDaily('2026-01-01', 10)

      expect(daysOf(savedLists())).toEqual(daysFrom('2026-01-03', 9))
      expect([...store.keys()]).toEqual(['@orbit/query-cache:user-2'])
    })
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
