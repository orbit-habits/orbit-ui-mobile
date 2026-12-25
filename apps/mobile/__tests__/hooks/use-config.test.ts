import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import TestRenderer, { act } from 'react-test-renderer'
import * as SecureStore from 'expo-secure-store'
import { AppState } from 'react-native'
import React from 'react'
import { useConfig } from '@/hooks/use-config'
import { useFlag } from '@/hooks/use-flag'
import { setAccountId } from '@/lib/account-scope'
import { configCache } from '@/lib/config-cache'
import { createMockConfigResponse } from '@orbit/shared/__tests__/factories'
import { appConfigSchema, DEFAULT_CONFIG } from '@orbit/shared/types/config'
import { createApiClientError } from '@orbit/shared/utils'
import { configKeys, shouldRetryQuery } from '@orbit/shared/query'
import { queryClient as productionQueryClient } from '@/lib/query-client'

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), report: vi.fn() }))
vi.unmock('@/hooks/use-flag')
vi.mock('@/lib/api-client', () => ({ apiClient: mocks.fetch }))
vi.mock('@sentry/react-native', () => ({ captureException: mocks.report }))

let queryClient: QueryClient
function Wrapper({ children }: { children: React.ReactNode }) {
  return React.createElement(QueryClientProvider, { client: queryClient }, children)
}
type ProbeResult = ReturnType<typeof useConfig> & { enabled: boolean; missing: boolean; defaultFlag: boolean }
type MountedRenderer = ReturnType<typeof TestRenderer.create> & { unmount: () => void }
const renderers: MountedRenderer[] = []
function mount() {
  const result = { current: undefined as unknown as ProbeResult }
  function Probe() {
    result.current = { ...useConfig(), enabled: useFlag('offline_mode'), missing: useFlag('ai_summary'), defaultFlag: useFlag('sub_habits') }
    return null
  }
  let renderer!: MountedRenderer
  void act(() => { renderer = TestRenderer.create(React.createElement(Wrapper, null, React.createElement(Probe))) })
  renderers.push(renderer)
  return { result, unmount: () => { void act(() => { renderer.unmount() }) } }
}
const waitFor = vi.waitFor
function configState() {
  const { accountId, generation } = configCache.getSnapshot()
  return queryClient.getQueryState(configKeys.detail(accountId, generation))
}
function respond(enabled: boolean) {
  mocks.fetch.mockResolvedValue(createMockConfigResponse({ offline_mode: { enabled, planRequirement: null } }))
}

beforeEach(async () => {
  mocks.fetch.mockReset()
  mocks.report.mockReset()
  setAccountId(null)
  setAccountId('account-a')
  await SecureStore.deleteItemAsync('account_config')
  queryClient = new QueryClient({ queryCache: productionQueryClient.getQueryCache(), defaultOptions: { queries: { retry: false } } })
  vi.spyOn(AppState, 'addEventListener')
  focusManager.setFocused(true)
  onlineManager.setOnline(true)
})
afterEach(() => {
  void act(() => { renderers.splice(0).forEach((renderer) => renderer.unmount()) })
  queryClient.clear()
  setAccountId(null)
  focusManager.setFocused(undefined)
  onlineManager.setOnline(true)
  vi.restoreAllMocks()
})

