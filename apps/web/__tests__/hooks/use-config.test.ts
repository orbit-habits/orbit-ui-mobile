import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import '@/lib/query-client'
import { useConfig } from '@/hooks/use-config'
import { useFlag } from '@/hooks/use-flag'
import { setAccountId } from '@/lib/account-scope'
import { configCache } from '@/lib/config-cache'
import { createMockConfigResponse } from '@orbit/shared/__tests__/factories'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { API } from '@orbit/shared/api'
import { createApiClientError } from '@orbit/shared/utils'
import { configKeys, shouldRetryQuery } from '@orbit/shared/query'
import { createQueryClient } from '@/lib/query-client'
import { ExpiryWarning } from '@/components/ui/expiry-warning'

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), report: vi.fn(), replace: vi.fn() }))
vi.unmock('@/hooks/use-flag')
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace }) }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-fetch')>()),
  sessionAwareFetch: mocks.fetch,
}))
vi.mock('@sentry/nextjs', () => ({ captureException: mocks.report }))

let queryClient: QueryClient
function Wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: queryClient }, children)
}
function configState() {
  const { accountId, generation } = configCache.getSnapshot()
  return queryClient.getQueryState(configKeys.detail(accountId, generation))
}
function mount() {
  return renderHook(() => ({
    ...useConfig(), enabled: useFlag('offline_mode'), missing: useFlag('ai_summary'), defaultFlag: useFlag('sub_habits'),
  }), { wrapper: Wrapper })
}
function respond(enabled: boolean) {
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify(createMockConfigResponse({ offline_mode: { enabled, planRequirement: null } }))))
}

beforeEach(() => {
  mocks.fetch.mockReset()
  mocks.report.mockReset()
  mocks.replace.mockReset()
  setAccountId(null)
  setAccountId('account-a')
  queryClient = new QueryClient({ queryCache: createQueryClient().getQueryCache(), defaultOptions: { queries: { retry: false } } })
  focusManager.setFocused(true)
  onlineManager.setOnline(true)
})
afterEach(() => {
  cleanup()
  queryClient.clear()
  setAccountId(null)
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
})

