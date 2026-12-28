import { syncChangesV2ResponseSchema } from '@orbit/shared/types/sync'
import reminderWire from '@orbit/shared/test-support/fixtures/habit-reminder-wire.json'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { z } from 'zod'


const mockLogout = vi.fn()
const mockConfirmSessionRefreshFailure = vi.fn()
const mockRecoverSessionRefreshFailure = vi.fn()
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: {
    getState: () => ({
      logout: mockLogout,
      confirmSessionRefreshFailure: mockConfirmSessionRefreshFailure,
      recoverSessionRefreshFailure: mockRecoverSessionRefreshFailure,
    }),
  },
}))

const mockMarkUpgradeRequired = vi.fn()
vi.mock('@/stores/version-gate-store', () => ({
  useVersionGateStore: {
    getState: () => ({
      markUpgradeRequired: mockMarkUpgradeRequired,
    }),
  },
}))

vi.mock('@orbit/shared/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@orbit/shared/utils')>()
  return {
    ...actual,
    buildClientTimeZoneHeaders: vi.fn(() => ({
      'X-Orbit-Time-Zone': 'America/Sao_Paulo',
    })),
    extractBackendErrorCode: vi.fn(
      (err: { data?: { code?: string; errorCode?: string } }) =>
        err.data?.code ?? err.data?.errorCode ?? undefined,
    ),
  }
})

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const originalLocation = globalThis.location

import { apiFetch, fetchJson, ApiError, fetchWithUpgradeGuidance } from '@/lib/api-fetch'
import { useAppToastStore } from '@/stores/app-toast-store'
const toastError = vi.fn()

