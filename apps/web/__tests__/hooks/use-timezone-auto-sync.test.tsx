import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { gamificationKeys, habitKeys, profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined) }) }))

const TestRenderer = require('react-test-renderer')
const mocks = { state: { profile: null as unknown as Profile } }
let queryClient: QueryClient
let requests: { method: string; path: string; body: unknown }[] = []
let answer: () => Response | Promise<Response>

import { useTimezoneAutoSync } from '@/hooks/use-timezone-auto-sync'

let detectedTimeZone = 'UTC'

function Harness({ profile }: Readonly<{ profile: Profile | undefined }>) {
  useTimezoneAutoSync(profile)
  return null
}

async function renderHookHarness(profile: Profile | undefined) {
  if (profile) queryClient.setQueryData(profileKeys.detail(), profile)
  let renderer: ReturnType<typeof TestRenderer.create> = null

  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<QueryClientProvider client={queryClient}><Harness profile={profile} /></QueryClientProvider>)
    await Promise.resolve()
  })

  return renderer
}

describe('web useTimezoneAutoSync', () => {
  beforeEach(() => {
    detectedTimeZone = 'UTC'
    mocks.state.profile = createMockProfile()
    requests = []; answer = () => new Response(null, { status: 204 })
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(gamificationKeys.profile(), {}); queryClient.setQueryData(habitKeys.lists(), [])
    useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' }); useAppToastStore.setState({ currentToast: null, queue: [] })
    vi.stubGlobal('fetch', (u: string, i?: RequestInit) => { requests.push({ method: i?.method ?? 'GET', path: new URL(u, 'http://localhost').pathname, body: typeof i?.body === 'string' ? JSON.parse(i.body) : null }); return Promise.resolve(answer()) })

    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(
      () =>
        ({
          resolvedOptions: () => ({ timeZone: detectedTimeZone }),
        }) as Intl.DateTimeFormat,
    )
  })

  afterEach(() => { queryClient.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('sets the detected timezone when the account has none', async () => {
    mocks.state.profile = createMockProfile({ timeZone: null })
    detectedTimeZone = 'America/Sao_Paulo'
    const observer = new QueryObserver(queryClient, { queryKey: gamificationKeys.profile(), queryFn: () => fetch(API.gamification.profile).then(() => ({})), staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})

    const renderer = await renderHookHarness(mocks.state.profile)
    await vi.waitFor(() => expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('America/Sao_Paulo'))
    unsubscribe()

    expect(requests).toEqual([{ method: 'PUT', path: API.profile.timezone, body: { timeZone: 'America/Sao_Paulo' } }])
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(habitKeys.lists())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(false)

    await TestRenderer.act(async () => {
      renderer?.unmount()
    })
  })

  it('does not overwrite a saved timezone', async () => {
    mocks.state.profile = createMockProfile({ timeZone: 'Europe/London' })
    detectedTimeZone = 'America/New_York'

    const renderer = await renderHookHarness(mocks.state.profile)
    expect(requests).toEqual([])

    detectedTimeZone = 'Pacific/Kiritimati'
    await TestRenderer.act(async () => {
      globalThis.window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    })
    expect(requests).toEqual([])

    await TestRenderer.act(async () => {
      renderer?.unmount()
    })
  })

  it('preserves a saved timezone when the browser regains focus elsewhere', async () => {
    mocks.state.profile = createMockProfile({ timeZone: 'Europe/London' })
    detectedTimeZone = 'Europe/London'

    const renderer = await renderHookHarness(mocks.state.profile)
    expect(requests).toEqual([])

    detectedTimeZone = 'America/New_York'
    await TestRenderer.act(async () => {
      globalThis.window.dispatchEvent(new Event('focus'))
      await Promise.resolve()
    })

    expect(requests).toEqual([])
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBe('Europe/London')

    await TestRenderer.act(async () => {
      renderer?.unmount()
    })
  })

  it('drops in-flight writes after an account switch and reports a cookie mismatch', async () => {
    detectedTimeZone = 'America/Sao_Paulo'
    let finish!: (response: Response) => void
    answer = () => new Promise((resolve) => { finish = resolve })
    const renderer = await renderHookHarness(createMockProfile({ timeZone: null }))
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    useAuthStore.getState().setAuth({ userId: 'account-b', name: 'Blair', email: 'blair@example.com' })
    queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    await TestRenderer.act(async () => { finish(new Response(null, { status: 204 })); await Promise.resolve() })
    expect(queryClient.getQueryData<Profile>(profileKeys.detail())?.timeZone).toBeNull()
    expect(queryClient.getQueryState(gamificationKeys.profile())?.isInvalidated).toBe(false)
    await TestRenderer.act(async () => { globalThis.window.dispatchEvent(new Event('focus')) })
    await vi.waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message).toBe('errors.api.accountChanged'))
    expect(requests).toHaveLength(1)
    await TestRenderer.act(async () => { renderer?.unmount() })
  })
})