describe('web config and flags', () => {
  it('retries a background config network failure without reporting a recovered request', async () => {
    queryClient.setDefaultOptions({ queries: { retry: shouldRetryQuery, retryDelay: 150 } })
    respond(true)
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('success'))
    mocks.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementationOnce(async () => Response.json(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } })))
    let refresh!: Promise<unknown>
    act(() => { refresh = result.current.refetch() })
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2))
    expect(result.current.enabled).toBe(true)
    expect(mocks.report).not.toHaveBeenCalled()
    await act(async () => { await refresh })
    await waitFor(() => expect(result.current.isFetching).toBe(false))
    expect(configState()?.status).toBe('success')
    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    expect(mocks.report).not.toHaveBeenCalled()
  })

  it.each([
    { failure: new TypeError('Failed to fetch'), reports: false },
    { failure: createApiClientError(500, null, 'Internal server error'), reports: true },
    { failure: new TypeError('Cannot read properties of undefined'), reports: true },
  ])('reports actionable config failures after retries: $failure.message', async ({ failure, reports }) => {
    queryClient.setDefaultOptions({ queries: { retry: shouldRetryQuery, retryDelay: 50 } })
    mocks.fetch.mockRejectedValue(failure)
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    expect(mocks.report).toHaveBeenCalledTimes(reports ? 1 : 0)
    if (reports) expect(mocks.report).toHaveBeenCalledWith(failure)
    expect(result.current.enabled).toBe(false)
  })

  it('sends concurrent config and API rejections to sign in once without an error storm', async () => {
    const actual = await vi.importActual<typeof import('@/lib/api-fetch')>('@/lib/api-fetch')
    const { useAuthStore } = await import('@/stores/auth-store')
    const { useAppToastStore } = await import('@/stores/app-toast-store')
    const showError = vi.spyOn(useAppToastStore.getState(), 'showError')
    const upstream = vi.fn(async (input: RequestInfo | URL) => typeof input === 'string' && input.startsWith('/api/auth/session')
      ? Response.json({ expiresAt: null, userId: null, refreshFailed: true }, { status: 401 })
      : new Response(null, { status: 401, headers: { 'x-orbit-session-refresh': 'failed' } }))
    mocks.fetch.mockImplementation(actual.sessionAwareFetch)
    vi.stubGlobal('fetch', upstream)
    useAuthStore.setState({ isAuthenticated: true, sessionRefreshFailed: false })
    function SessionComposition() {
      useConfig()
      return React.createElement(ExpiryWarning)
    }
    try {
      render(React.createElement(SessionComposition), { wrapper: Wrapper })
      await act(async () => { await actual.sessionAwareFetch(API.profile.get) })
      await waitFor(() => expect(useAuthStore.getState().sessionRefreshFailed).toBe(true))

      expect(mocks.replace).not.toHaveBeenCalled()
      expect(upstream.mock.calls.filter(([input]) => typeof input === 'string' && input.startsWith('/api/auth/session'))).toHaveLength(1)
      expect(mocks.report).not.toHaveBeenCalled()
      expect(showError).not.toHaveBeenCalled()
    } finally {
      cleanup()
      useAuthStore.setState(useAuthStore.getInitialState())
      showError.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('does not report or retry a config request after session rejection', async () => {
    queryClient.setDefaultOptions({ queries: { retry: shouldRetryQuery, retryDelay: 0 } })
    mocks.fetch.mockResolvedValue(new Response(null, { status: 401 }))
    const { result } = mount()

    await waitFor(() => expect(configState()?.status).toBe('error'))

    expect(configState()?.error).toMatchObject({ status: 401 })
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(mocks.report).not.toHaveBeenCalled()
  })

  it.each([true, false])('returns the resolved flag %s and keeps absent flags off', async (enabled) => {
    respond(enabled)
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.enabled).toBe(enabled)
    expect(result.current.missing).toBe(false)
  })

  it('publishes config after slow session recovery through the session-aware fetch adapter', async () => {
    const actual = await vi.importActual<typeof import('@/lib/api-fetch')>('@/lib/api-fetch')
    const { useAuthStore } = await import('@/stores/auth-store')
    const expiresAt = Date.now() + 60_000
    useAuthStore.setState({ sessionRefreshFailed: true })
    mocks.fetch.mockImplementation(actual.sessionAwareFetch)
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (input === API.config.get) return Response.json(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } }))
      if (input === '/api/auth/session') {
        await new Promise((resolve) => setTimeout(resolve, 1_200))
        return Response.json({ expiresAt, userId: null, refreshFailed: false })
      }
      throw new Error('Unexpected request during configuration fetch')
    }))
    try {
      const { result } = mount()
      expect(result.current.enabled).toBe(false)
      await act(async () => { await result.current.refetch({ cancelRefetch: false, throwOnError: true }) })
      await waitFor(() => expect(configState()?.status).toBe('success'))
      expect(result.current.enabled).toBe(true)
      expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, sessionRefreshFailed: false, expiresAt })
    } finally {
      useAuthStore.setState(useAuthStore.getInitialState())
      vi.unstubAllGlobals()
    }
  })

  it('keeps every flag off on a cold start, including default-enabled features', () => {
    mocks.fetch.mockReturnValue(new Promise(() => {}))
    const { result } = mount()
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaultFlag).toBe(false)
    expect(result.current.config).toEqual(DEFAULT_CONFIG)
  })

  it('rejects malformed config instead of returning an unparsed response', async () => {
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ limits: 'invalid' })))
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.config).toEqual(DEFAULT_CONFIG)
    expect(result.current.enabled).toBe(false)
    expect(mocks.report).toHaveBeenCalled()
  })

  it.each(['network', 'http'])('keeps flags off without a last good value after %s failure', async (failure) => {
    if (failure === 'network') mocks.fetch.mockRejectedValue(new Error('offline'))
    else mocks.fetch.mockResolvedValue(new Response(null, { status: 500 }))
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaultFlag).toBe(false)
    expect(mocks.report).toHaveBeenCalled()
  })

  it.each(['network', 'parse'])('keeps the last good value during and after a %s failure', async (failure) => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    if (failure === 'network') mocks.fetch.mockRejectedValue(new Error('offline'))
    else mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ limits: 'invalid' })))
    await act(async () => { await result.current.refetch() })
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(true)
    expect(mocks.report).toHaveBeenCalled()
  })

  it('does not republish a canceled refresh after a newer response disables a flag', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    let finishOlder!: (response: Response) => void
    let finishNewer!: (response: Response) => void
    mocks.fetch.mockReturnValueOnce(new Promise<Response>((resolve) => { finishOlder = resolve }))
    mocks.fetch.mockReturnValueOnce(new Promise<Response>((resolve) => { finishNewer = resolve }))
    act(() => { void result.current.refetch() })
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2))
    act(() => { void result.current.refetch() })
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(3))

    await act(async () => {
      finishNewer(new Response(JSON.stringify(createMockConfigResponse({ offline_mode: { enabled: false, planRequirement: null } }))))
    })
    await waitFor(() => { expect(result.current.enabled).toBe(false); expect(result.current.isFetching).toBe(false) })
    await act(async () => {
      finishOlder(new Response(JSON.stringify(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } }))))
    })

    expect(result.current.enabled).toBe(false)
    expect(result.current.resolvedConfig?.features.offline_mode?.enabled).toBe(false)
  })

  it('refreshes on window focus even while config is fresh', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    respond(false)
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(result.current.enabled).toBe(false))
  })

  it.each([0, 1])('attempts an offline launch request and refreshes on reconnect with %s retries', async (retry) => {
    queryClient.setDefaultOptions({ queries: { retry, retryDelay: 0 } })
    mocks.fetch.mockRejectedValue(new Error('offline'))
    onlineManager.setOnline(false)

    const { result } = mount()

    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(retry ? configState()?.fetchStatus : configState()?.status).toBe(retry ? 'paused' : 'error'))
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaultFlag).toBe(false)

    respond(true)
    act(() => { onlineManager.setOnline(true) })

    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.enabled).toBe(true)
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
  })

  it('refreshes at launch when the same account has a last good value', async () => {
    respond(true)
    const first = mount()
    await waitFor(() => expect(first.result.current.enabled).toBe(true))
    first.unmount()
    respond(false)
    const next = mount()
    expect(next.result.current.enabled).toBe(true)
    await waitFor(() => expect(next.result.current.enabled).toBe(false))
  })

  it('clears flags on account switch, refreshes immediately and never revives the old account', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    mocks.fetch.mockRejectedValue(new Error('offline'))
    act(() => { setAccountId('account-b') })
    expect(result.current.enabled).toBe(false)
    await waitFor(() => expect(configState()?.status).toBe('error'))
    act(() => { setAccountId('account-a') })
    expect(result.current.enabled).toBe(false)
    await waitFor(() => expect(configState()?.status).toBe('error'))
  })

  it('clears on sign-out and refreshes immediately after sign-in', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    act(() => { setAccountId(null) })
    expect(result.current.enabled).toBe(false)
    expect(configCache.getSnapshot().config).toBeUndefined()
    respond(false)
    act(() => { setAccountId('account-b') })
    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.enabled).toBe(false)
  })

  it('discards a late response from the previous account', async () => {
    let finish!: (response: Response) => void
    mocks.fetch.mockReturnValueOnce(new Promise<Response>((resolve) => { finish = resolve }))
    const { result } = mount()
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled())
    mocks.fetch.mockRejectedValue(new Error('offline'))
    act(() => { setAccountId('account-b') })
    await act(async () => { finish(new Response(JSON.stringify(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } })))) })
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(false)
  })

  it('parses limits, settings, minVersion and an old API response without features', async () => {
    const { features: _features, ...response } = createMockConfigResponse(undefined, { MaxHabitDepth: '8' })
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ ...response, minVersion: '2.3.4' })))
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.config.limits.maxHabitDepth).toBe(8)
    expect(result.current.config.settings).toEqual(response.settings)
    expect(result.current.config.minVersion).toBe('2.3.4')
    expect(result.current.enabled).toBe(false)
  })
})