describe('apiFetch', () => {
  it.each(['/api/habits', 'https://api.example.test/api/events?ticket=stream-ticket'])(
    'pins API v2 for %s and preserves request headers', async (url) => {
      mockFetch.mockResolvedValue(Response.json({ accepted: true }))
      const response = await fetchWithUpgradeGuidance(url, {
        headers: { 'api-version': '1.0', 'Last-Event-ID': 'epoch.1' },
      })
      expect(await response.json()).toEqual({ accepted: true })
      const headers = new Headers(mockFetch.mock.calls[0]?.[1]?.headers)
      expect(headers.get('api-version')).toBe('2.0')
      expect(headers.get('Last-Event-ID')).toBe('epoch.1')
    },
  )

  it.each([false, true])('normalizes serialized sync clocks with relative reminders omitted: %s', async (scheduledOnly) => {
    const response = structuredClone(reminderWire.SyncChangesV2Response)
    if (scheduledOnly) response.habits.updated[0]!.relativeReminders = []
    mockFetch.mockResolvedValue(Response.json(response))
    const parsed = await fetchJson('/api/test', syncChangesV2ResponseSchema)
    expect(parsed.habits.updated[0]?.scheduledReminders.map((reminder) => reminder.when)).toEqual(['same_day', 'day_before'])
    expect(parsed.habits.updated[0]?.relativeReminders?.map((reminder) => reminder.when)).toEqual(scheduledOnly ? [] : ['same_day', 'day_before'])
  })

  it('wakes the public API once per minute for starting refusals without publishing an error', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(0)
    vi.stubEnv('NEXT_PUBLIC_EVENT_API_BASE', 'https://api-staging.useorbit.org/')
    const wake = vi.fn(async (_input: string, _init?: RequestInit) => new Response(null))
    mockFetch.mockImplementation((input: string, init?: RequestInit) => init?.mode === 'no-cors'
      ? wake(input, init)
      : Promise.resolve(Response.json({ error: 'Upstream service is starting', errorCode: 'UPSTREAM_STARTING' }, { status: 503, headers: { 'Retry-After': '5' } })))
    try {
      for (let count = 0; count < 3; count++) {
        await expect(apiFetch('/api/habits')).rejects.toMatchObject({ status: 503, retryAfter: '5' })
      }
      expect(wake).toHaveBeenCalledOnce()
      expect(wake).toHaveBeenCalledWith('https://api-staging.useorbit.org/health', { mode: 'no-cors', cache: 'no-store' })
      vi.advanceTimersByTime(59_999)
      await expect(apiFetch('/api/habits')).rejects.toMatchObject({ status: 503 })
      expect(wake).toHaveBeenCalledOnce()
      vi.advanceTimersByTime(1)
      await expect(apiFetch('/api/habits')).rejects.toMatchObject({ status: 503 })
      expect(wake).toHaveBeenCalledTimes(2)
      expect(toastError).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
      vi.useRealTimers()
    }
  })

  it.each([
    { status: 429, errorCode: 'RATE_LIMITED' },
    { status: 503, errorCode: 'INTERNAL_SERVER_ERROR' },
    { status: 500, errorCode: 'UPSTREAM_STARTING' },
  ])('does not wake the API for $status/$errorCode', async ({ status, errorCode }) => {
    mockFetch.mockImplementation(async () => Response.json({ error: 'Unavailable', errorCode }, { status }))
    const response = await fetchWithUpgradeGuidance('/api/habits')
    expect(response.status).toBe(status)
    expect(mockFetch).toHaveBeenCalledOnce()
  })

  beforeEach(() => {
    mockFetch.mockReset()
    mockLogout.mockReset()
    mockConfirmSessionRefreshFailure.mockReset()
    mockRecoverSessionRefreshFailure.mockReset()
    mockMarkUpgradeRequired.mockReset()
    toastError.mockReset()
    useAppToastStore.setState({ showError: toastError, currentToast: null, queue: [] })
  })

  afterEach(() => {
    if (globalThis.location !== originalLocation) {
      Object.defineProperty(globalThis, 'location', {
        value: originalLocation,
        writable: true,
        configurable: true,
      })
    }
  })

  it('returns parsed JSON on success', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: '1', name: 'Test' }),
    })

    const result = await apiFetch<{ id: string; name: string }>('/api/test')
    expect(result).toEqual({ id: '1', name: 'Test' })
  })

  it('returns null on a 204, and refuses it when the schema needs a body', async () => {
    mockFetch.mockImplementation(async () => new Response(null, { status: 204 }))
    const schema = z.object({ id: z.string() })

    await expect(apiFetch('/api/test', undefined, schema.nullable())).resolves.toBeNull()
    await expect(apiFetch('/api/test', undefined, schema)).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE_SCHEMA' })
  })

  it('passes request options to fetch', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({}),
    })

    await apiFetch('/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: true }),
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, options] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/test')
    expect(options.method).toBe('POST')
    expect(options.body).toBe('{"data":true}')
    expect(options.headers).toBeInstanceOf(Headers)
    const headers = options.headers as Headers
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('X-Orbit-Time-Zone')).toBe('America/Sao_Paulo')
  })

  it('shows the failed-refresh state on 401 without logging out or showing a toast', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers({ 'x-orbit-session-refresh': 'failed' }),
      json: () => Promise.resolve({ error: 'Unauthorized' }),
    })

    await expect(apiFetch('/api/test')).rejects.toThrow(ApiError)
    expect(mockConfirmSessionRefreshFailure).toHaveBeenCalledTimes(1)
    expect(mockLogout).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('shows the failed-refresh state when a public endpoint still succeeds', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'x-orbit-session-refresh': 'failed' }),
      json: () => Promise.resolve({ plans: [] }),
    })

    await expect(apiFetch('/api/subscriptions/plans')).resolves.toEqual({ plans: [] })
    expect(mockConfirmSessionRefreshFailure).toHaveBeenCalledTimes(1)
    expect(mockLogout).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('throws ApiError with status 401', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 401,
      json: () => Promise.resolve({ error: 'Token expired' }),
    })

    try {
      await apiFetch('/api/test')
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError)
      expect((err as ApiError).status).toBe(401)
      expect((err as ApiError).message).toBe('Unauthorized')
    }
    expect(mockConfirmSessionRefreshFailure).not.toHaveBeenCalled()
  })

  it('redirects to /upgrade on a 403 PAY_GATE without toast', async () => {
    const mockHref = { href: '' }
    Object.defineProperty(globalThis, 'location', {
      value: mockHref,
      writable: true,
      configurable: true,
    })

    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 403,
      json: () => Promise.resolve({ error: 'Upgrade required', code: 'PAY_GATE' }),
    })

    await expect(apiFetch('/api/test')).rejects.toThrow(ApiError)
    expect(mockHref.href).toBe('/upgrade')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('does not redirect again when already on /upgrade', async () => {
    const locationOnUpgrade = {
      href: 'https://app.useorbit.org/upgrade',
      pathname: '/upgrade',
    }
    Object.defineProperty(globalThis, 'location', {
      value: locationOnUpgrade,
      writable: true,
      configurable: true,
    })

    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 403,
      json: () => Promise.resolve({ error: 'Upgrade required', code: 'PAY_GATE' }),
    })

    await expect(apiFetch('/api/test')).rejects.toThrow(ApiError)
    expect(locationOnUpgrade.href).toBe('https://app.useorbit.org/upgrade')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('returns a pay-gate error without redirecting when the caller handles it', async () => {
    const locationOnProgress = {
      href: 'https://app.useorbit.org/progress',
      pathname: '/progress',
    }
    Object.defineProperty(globalThis, 'location', {
      value: locationOnProgress,
      writable: true,
      configurable: true,
    })

    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 403,
      json: () => Promise.resolve({
        error: 'Gamification is a Pro feature. Upgrade to unlock!',
        errorCode: 'PAY_GATE',
      }),
    })

    await expect(apiFetch('/api/gamification/profile', undefined, undefined, {
      handlesPayGate: true,
    })).rejects.toThrow(ApiError)
    expect(locationOnProgress.href).toBe('https://app.useorbit.org/progress')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('surfaces the server habit ceiling to its owner without redirecting or publishing a toast', async () => {
    const currentLocation = { href: '', pathname: '/habits/new' }
    Object.defineProperty(globalThis, 'location', { value: currentLocation, writable: true, configurable: true })
    mockFetch.mockResolvedValue(Response.json({ error: 'Habit ceiling', errorCode: 'HABIT_LIMIT_REACHED' }, { status: 400 }))
    await expect(apiFetch('/api/habits', undefined, undefined, { handlesPayGate: true })).rejects.toMatchObject({ status: 400 })
    expect(currentLocation.href).toBe('')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('does not redirect on a non-PAY_GATE 403', async () => {
    const mockHref = { href: '', pathname: '/today' }
    Object.defineProperty(globalThis, 'location', {
      value: mockHref,
      writable: true,
      configurable: true,
    })

    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 403,
      json: () => Promise.resolve({ error: 'You do not own this habit', code: 'NO_PERMISSION' }),
    })

    await expect(apiFetch('/api/test')).rejects.toThrow(ApiError)
    expect(mockHref.href).toBe('')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('flags upgrade required on a 426 without toast', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 426,
      json: () =>
        Promise.resolve({
          error: 'Upgrade required',
          errorCode: 'UPGRADE_REQUIRED',
          upgradeRequired: true,
          minVersion: '1.5.0',
        }),
    })

    await expect(apiFetch('/api/test')).rejects.toThrow(ApiError)
    expect(mockMarkUpgradeRequired).toHaveBeenCalledWith('1.5.0')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('flags upgrade required on a 426 with a null minVersion when absent', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      headers: new Headers(),
      status: 426,
      json: () => Promise.resolve({ error: 'Upgrade required' }),
    })

    await expect(apiFetch('/api/test')).rejects.toThrow(ApiError)
    expect(mockMarkUpgradeRequired).toHaveBeenCalledWith(null)
  })

  it.each([
    { status: 400, body: JSON.stringify({ error: en.habits.form.titleRequired }) },
    { status: 404, body: JSON.stringify({ error: 'Habit not found' }) },
    { status: 409, body: JSON.stringify({ error: 'Already exists' }) },
    { status: 418, body: '{}' },
    { status: 500, body: JSON.stringify({ error: 'An unexpected error occurred.', errorCode: 'INTERNAL_SERVER_ERROR' }) },
    { status: 502, body: '<html>Bad gateway</html>' },
    { status: 503, body: '' },
  ])('only throws a refused read with status $status, because the screen that asked shows it', async ({ status, body }) => {
    mockFetch.mockResolvedValue(new Response(body, { status }))
    await expect(apiFetch('/api/test')).rejects.toMatchObject({ status })
    expect(toastError).not.toHaveBeenCalled()
  })

  it('keeps a background read 429 quiet and preserves Retry-After', async () => {
    mockFetch.mockResolvedValue(Response.json({ error: 'Rate limited', retryAfterUtc: new Date(Date.now() + 60_000).toISOString() }, { status: 429, headers: { 'Retry-After': '60' } }))
    await expect(apiFetch('/api/test')).rejects.toMatchObject({ status: 429, retryAfter: '60' })
    expect(toastError).not.toHaveBeenCalled()
  })

  it('validates and returns the parsed body when a schema is supplied', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'h-1', extra: 'stripped' }),
    })

    const result = await apiFetch('/api/habits/h-1', undefined, z.object({ id: z.string() }))
    expect(result).toEqual({ id: 'h-1' })
  })

  it('still passes when a valid response carries an additive unknown field', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 'h-1', serverAddedLater: { experiment: true } }),
    })

    const result = await apiFetch('/api/habits/h-1', undefined, z.object({ id: z.string() }))
    expect(result).toEqual({ id: 'h-1' })
  })

  it('rejects a contract mismatch with a typed 502 ApiClientError', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ id: 123 }),
    })

    await expect(
      apiFetch('/api/habits/h-1', undefined, z.object({ id: z.string() })),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 502,
      code: 'INVALID_RESPONSE_SCHEMA',
    })
    expect(toastError).not.toHaveBeenCalled()
  })
})

