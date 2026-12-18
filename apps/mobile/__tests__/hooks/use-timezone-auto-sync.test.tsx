import type { SQLInputValue } from 'node:sqlite'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NetInfo from '@react-native-community/netinfo'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { gamificationKeys, habitKeys, profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { formatAPIDate } from '@orbit/shared/utils'

import { useTimezoneAutoSync } from '@/hooks/use-timezone-auto-sync'
import { clear, getAll } from '@/lib/offline-queue'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')
const originalTimeZone = process.env.TZ

const mocks = vi.hoisted(() => {
  const state = {
    profile: null as unknown as Profile,
  }

  const appStateListeners: ((status: string) => void)[] = []
  const appState = {
    addEventListener: vi.fn((_event: string, listener: (status: string) => void) => {
      appStateListeners.push(listener)
      return {
        remove: vi.fn(() => {
          const idx = appStateListeners.indexOf(listener)
          if (idx >= 0) appStateListeners.splice(idx, 1)
        }),
      }
    }),
  }

  return { state, appState, appStateListeners }
})

vi.mock('expo-sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(':memory:')
  return { openDatabaseSync: () => ({ execSync: (s: string) => db.exec(s), runSync: (s: string, p: SQLInputValue[] = []) => db.prepare(s).run(...p), getAllSync: (s: string, p: SQLInputValue[] = []) => db.prepare(s).all(...p), getFirstSync: (s: string, p: SQLInputValue[] = []) => db.prepare(s).get(...p) ?? null, withTransactionSync: (fn: () => void) => fn() }) }
})

vi.mock('react-native', async (importOriginal) => ({ ...await importOriginal<typeof import('react-native')>(), AppState: mocks.appState }))

let queryClient: QueryClient
let requests: { method: string; path: string; body: unknown }[] = []

function Harness({ profile }: Readonly<{ profile: Profile | undefined }>) {
  useTimezoneAutoSync(profile)
  return null
}

function renderHookHarness(profile: Profile | undefined) {
  if (profile) queryClient.setQueryData(profileKeys.detail(), profile)
  return TestRenderer.act(async () => {
    TestRenderer.create(<QueryClientProvider client={queryClient}><Harness profile={profile} /></QueryClientProvider>)
    await Promise.resolve()
  })
}

function withDetectedTimezone(zone: string, fn: () => Promise<void>) {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions
  const formatterSpy = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
    function (this: Intl.DateTimeFormat) {
      return { ...original.call(this), timeZone: zone }
    },
  )
  return fn().finally(() => {
    formatterSpy.mockRestore()
  })
}

describe('mobile useTimezoneAutoSync', () => {
  beforeEach(async () => {
    mocks.state.profile = createMockProfile()
    mocks.appState.addEventListener.mockClear()
    mocks.appStateListeners.length = 0
    requests = []; queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(gamificationKeys.profile(), {}); queryClient.setQueryData(habitKeys.lists(), [])
    useAuthStore.setState({ isAuthenticated: true, user: { userId: 'account-a', name: 'Alex', email: 'alex@example.com' } }); clear(); await setToken('access-token')
    vi.stubGlobal('fetch', (u: string, i?: RequestInit) => { requests.push({ method: i?.method ?? 'GET', path: new URL(u, 'http://localhost').pathname, body: typeof i?.body === 'string' ? JSON.parse(i.body) : null }); return Promise.resolve(new Response(null, { status: 204 })) })
  })

  afterEach(async () => {
    clear(); queryClient.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); await clearAllTokens()
    vi.useRealTimers()
    if (originalTimeZone === undefined) delete process.env.TZ
    else process.env.TZ = originalTimeZone
  })

  it('refreshes gamification at account midnight while the device day stays unchanged', async () => {
    process.env.TZ = 'America/Sao_Paulo'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-11T09:59:59Z'))
    expect(formatAPIDate(new Date())).toBe('2026-09-11')
    mocks.state.profile = createMockProfile({ timeZone: 'Pacific/Kiritimati' })
    await renderHookHarness(mocks.state.profile)
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(false)

    TestRenderer.act(() => vi.advanceTimersByTime(2_000))

    expect(formatAPIDate(new Date())).toBe('2026-09-11')
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(habitKeys.lists())?.isInvalidated).toBe(false)
  })

  it('queues a timezone update when the account has none', async () => {
    mocks.state.profile = createMockProfile({ timeZone: null })
    const observer = new QueryObserver(queryClient, { queryKey: gamificationKeys.profile(), queryFn: () => fetch(API.gamification.profile).then(() => ({})), staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})

    await withDetectedTimezone('America/Sao_Paulo', async () => {
      await renderHookHarness(mocks.state.profile)
      await vi.waitFor(() => expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('America/Sao_Paulo'))
    })
    unsubscribe()

    expect(requests).toEqual([{ method: 'PUT', path: API.profile.timezone, body: { timeZone: 'America/Sao_Paulo' } }])
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(habitKeys.lists())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(false)
  })

  it('keeps the timezone empty while its first update is queued', async () => {
    mocks.state.profile = createMockProfile({ timeZone: null })
    vi.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: false } as never)

    await withDetectedTimezone('Pacific/Kiritimati', async () => {
      await renderHookHarness(mocks.state.profile)
      await vi.waitFor(() => expect(getAll()).toHaveLength(1))
    })

    expect(getAll()).toMatchObject([{ type: 'setTimeZone', scope: 'profile', endpoint: API.profile.timezone, method: 'PUT', payload: { timeZone: 'Pacific/Kiritimati' }, dedupeKey: 'profile-timezone-auto' }])
    expect(requests).toEqual([])
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBeNull()
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(false)
    expect(queryClient.getQueryState(habitKeys.lists())?.isInvalidated).toBe(false)
  })

  it('does not overwrite a saved timezone', async () => {
    mocks.state.profile = createMockProfile({ timeZone: 'Europe/London' })

    await withDetectedTimezone('America/New_York', async () => {
      await renderHookHarness(mocks.state.profile)
    })

    expect(requests).toEqual([])
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('Europe/London')
  })

  it('preserves a saved timezone when the device moves', async () => {
    mocks.state.profile = createMockProfile({ timeZone: 'America/New_York' })

    await withDetectedTimezone('Europe/London', async () => {
      await renderHookHarness(mocks.state.profile)
      await Promise.resolve()
    })

    expect(requests).toEqual([])
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('America/New_York')
  })

  it('registers an AppState listener for resume events', async () => {
    mocks.state.profile = createMockProfile({ timeZone: null })
    await withDetectedTimezone('UTC', async () => { await renderHookHarness(mocks.state.profile) })
    expect(mocks.appState.addEventListener).toHaveBeenCalledWith(
      'change',
      expect.any(Function),
    )
    expect(mocks.appStateListeners.length).toBeGreaterThan(0)
    await withDetectedTimezone('America/Sao_Paulo', async () => {
      TestRenderer.act(() => { for (const listener of mocks.appStateListeners) listener('active') })
      await vi.waitFor(() => expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('America/Sao_Paulo'))
    })
    expect(requests).toEqual([{ method: 'PUT', path: API.profile.timezone, body: { timeZone: 'America/Sao_Paulo' } }])
  })
})
