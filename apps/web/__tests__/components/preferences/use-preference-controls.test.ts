import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { calendarKeys, profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import React from 'react'
import { usePreferenceControls } from '@/app/(app)/preferences/_components/use-preference-controls'
import { useProfileLanguageSync } from '@/hooks/use-profile-language-sync'
import { useCalendarEvents } from '@/hooks/use-calendar-events'
import { setAccountId } from '@/lib/account-scope'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { holdAccount } from '@/__tests__/support/account-change'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'

const mockFetch = vi.fn()
const cookieRef = vi.hoisted(() => ({ accountId: 'account-a' }))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken(cookieRef.accountId) } : undefined) }),
}))
vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))

const profile = createMockProfile({ hasProAccess: true, timeZone: 'UTC', uses24HourClock: true, themePreference: 'dark' })
const accountChangedToast = { message: 'errors.api.accountChanged', actionLabel: 'errorScreen.reload' }
const reloadMock = vi.fn()
const refreshMock = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', async (importOriginal) => ({
  ...await importOriginal<typeof import('next/navigation')>(),
  useRouter: () => ({ refresh: refreshMock }),
}))
const originalLocation = globalThis.location
let answerWrite: () => Promise<Response>
let calendarReads: Array<() => Promise<Response>>

function pathOf(url: unknown): string {
  return new URL(String(url), 'http://localhost').pathname
}

function writes() {
  return mockFetch.mock.calls.flatMap(([url, init]) => {
    const request = init as RequestInit | undefined
    return request?.method === 'PUT' ? [[pathOf(url), JSON.parse(request.body as string) as unknown]] : []
  })
}

function calendarRequests() {
  return mockFetch.mock.calls.filter(([url]) => pathOf(url) === API.calendar.events)
}

function toast() {
  return useAppToastStore.getState().currentToast?.toast
}

function deferredResponse() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function createClient() {
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  })
  queryClient.setQueryData(profileKeys.detail(), profile)
  return queryClient
}