describe('fetchJson', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    toastError.mockReset()
    useAppToastStore.setState({ showError: toastError, currentToast: null, queue: [] })
  })

  it('forwards query cancellation without reporting a late not-found response', async () => {
    const controller = new AbortController()
    let finish!: (response: Response) => void
    mockFetch.mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve }))
    const request = fetchJson('/api/habits/h-1', undefined, undefined, controller.signal)
    const sent = mockFetch.mock.calls[0]?.[1]?.signal as AbortSignal
    expect(sent.aborted).toBe(false)
    controller.abort()
    expect(sent.aborted).toBe(true)
    finish(Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(toastError).not.toHaveBeenCalled()
  })

  it('delegates to apiFetch for GET requests', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ items: [1, 2, 3] }),
    })

    const result = await fetchJson<{ items: number[] }>('/api/items')
    expect(result).toEqual({ items: [1, 2, 3] })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, options] = mockFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/items')
    expect(options.headers).toBeInstanceOf(Headers)
    expect((options.headers as Headers).get('X-Orbit-Time-Zone')).toBe('America/Sao_Paulo')
  })
})

describe('ApiError', () => {
  it('has status and data properties', () => {
    const err = new ApiError(404, 'Not found', { detail: 'gone' })
    expect(err).toBeInstanceOf(Error)
    expect(err.status).toBe(404)
    expect(err.message).toBe('Not found')
    expect(err.data).toEqual({ detail: 'gone' })
  })
})
