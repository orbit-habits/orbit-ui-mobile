import AsyncStorage from '@react-native-async-storage/async-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useShowGeneralOnTodayMigration, useShowGeneralOnTodaySwitch } from '@/hooks/use-show-general-on-today'
import { setAccountId } from '@/lib/account-scope'
import { buildQueuedMutation, cancelScheduledFlush, flushQueuedMutations } from '@/lib/offline-mutations'
import { clear, enqueue } from '@/lib/offline-queue'
import { clearToken, setToken } from '@/lib/secure-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { showGeneralOnTodayStorage } from '@/lib/show-general-on-today-storage'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => { resolve = complete })
  return { promise, resolve }
}

async function openAccount(account: string) {
  advanceAccountGeneration()
  await setToken(account)
  setAccountId(account)
  useAuthStore.setState({
    sessionPhase: 'signed-in',
    isAuthenticated: true,
    user: { userId: account, email: `${account}@orbit.test`, name: account },
  })
}

function holdFirstSave() {
  const firstResponse = deferred<Response>()
  const requests = vi.fn()
    .mockReturnValueOnce(firstResponse.promise)
    .mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
  vi.stubGlobal('fetch', requests)
  return { firstResponse, requests }
}

afterEach(async () => {
  cancelScheduledFlush()
  clear()
  useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, user: null })
  setAccountId(null)
  await clearToken()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([401, 204])('keeps the legacy choice when its pending import returns %i after an account switch', async (status) => {
  const values = new Map<string, string>()
  vi.spyOn(AsyncStorage, 'getItem').mockImplementation((key) => Promise.resolve(values.get(key) ?? null))
  vi.spyOn(AsyncStorage, 'setItem').mockImplementation((key, value) => { values.set(key, value); return Promise.resolve() })
  vi.spyOn(AsyncStorage, 'removeItem').mockImplementation((key) => { values.delete(key); return Promise.resolve() })
  await openAccount('account-a')
  const legacy = showGeneralOnTodayStorage('account-a')
  await legacy.write(true)
  const { firstResponse, requests } = holdFirstSave()
  const refetch = vi.fn(() => Promise.resolve())
  function Migration() {
    useShowGeneralOnTodayMigration(null, true, refetch)
    return null
  }

  await act(() => { create(<Migration />) })
  await vi.waitFor(() => expect(requests).toHaveBeenCalledOnce())
  expect(requests).toHaveBeenCalledWith(expect.stringContaining(API.profile.showGeneralOnToday), expect.objectContaining({
    headers: expect.objectContaining({ Authorization: 'Bearer account-a' }),
    body: JSON.stringify({ enabled: true, onlyIfUnset: true }),
  }))

  await act(async () => {
    await openAccount('account-b')
    firstResponse.resolve(new Response(null, { status }))
  })

  expect(await legacy.read()).toBe(true)
  expect(requests).toHaveBeenCalledOnce()
  expect(refetch).not.toHaveBeenCalled()
})

it.each(['switched account', 'switch in progress'])('does not retry a pending switch with the next account’s credentials during a %s', async (boundary) => {
  await openAccount('account-a')
  const { firstResponse, requests } = holdFirstSave()
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } })
  const profile = createMockProfile({ showGeneralOnToday: false })
  const patch = vi.fn()
  let toggle!: ReturnType<typeof useShowGeneralOnTodaySwitch>['toggle']
  function Toggle() {
    toggle = useShowGeneralOnTodaySwitch(profile, patch).toggle
    return null
  }
  const { promise: settled, resolve } = deferred<void>()
  const unsubscribe = client.getMutationCache().subscribe(({ mutation }) => {
    if (mutation && (mutation.state.status === 'success' || mutation.state.status === 'error')) resolve()
  })

  try {
    await act(() => {
      create(<QueryClientProvider client={client}><Toggle /></QueryClientProvider>)
    })
    await act(async () => { await toggle(true) })
    await vi.waitFor(() => expect(requests).toHaveBeenCalledOnce())
    expect(requests).toHaveBeenCalledWith(expect.stringContaining(API.profile.showGeneralOnToday), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer account-a' }),
      body: JSON.stringify({ enabled: true }),
    }))
    await act(async () => {
      if (boundary === 'switched account') await openAccount('account-b')
      else {
        useAuthStore.setState({ sessionPhase: 'establishing' })
        await setToken('account-b')
      }
      firstResponse.resolve(new Response(null, { status: 401 }))
      await settled
    })
    expect(requests).toHaveBeenCalledOnce()
    if (boundary === 'switched account') expect(patch).toHaveBeenCalledExactlyOnceWith({ showGeneralOnToday: true })
  } finally {
    unsubscribe()
    client.clear()
  }
})

it('does not replay a queued setting with the next account’s credentials', async () => {
  await openAccount('account-a')
  enqueue(buildQueuedMutation({
    type: 'setShowGeneralOnToday',
    scope: 'profile',
    endpoint: API.profile.showGeneralOnToday,
    method: 'PUT',
    payload: { enabled: true },
  }))
  const { firstResponse, requests } = holdFirstSave()
  const flushing = flushQueuedMutations()
  await vi.waitFor(() => expect(requests).toHaveBeenCalledOnce())
  await openAccount('account-b')
  firstResponse.resolve(new Response(null, { status: 401 }))
  await flushing
  expect(requests).toHaveBeenCalledOnce()
})