function wrapperFor(queryClient: QueryClient) {
  return function QueryWrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

function renderControls() {
  return renderHook(() => {
    const controls = usePreferenceControls()
    useProfileLanguageSync(controls.profile?.language)
    return controls
  }, { wrapper: wrapperFor(createClient()) })
}

function calendarEvent(startDate: string) {
  return {
    id: 'meeting',
    title: 'Meeting',
    description: null,
    startDate,
    startTime: '00:30',
    endTime: '01:00',
    isRecurring: false,
    recurrenceRule: null,
    reminders: [],
  }
}

describe('usePreferenceControls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    document.cookie = 'i18n_locale=;max-age=0;path=/'
    cookieRef.accountId = 'account-a'
    answerWrite = () => Promise.resolve(new Response(null, { status: 204 }))
    calendarReads = []
    mockFetch.mockReset().mockImplementation((url: unknown, init?: RequestInit) => {
      if (init?.method === 'PUT') return answerWrite()
      if (pathOf(url) === API.calendar.events) return calendarReads.shift()!()
      return Promise.resolve(Response.json(profile))
    })
    vi.stubGlobal('fetch', mockFetch)
    holdAccount('account-a')
    setAccountId(null)
    useAppToastStore.getState().dismissAllToasts()
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { reload: reloadMock, href: 'http://localhost/', pathname: '/' },
    })
  })

  afterEach(() => {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: originalLocation,
    })
    vi.unstubAllGlobals()
  })

  it('clears the legacy time-format preference on mount', () => {
    localStorage.setItem('orbit_time_format', '24h')
    renderControls()
    expect(localStorage.getItem('orbit_time_format')).toBeNull()
  })

  it('persists the language and refreshes translations without reloading', async () => {
    const { result } = renderControls()

    act(() => { result.current.handleLanguageChange('pt-BR') })

    await waitFor(() => expect(refreshMock).toHaveBeenCalledOnce())
    expect(writes()).toEqual([[API.profile.language, { language: 'pt-BR' }]])
    expect(document.cookie).toContain('i18n_locale=pt-BR')
    expect(reloadMock).not.toHaveBeenCalled()
    expect(result.current.selectedLanguage).toBe('pt-BR')
  })

  it('keeps the language when the backend update fails', async () => {
    document.cookie = 'i18n_locale=en;path=/'
    answerWrite = () => Promise.resolve(Response.json({ error: 'offline' }, { status: 500 }))
    const { result } = renderControls()

    act(() => { result.current.handleLanguageChange('pt-BR') })

    await waitFor(() => expect(toast()?.message, 'the word says why it went back').toBeTruthy())
    expect(result.current.selectedLanguage).toBe('en')
    expect(document.cookie).toContain('i18n_locale=en')
    expect(refreshMock).not.toHaveBeenCalled()
    expect(reloadMock).not.toHaveBeenCalled()
  })

  it('keeps the next account locale after an account switch refusal', async () => {
    document.cookie = 'i18n_locale=en;path=/'
    const { result } = renderControls()

    act(() => {
      result.current.handleLanguageChange('pt-BR')
      cookieRef.accountId = 'account-b'
      holdAccount('account-b')
    })

    await waitFor(() => expect(toast()).toMatchObject(accountChangedToast))
    expect(writes()).toEqual([])
    expect(refreshMock).not.toHaveBeenCalled()
    expect(reloadMock).not.toHaveBeenCalled()
    expect(document.cookie).toContain('i18n_locale=en')
  })

  it('uses the locale cookie and refreshes without saving when unauthenticated', () => {
    useAuthStore.setState({ isAuthenticated: false })
    const { result } = renderControls()

    act(() => { result.current.handleLanguageChange('pt-BR') })

    expect(writes()).toEqual([])
    expect(document.cookie).toContain('i18n_locale=pt-BR')
    expect(refreshMock).toHaveBeenCalledOnce()
    expect(reloadMock).not.toHaveBeenCalled()
  })

  it('optimistically updates the week-start day', async () => {
    const { result } = renderControls()

    await act(async () => {
      await result.current.weekStartMutation.mutateAsync(1)
    })

    expect(writes()).toEqual([[API.profile.weekStartDay, { weekStartDay: 1 }]])
    await waitFor(() => expect(result.current.profile?.weekStartDay).toBe(1))
  })

  it('rolls the week-start day back on error', async () => {
    const write = deferredResponse()
    answerWrite = () => write.promise
    const { result } = renderControls()

    let change!: Promise<unknown>
    act(() => { change = result.current.weekStartMutation.mutateAsync(1) })
    await waitFor(() => expect(result.current.profile?.weekStartDay).toBe(1))
    await act(async () => {
      write.resolve(Response.json({ error: 'nope' }, { status: 500 }))
      await expect(change).rejects.toThrow('nope')
    })

    await waitFor(() => expect(result.current.profile?.weekStartDay).toBe(0))
    expect(toast()?.message, 'the word says why it went back').toBeTruthy()
  })

  it('writes and rolls back the profile clock choice', async () => {
    const { result } = renderControls()

    await act(async () => { await result.current.clockFormatMutation.mutateAsync(false) })
    await waitFor(() => expect(result.current.profile?.uses24HourClock).toBe(false))
    expect(writes()).toEqual([[API.profile.clockFormat, { uses24HourClock: false }]])

    const write = deferredResponse()
    answerWrite = () => write.promise
    let change!: Promise<unknown>
    act(() => { change = result.current.clockFormatMutation.mutateAsync(true) })
    await waitFor(() => expect(result.current.profile?.uses24HourClock).toBe(true))
    await act(async () => {
      write.resolve(Response.json({ error: 'offline' }, { status: 500 }))
      await expect(change).rejects.toThrow('offline')
    })

    await waitFor(() => expect(result.current.profile?.uses24HourClock).toBe(false))
  })

  it('writes the selected timezone and updates the profile optimistically', async () => {
    const { result } = renderControls()

    await act(async () => {
      await result.current.timeZoneMutation.mutateAsync('America/Sao_Paulo')
    })

    expect(writes()).toEqual([[API.profile.timezone, { timeZone: 'America/Sao_Paulo' }]])
    await waitFor(() => expect(result.current.profile?.timeZone).toBe('America/Sao_Paulo'))
  })

  it.each([
    ['week-start day', (controls: ReturnType<typeof usePreferenceControls>) => controls.weekStartMutation.mutateAsync(1)],
    ['clock format', (controls: ReturnType<typeof usePreferenceControls>) => controls.clockFormatMutation.mutateAsync(false)],
    ['timezone', (controls: ReturnType<typeof usePreferenceControls>) => controls.timeZoneMutation.mutateAsync('America/Sao_Paulo')],
  ])('refuses the %s write when the cookie belongs to another account', async (_name, write) => {
    cookieRef.accountId = 'account-b'
    const { result } = renderControls()

    await act(async () => {
      await expect(write(result.current)).rejects.toThrow('The signed in account changed before this request ran')
    })

    expect(writes()).toEqual([])
    expect(toast()).toMatchObject(accountChangedToast)
  })

  it('refetches every calendar event timezone after the timezone write settles', async () => {
    const events = (startDate: string) => () => Promise.resolve(Response.json([calendarEvent(startDate)]))
    const write = deferredResponse()
    const optimisticRead = deferredResponse()
    answerWrite = () => write.promise
    calendarReads = [events('2026-09-13'), () => optimisticRead.promise, events('2026-09-12')]
    const queryClient = createClient()
    const { result } = renderHook(
      () => {
        const controls = usePreferenceControls()
        return { controls, events: useCalendarEvents({ timeZone: controls.profile?.timeZone ?? null }) }
      },
      { wrapper: wrapperFor(queryClient) },
    )
    await waitFor(() => expect(result.current.events.data?.status).toBe('connected'))

    act(() => result.current.controls.timeZoneMutation.mutate('America/Los_Angeles'))
    await waitFor(() => expect(result.current.controls.profile?.timeZone).toBe('America/Los_Angeles'))
    await waitFor(() => expect(calendarRequests()).toHaveLength(2))

    write.resolve(new Response(null, { status: 204 }))

    await waitFor(() => expect(calendarRequests()).toHaveLength(3))
    await act(async () => {
      optimisticRead.resolve(Response.json([calendarEvent('2026-09-13')]))
    })
    await waitFor(() => expect(result.current.events.data).toEqual({
      status: 'connected',
      events: [calendarEvent('2026-09-12')],
    }))
    expect(
      queryClient.getQueryState([...calendarKeys.all, 'manual-fetch', 'UTC'])?.isInvalidated,
    ).toBe(true)
  })

  it('toggles and persists the show-general-on-today preference', () => {
    const { result } = renderControls()
    expect(result.current.showGeneralOnToday).toBe(false)
    act(() => result.current.toggleShowGeneral())
    expect(result.current.showGeneralOnToday).toBe(true)
    expect(localStorage.getItem('orbit_show_general_on_today:signed-out')).toBe('true')
  })

  it('shows the next account preference in a mounted panel', () => {
    setAccountId('account-a')
    localStorage.setItem('orbit_show_general_on_today:account-a', 'true')
    const { result } = renderControls()
    expect(result.current.showGeneralOnToday).toBe(true)

    act(() => setAccountId('account-b'))
    expect(result.current.showGeneralOnToday).toBe(false)
  })
})