describe('mobile config and flags', () => {
  it('retries a background config network failure without reporting a recovered request', async () => {
    queryClient.setDefaultOptions({ queries: { retry: shouldRetryQuery, retryDelay: 150 } })
    respond(true)
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('success'))
    mocks.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    let refresh!: Promise<unknown>
    void act(() => { refresh = result.current.refetch() })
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

  it('does not report or retry a config request after session rejection', async () => {
    queryClient.setDefaultOptions({ queries: { retry: shouldRetryQuery, retryDelay: 0 } })
    mocks.fetch.mockRejectedValue(createApiClientError(401, null, 'Unauthorized'))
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

  it('keeps every flag off on a cold start, including default-enabled features', () => {
    mocks.fetch.mockReturnValue(new Promise(() => {}))
    const { result } = mount()
    expect(result.current.enabled).toBe(false)
    expect(result.current.defaultFlag).toBe(false)
    expect(result.current.config).toEqual(DEFAULT_CONFIG)
  })

  it('rejects malformed config instead of returning an unparsed response', async () => {
    mocks.fetch.mockResolvedValue({ limits: 'invalid' })
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.config).toEqual(DEFAULT_CONFIG)
    expect(result.current.enabled).toBe(false)
    expect(mocks.report).toHaveBeenCalled()
  })

  it.each(['network', 'http'])('keeps flags off without a last good value after %s failure', async (failure) => {
    if (failure === 'network') mocks.fetch.mockRejectedValue(new Error('offline'))
    else mocks.fetch.mockRejectedValue(new Error('500'))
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
    else mocks.fetch.mockResolvedValue({ limits: 'invalid' })
    await act(async () => { await result.current.refetch() })
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(true)
    expect(mocks.report).toHaveBeenCalled()
  })

  it('does not republish or persist a canceled refresh after a newer response disables a flag', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    let finishOlder!: (response: unknown) => void
    let finishNewer!: (response: unknown) => void
    mocks.fetch.mockReturnValueOnce(new Promise<unknown>((resolve) => { finishOlder = resolve }))
    mocks.fetch.mockReturnValueOnce(new Promise<unknown>((resolve) => { finishNewer = resolve }))
    void act(() => { void result.current.refetch() })
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2))
    void act(() => { void result.current.refetch() })
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(3))

    await act(() => { finishNewer(createMockConfigResponse({ offline_mode: { enabled: false, planRequirement: null } })) })
    await waitFor(() => { expect(result.current.enabled).toBe(false); expect(result.current.isFetching).toBe(false) })
    const expectedStorage = JSON.stringify({ accountId: 'account-a', config: result.current.resolvedConfig })
    await waitFor(async () => expect(await SecureStore.getItemAsync('account_config')).toBe(expectedStorage))
    await act(() => { finishOlder(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } })) })

    expect(result.current.enabled).toBe(false)
    expect(result.current.resolvedConfig?.features.offline_mode?.enabled).toBe(false)
    await expect(SecureStore.getItemAsync('account_config')).resolves.toBe(expectedStorage)
  })

  it('refreshes on app foreground even while config is fresh', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    respond(false)
    await import('@/lib/query-client')
    const listener = vi.mocked(AppState.addEventListener).mock.calls.at(-1)![1]
    void act(() => { listener('background'); listener('active') })
    await waitFor(() => expect(result.current.enabled).toBe(false))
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
    void act(() => { setAccountId('account-b') })
    expect(result.current.enabled).toBe(false)
    await waitFor(() => expect(configState()?.status).toBe('error'))
    void act(() => { setAccountId('account-a') })
    expect(result.current.enabled).toBe(false)
    await waitFor(() => expect(configState()?.status).toBe('error'))
  })

  it('clears on sign-out and refreshes immediately after sign-in', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => { expect(result.current.enabled).toBe(true); expect(configState()?.status).toBe('success') })
    void act(() => { setAccountId(null) })
    expect(result.current.enabled).toBe(false)
    expect(configCache.getSnapshot().config).toBeUndefined()
    respond(false)
    void act(() => { setAccountId('account-b') })
    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.enabled).toBe(false)
  })

  it('discards a late response from the previous account', async () => {
    let finish!: (response: unknown) => void
    mocks.fetch.mockReturnValueOnce(new Promise<unknown>((resolve) => { finish = resolve }))
    const { result } = mount()
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalled())
    mocks.fetch.mockRejectedValue(new Error('offline'))
    void act(() => { setAccountId('account-b') })
    await act(() => { finish(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } })) })
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(false)
  })

  it('parses limits, settings, minVersion and an old API response without features', async () => {
    const { features: _features, ...response } = createMockConfigResponse(undefined, { MaxHabitDepth: '8' })
    mocks.fetch.mockResolvedValue({ ...response, minVersion: '2.3.4' })
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.config.limits.maxHabitDepth).toBe(8)
    expect(result.current.config.settings).toEqual(response.settings)
    expect(result.current.config.minVersion).toBe('2.3.4')
    expect(result.current.enabled).toBe(false)
  })

  it('restores the same account from SecureStore while launch refresh is pending', async () => {
    const config = appConfigSchema.parse(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } }))
    await SecureStore.setItemAsync('account_config', JSON.stringify({ accountId: 'account-a', config }))
    mocks.fetch.mockReturnValue(new Promise(() => {}))
    const { result } = mount()
    await waitFor(() => expect(result.current.enabled).toBe(true))
    expect(result.current.isFetching).toBe(true)
  })

  it.each([0, 1])('restores persisted flags on a disconnected cold start and refreshes on reconnect with %s retries', async (retry) => {
    const config = appConfigSchema.parse(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } }))
    await SecureStore.setItemAsync('account_config', JSON.stringify({ accountId: 'account-a', config }))
    queryClient.setDefaultOptions({ queries: { retry, retryDelay: 0 } })
    mocks.fetch.mockRejectedValue(new Error('offline'))
    onlineManager.setOnline(false)

    const { result } = mount()

    await waitFor(() => expect(result.current.enabled).toBe(true))
    await waitFor(() => expect(retry ? configState()?.fetchStatus : configState()?.status).toBe(retry ? 'paused' : 'error'))
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(result.current.enabled).toBe(true)

    respond(false)
    void act(() => { onlineManager.setOnline(true) })

    await waitFor(() => expect(configState()?.status).toBe('success'))
    expect(result.current.enabled).toBe(false)
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
  })

  it('retains a persisted last good value after a failed launch refresh', async () => {
    const config = appConfigSchema.parse(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } }))
    await SecureStore.setItemAsync('account_config', JSON.stringify({ accountId: 'account-a', config }))
    mocks.fetch.mockRejectedValue(new Error('offline'))
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(true)
  })

  it('rejects a persisted value owned by another account', async () => {
    const config = appConfigSchema.parse(createMockConfigResponse({ offline_mode: { enabled: true, planRequirement: null } }))
    await SecureStore.setItemAsync('account_config', JSON.stringify({ accountId: 'account-b', config }))
    mocks.fetch.mockRejectedValue(new Error('offline'))
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('error'))
    expect(result.current.enabled).toBe(false)
    await expect(SecureStore.getItemAsync('account_config')).resolves.toBeNull()
  })

  it('stores parsed config and deletes it on sign-out', async () => {
    respond(true)
    const { result } = mount()
    await waitFor(() => expect(configState()?.status).toBe('success'))
    const persisted = await SecureStore.getItemAsync('account_config')
    expect(JSON.parse(persisted!)).toEqual({ accountId: 'account-a', config: result.current.resolvedConfig })
    void act(() => { setAccountId(null) })
    await waitFor(async () => expect(await SecureStore.getItemAsync('account_config')).toBeNull())
    expect(result.current.enabled).toBe(false)
  })

})
