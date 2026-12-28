import { API_BASE } from '@/lib/api-base'
import { syncChangesV2ResponseSchema } from '@orbit/shared/types/sync'
import reminderWire from '@orbit/shared/test-support/fixtures/habit-reminder-wire.json'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import { useThrottleStore } from '@/stores/throttle-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { proactiveItemSchema } from '@orbit/shared/types'
import { proactiveApiResponses } from '@orbit/shared/__tests__/factories'

import { apiClient, apiClientWithAuthorizingToken } from '@/lib/api-client'
import { API } from '@orbit/shared/api'
import { setPendingIdempotencyKey } from '@/lib/idempotency-key'
import { setAccountEventOrigin } from '@orbit/shared/query'

function headersWithRequestId(requestId: string) {
  return {
    get: (name: string) => (name === 'x-orbit-request-id' ? requestId : null),
  }
}

const {
  authStateMock,
  getTokenMock,
  clearAllTokensMock,
  fetchMock,
  refreshSessionMock,
  clearSessionAndResetAuthMock,
  getSessionGenerationMock,
  isAuthTransitionInFlightMock,
  buildAppVersionHeadersMock,
  markUpgradeRequiredMock,
  routerReplaceMock,
} = vi.hoisted(() => ({
  authStateMock: { sessionPhase: 'signed-out', isAuthenticated: false },
  getTokenMock: vi.fn(),
  clearAllTokensMock: vi.fn(),
  fetchMock: vi.fn(),
  refreshSessionMock: vi.fn(),
  clearSessionAndResetAuthMock: vi.fn(),
  getSessionGenerationMock: vi.fn(() => ({ epoch: 7, credentialVersion: 0 })),
  isAuthTransitionInFlightMock: vi.fn(() => false),
  buildAppVersionHeadersMock: vi.fn(() => ({ 'X-App-Version': '1.1.4' })),
  markUpgradeRequiredMock: vi.fn(),
  routerReplaceMock: vi.fn(),
}))

vi.mock('@/lib/secure-store', () => ({
  getToken: getTokenMock,
  clearAllTokens: clearAllTokensMock,
}))

vi.mock('@/lib/app-version', () => ({
  buildAppVersionHeaders: buildAppVersionHeadersMock,
}))

vi.mock('@/stores/version-gate-store', () => ({
  markUpgradeRequired: markUpgradeRequiredMock,
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: { getState: () => authStateMock },
  refreshSession: refreshSessionMock,
  clearSessionAndResetAuth: clearSessionAndResetAuthMock,
  getSessionGeneration: getSessionGenerationMock,
  isAuthTransitionInFlight: isAuthTransitionInFlightMock,
}))

vi.mock('expo-router', () => ({
  router: { replace: routerReplaceMock },
}))

vi.stubGlobal('fetch', fetchMock)

describe('mobile apiClient', () => {
  it.each([502, 503, 504].flatMap(status => [API.habits.bulkLog, API.habits.bulkSkip].map(endpoint => ({ status, endpoint }))))('retries a keyed $endpoint write once after $status with the same payload and key', async ({ status, endpoint }) => {
    getTokenMock.mockResolvedValue('token')
    fetchMock.mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(Response.json({ results: [] }))
    await apiClient(endpoint, { method: 'POST', body: '{"items":[]}', idempotencyKey: 'bulk-action' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // WHY: each send has its own time limit, so only its signal differs, https://github.com/orbit-habits/orbit-tickets/issues/3167
    const requests = fetchMock.mock.calls.map(call => ({ ...call[1], signal: undefined }))
    expect(requests[0]).toEqual(requests[1])
    expect(requests[0].headers['Idempotency-Key']).toBe('bulk-action')
  })

  it('does not retry a keyed POST without confirmed idempotency', async () => {
    getTokenMock.mockResolvedValue('token')
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 502 })))
    await expect(apiClient(API.habits.duplicate('00000000-0000-4000-8000-000000000001'), { method: 'POST', body: 'null', idempotencyKey: 'duplicate-action' })).rejects.toMatchObject({ status: 502 })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each([502, 503, 504])('leaves an unkeyed write after %i for its caller to resolve', async status => {
    getTokenMock.mockResolvedValue('token')
    fetchMock.mockResolvedValueOnce(new Response(null, { status }))
    await expect(apiClient(API.habits.bulkLog, { method: 'POST', body: '{"items":[]}' })).rejects.toMatchObject({ status })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each(proactiveApiResponses)('accepts serialized $trigger facts from the current-item endpoint', async (response) => {
    getTokenMock.mockResolvedValue('test-token')
    fetchMock.mockResolvedValue(Response.json(response))
    await expect(apiClient(API.proactive.current, {}, proactiveItemSchema)).resolves.toEqual(response)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('preserves null facts and the no-current-item response', async () => {
    getTokenMock.mockResolvedValue('test-token')
    const response = { ...proactiveApiResponses[0], facts: null }
    fetchMock.mockResolvedValueOnce(Response.json(response))
    await expect(apiClient(API.proactive.current, {}, proactiveItemSchema)).resolves.toEqual(response)
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(apiClient(API.proactive.current, {}, proactiveItemSchema)).resolves.toBeUndefined()
  })

  it.each([1, true, {}, null])('rejects malformed proactive facts trigger %j', async (trigger) => {
    getTokenMock.mockResolvedValue('test-token')
    const response = proactiveApiResponses[0]!
    fetchMock.mockResolvedValue(Response.json({ ...response, facts: { ...response.facts, trigger } }))
    await expect(apiClient(API.proactive.current, {}, proactiveItemSchema)).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE_SCHEMA' })
  })

  it('does not show a throttle toast for an empty retrospective on repeated requests', async () => {
    getTokenMock.mockResolvedValue('token')
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      error: 'No habits found for this period.',
      errorCode: 'NO_HABITS_FOR_PERIOD',
    }), { status: 400 }))
    useThrottleStore.getState().clear()

    await expect(apiClient('/api/habits/retrospective?period=month&language=en')).rejects.toMatchObject({ status: 400 })
    await expect(apiClient('/api/habits/retrospective?period=month&language=en')).rejects.toMatchObject({ status: 400 })
    expect(useThrottleStore.getState().error).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('preserves Retry-After on a read without opening the throttle screen', async () => {
    getTokenMock.mockResolvedValue('token')
    useThrottleStore.getState().clear()
    fetchMock.mockResolvedValue(Response.json({ error: 'Rate limited', retryAfterUtc: new Date(Date.now() + 60_000).toISOString() }, { status: 429, headers: { 'Retry-After': '60' } }))
    await expect(apiClient('/api/habits')).rejects.toMatchObject({ status: 429, retryAfter: '60' })
    expect(useThrottleStore.getState().error).toBeNull()
  })

  it('opens the countdown for a refused request without retrying its write', async () => {
    getTokenMock.mockResolvedValue('token')
    const payload = { error: 'Too many requests', requestId: 'real-reference', limit: 10, count: 11, retryAfterUtc: '2026-09-06T00:00:42.000Z' }
    fetchMock.mockResolvedValue(new Response(JSON.stringify(payload), { status: 429 }))
    await expect(apiClient('/api/habits', { method: 'POST' })).rejects.toMatchObject({ status: 429 })
    expect(useThrottleStore.getState().error).toMatchObject({ status: 429, data: payload })
    expect(fetchMock).toHaveBeenCalledOnce()
    useThrottleStore.getState().clear()
  })

  beforeEach(() => {
    authStateMock.sessionPhase = 'signed-out'
    authStateMock.isAuthenticated = false
    setAccountEventOrigin(null)
    getTokenMock.mockReset()
    clearAllTokensMock.mockReset()
    fetchMock.mockReset()
    refreshSessionMock.mockReset()
    clearSessionAndResetAuthMock.mockReset()
    clearSessionAndResetAuthMock.mockResolvedValue(true)
    getSessionGenerationMock.mockReset()
    getSessionGenerationMock.mockReturnValue({ epoch: 7, credentialVersion: 0 })
    isAuthTransitionInFlightMock.mockReset()
    isAuthTransitionInFlightMock.mockReturnValue(false)
    markUpgradeRequiredMock.mockReset()
    routerReplaceMock.mockReset()
    buildAppVersionHeadersMock.mockReset()
    buildAppVersionHeadersMock.mockReturnValue({ 'X-App-Version': '1.1.4' })
  })

  it.each([
    [API.habits.create, 'POST'], [API.habits.update('habit'), 'PUT'],
    [API.habits.bulk, 'POST'], [API.habits.subHabits('parent'), 'POST'],
  ])('keeps canonical reminder bytes on %s %s and decodes readback', async (endpoint, method) => {
    getTokenMock.mockResolvedValue('token')
    const parsed = habitDetailSchema.parse(reminderWire.HabitDetailResponse)
    const request = { title: 'Reminder', reminderEnabled: false,
      scheduledReminders: parsed.scheduledReminders, relativeReminders: parsed.relativeReminders }
    const payload = endpoint === API.habits.bulk ? { habits: [{ ...request, subHabits: [request] }] } : request
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json(reminderWire.HabitDetailResponse))
    const bytes = JSON.stringify(payload)
    await apiClient(endpoint, { method, body: bytes })
    await expect(apiClient(API.habits.get('habit'), undefined, habitDetailSchema)).resolves.toMatchObject({
      scheduledReminders: request.scheduledReminders, relativeReminders: request.relativeReminders,
    })
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method, body: bytes })
    expect(bytes).toContain('"same_day"')
    expect(bytes).toContain('"day_before"')
    expect(bytes).not.toContain('SameDay')
    expect(bytes).not.toContain('DayBefore')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([false, true])('normalizes serialized sync clocks with relative reminders omitted: %s', async (scheduledOnly) => {
    getTokenMock.mockResolvedValue('token')
    const response = structuredClone(reminderWire.SyncChangesV2Response)
    if (scheduledOnly) response.habits.updated[0]!.relativeReminders = []
    fetchMock.mockResolvedValue(Response.json(response))
    const parsed = await apiClient('/api/test', undefined, syncChangesV2ResponseSchema)
    expect(parsed.habits.updated[0]?.scheduledReminders.map((reminder) => reminder.when)).toEqual(['same_day', 'day_before'])
    expect(parsed.habits.updated[0]?.relativeReminders?.map((reminder) => reminder.when)).toEqual(scheduledOnly ? [] : ['same_day', 'day_before'])
  })

  it('exposes onboarding response headers without passing its callback to fetch', async () => {
    fetchMock.mockResolvedValue(Response.json({ challenge: 'challenge', expiresAtUtc: '2099-01-01T00:00:00Z' }, { headers: { 'X-Orbit-Install-Id': 'rotated-install' } }))
    const observe = vi.fn()
    await apiClient('/api/onboarding/challenge', { method: 'POST', silent: true, onResponseHeaders: observe })
    expect(observe).toHaveBeenCalledOnce()
    expect((observe.mock.calls[0]![0] as Headers).get('X-Orbit-Install-Id')).toBe('rotated-install')
    expect(fetchMock.mock.calls[0]![1]).not.toHaveProperty('onResponseHeaders')
  })

  it('adds auth and JSON headers for standard requests', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ ok: true })),
    })

    await expect(apiClient('/api/test', { method: 'POST', body: '{"a":1}' })).resolves.toEqual({ ok: true })

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE}/api/test`,
      expect.objectContaining({
        method: 'POST',
        body: '{"a":1}',
        headers: expect.objectContaining({
          Authorization: 'Bearer token-123',
          'Content-Type': 'application/json',
          'X-Orbit-Time-Zone': expect.any(String),
          'X-App-Version': '1.1.4',
        }),
      }),
    )
  })

  it('does not post an old account reset when token loading finishes after replacement', async () => {
    let finishToken!: (value: string) => void
    fetchMock.mockResolvedValue({ ok: true, status: 204, headers: { get: () => null } })
    let current = true
    getTokenMock.mockImplementationOnce(() => new Promise((resolve) => {
      finishToken = resolve
    }))
    const pending = apiClient(API.profile.reset, {
      method: 'POST',
      isCurrent: () => current,
    })

    await vi.waitFor(() => expect(getTokenMock).toHaveBeenCalledTimes(1))
    current = false
    finishToken('next-account-token')
    await expect(pending).rejects.toThrow('Account changed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the live connection id with mutations', async () => {
    setAccountEventOrigin('mobile-connection')
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({ ok: true, status: 204 })

    await apiClient('/api/habits/h-1', { method: 'DELETE' })

    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      headers: expect.objectContaining({ 'X-Orbit-Event-Origin': 'mobile-connection' }),
    }))
  })

  it('flags upgrade required and throws on a 426 without retrying', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: false,
      status: 426,
      json: () =>
        Promise.resolve({
          error: 'Upgrade required',
          errorCode: 'UPGRADE_REQUIRED',
          upgradeRequired: true,
          minVersion: '1.5.0',
        }),
    })

    await expect(apiClient('/secure')).rejects.toThrow('Upgrade required')

    expect(markUpgradeRequiredMock).toHaveBeenCalledWith('1.5.0')
    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not force JSON headers for FormData bodies', async () => {
    getTokenMock.mockResolvedValue(null)
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ uploaded: true })),
    })

    const body = new FormData()
    body.append('file', 'content')

    await apiClient('/upload', { method: 'POST', body })

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE}/upload`,
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Orbit-Time-Zone': expect.any(String),
        }),
      }),
    )
  })

  it('surfaces an anonymous config 401 without session recovery or navigation', async () => {
    getTokenMock.mockResolvedValue(null)
    refreshSessionMock.mockResolvedValue({ status: 'unauthorized' })
    fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 401 })))

    await expect(apiClient(API.config.get)).rejects.toMatchObject({ status: 401 })

    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('preserves the anonymous 401 payload and request id for the caller', async () => {
    getTokenMock.mockResolvedValue(null)
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Invalid verification code' }), {
      status: 401, headers: { 'x-orbit-request-id': 'invalid-code-request' },
    }))

    await expect(apiClient(API.auth.verifyCode, { method: 'POST' })).rejects.toMatchObject({
      status: 401, message: 'Invalid verification code',
      data: { error: 'Invalid verification code', requestId: 'invalid-code-request' },
    })

    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('does not tear down an anonymous caller of the refresh endpoint', async () => {
    getTokenMock.mockResolvedValue(null)
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))

    await expect(apiClient(API.auth.refresh)).rejects.toMatchObject({ status: 401 })

    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('delegates rejection teardown to the refresh store when a signed in token disappears', async () => {
    authStateMock.sessionPhase = 'signed-in'
    authStateMock.isAuthenticated = true
    getTokenMock.mockResolvedValue(null)
    refreshSessionMock.mockResolvedValue({ status: 'unauthorized' })
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))

    await expect(apiClient(API.config.get)).rejects.toMatchObject({ status: 401 })

    expect(refreshSessionMock).toHaveBeenCalledOnce()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('retries an anonymous request with a token published while the request was in flight', async () => {
    getTokenMock.mockResolvedValueOnce(null).mockResolvedValue('new-token')
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })))

    await expect(apiClient(API.config.get)).resolves.toEqual({ ok: true })

    expect(fetchMock).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer new-token' }),
    }))
    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('retries once after a 401 when refresh succeeds', async () => {
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'refreshed', token: 'token-456' })
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ ok: true })),
      })

    await expect(apiClient('/secure')).resolves.toEqual({ ok: true })

    expect(refreshSessionMock).toHaveBeenCalledWith()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${API_BASE}/secure`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer token-456',
        }),
      }),
    )
  })

  it('retries with the newest stored token after a mid-flight rotation instead of clearing the session', async () => {
    getTokenMock
      .mockResolvedValueOnce('stale-token')
      .mockResolvedValue('fresh-token')
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ ok: true })),
      })

    await expect(apiClient('/secure')).resolves.toEqual({ ok: true })

    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${API_BASE}/secure`,
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer fresh-token',
        }),
      }),
    )
  })

  it('reports the refreshed token as the one that authorized the body', async () => {
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'refreshed', token: 'token-456' })
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ ok: true })),
      })

    await expect(apiClientWithAuthorizingToken('/secure')).resolves.toEqual({
      data: { ok: true },
      authorizingToken: 'token-456',
    })
  })

  it('reports the rotated stored token, not the one the caller started with', async () => {
    getTokenMock.mockResolvedValueOnce('stale-token').mockResolvedValue('fresh-token')
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ ok: true })),
      })

    await expect(apiClientWithAuthorizingToken('/secure')).resolves.toEqual({
      data: { ok: true },
      authorizingToken: 'fresh-token',
    })
  })

  it('reports the request token when no retry was needed', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ ok: true })),
    })

    await expect(apiClientWithAuthorizingToken('/secure')).resolves.toEqual({
      data: { ok: true },
      authorizingToken: 'token-123',
    })
  })

  it('delegates rejection teardown to the refresh store', async () => {
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'unauthorized' })
    fetchMock.mockResolvedValue({ ok: false, status: 401 })

    await expect(apiClient('/secure')).rejects.toThrow('Unauthorized')

    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('clears the session and redirects when the retried request still 401s after a refresh', async () => {
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'refreshed', token: 'token-456' })
    fetchMock.mockResolvedValue({ ok: false, status: 401 })

    await expect(apiClient('/secure')).rejects.toThrow('Unauthorized')

    expect(clearSessionAndResetAuthMock).toHaveBeenCalledTimes(1)
    expect(routerReplaceMock).toHaveBeenCalledWith('/login')
  })

  it('keeps credentials published after a retried request started', async () => {
    const session = {
      accessToken: 'token-123',
      refreshToken: 'refresh-123',
      phase: 'signed-in',
      epoch: 7,
      credentialVersion: 0,
    }
    let releaseRetry!: (response: Response) => void
    let refreshCount = 0

    getTokenMock.mockImplementation(() => Promise.resolve(session.accessToken))
    getSessionGenerationMock.mockImplementation(() => ({
      epoch: session.epoch,
      credentialVersion: session.credentialVersion,
    }))
    refreshSessionMock.mockImplementation(() => {
      refreshCount += 1
      session.accessToken = `token-${refreshCount}`
      session.refreshToken = `refresh-${refreshCount}`
      session.credentialVersion += 1
      return Promise.resolve({ status: 'refreshed', token: session.accessToken })
    })
    clearSessionAndResetAuthMock.mockImplementation(
      (observation: { epoch: number; credentialVersion: number }) => {
        if (
          observation.epoch !== session.epoch
          || observation.credentialVersion !== session.credentialVersion
        ) {
          return Promise.resolve(false)
        }
        session.accessToken = ''
        session.refreshToken = ''
        session.phase = 'signed-out'
        return Promise.resolve(true)
      },
    )
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => { releaseRetry = resolve }),
      )

    const request = apiClient('/secure')
    await vi.waitFor(() => expect(releaseRetry).toBeTypeOf('function'))

    await refreshSessionMock()
    releaseRetry(new Response(null, { status: 401 }))
    await expect(request).rejects.toThrow('Unauthorized')

    expect(session).toMatchObject({
      accessToken: 'token-2',
      refreshToken: 'refresh-2',
      phase: 'signed-in',
      epoch: 7,
      credentialVersion: 2,
    })
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('does not clear the session on a 401 caused by a transient refresh network blip', async () => {
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'network-error' })
    fetchMock.mockResolvedValue({ ok: false, status: 401 })

    await expect(apiClient('/secure')).rejects.toThrow('Network request failed')

    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('does not clear or redirect when refresh is superseded', async () => {
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'superseded' })
    fetchMock.mockResolvedValue({ ok: false, status: 401 })

    await expect(apiClient('/secure')).rejects.toThrow('Unauthorized')

    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('preserves wrong-code refusal details while auth recovery is disabled', async () => {
    const refusal = { error: 'Invalid verification code', errorCode: 'INVALID_VERIFICATION_CODE' }
    getTokenMock.mockResolvedValue(null)
    fetchMock.mockResolvedValue(new Response(JSON.stringify(refusal), { status: 401 }))
    await expect(apiClient(API.auth.verifyCode, { method: 'POST', skipAuthRecovery: true })).rejects.toMatchObject({ status: 401, data: refusal })
    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
  })

  it('skips auth recovery for an anonymous logout revocation', async () => {
    getTokenMock.mockResolvedValue('replacement-token')
    refreshSessionMock.mockResolvedValue({ status: 'unauthorized' })
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }))

    await expect(apiClient(API.auth.logout, {
      method: 'POST',
      skipAuthRecovery: true,
    })).rejects.toThrow('Unauthorized')

    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('does not clear the session on a 401 while an auth transition is in flight', async () => {
    isAuthTransitionInFlightMock.mockReturnValue(true)
    getTokenMock.mockResolvedValue('token-123')
    refreshSessionMock.mockResolvedValue({ status: 'unauthorized' })
    fetchMock.mockResolvedValue({ ok: false, status: 401 })

    await expect(apiClient('/secure')).rejects.toThrow('Unauthorized')

    expect(clearSessionAndResetAuthMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

  it('prefers backend error payload text when available', async () => {
    getTokenMock.mockResolvedValue(null)
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ message: 'Validation failed' }),
    })

    await expect(apiClient('/broken')).rejects.toThrow('Validation failed')
  })

  it('attaches an explicit idempotency key as a header', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('{}'),
    })

    await apiClient('/api/habits', { method: 'POST', body: '{}', idempotencyKey: 'mutation-1' })

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE}/api/habits`,
      expect.objectContaining({
        headers: expect.objectContaining({ 'Idempotency-Key': 'mutation-1' }),
      }),
    )
  })

  it.each([undefined, 'explicit-key'])('consumes a pending idempotency key once with override %s and does not leak it to the next request', async idempotencyKey => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('{}'),
    })

    setPendingIdempotencyKey('mutation-2')
    await apiClient('/api/habits', { method: 'POST', body: '{}', idempotencyKey })
    await apiClient('/api/habits', { method: 'POST', body: '{}' })

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      `${API_BASE}/api/habits`,
      expect.objectContaining({
        headers: expect.objectContaining({ 'Idempotency-Key': idempotencyKey ?? 'mutation-2' }),
      }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${API_BASE}/api/habits`,
      expect.objectContaining({
        headers: expect.not.objectContaining({ 'Idempotency-Key': expect.anything() }),
      }),
    )
  })

  it('validates and returns the parsed body when a schema is supplied', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ id: 'h-1', extra: 'stripped' })),
    })

    const schema = z.object({ id: z.string() })

    await expect(apiClient('/api/habits/h-1', {}, schema)).resolves.toEqual({ id: 'h-1' })
  })

  it('rejects a malformed body with a typed 502 ApiClientError', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve(JSON.stringify({ id: 123 })),
    })

    const schema = z.object({ id: z.string() })

    await expect(apiClient('/api/habits/h-1', {}, schema)).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 502,
      code: 'INVALID_RESPONSE_SCHEMA',
    })
  })

  it('skips schema validation for empty (204) responses', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 204,
      text: () => Promise.resolve(''),
    })

    const schema = z.object({ id: z.string() })

    await expect(
      apiClient('/api/habits/h-1', { method: 'DELETE' }, schema),
    ).resolves.toBeUndefined()
  })

  it('attaches the response request id to an error payload body', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      headers: headersWithRequestId('req-abc'),
      json: () => Promise.resolve({ message: 'Validation failed' }),
    })

    await expect(apiClient('/broken')).rejects.toMatchObject({
      status: 400,
      data: { message: 'Validation failed', requestId: 'req-abc' },
    })
  })

  it('synthesizes a request-id-only payload when the error body cannot be parsed', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      headers: headersWithRequestId('req-500'),
      json: () => Promise.reject(new Error('not json')),
    })

    await expect(apiClient('/broken')).rejects.toMatchObject({
      status: 500,
      data: { requestId: 'req-500' },
    })
  })

  it('resolves undefined for a 200 response with an empty body', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('   '),
    })

    await expect(apiClient('/api/ping')).resolves.toBeUndefined()
  })

  it('clears the session without retrying when the refresh endpoint itself returns 401', async () => {
    getTokenMock.mockResolvedValue('token-123')
    fetchMock.mockResolvedValue({ ok: false, status: 401 })

    await expect(apiClient(API.auth.refresh)).rejects.toThrow('Unauthorized')

    expect(clearSessionAndResetAuthMock).toHaveBeenCalledWith({
      authority: 'observed-credential',
      epoch: 7,
      credentialVersion: 0,
    })
    expect(refreshSessionMock).not.toHaveBeenCalled()
  })
})


describe('selected request language', () => {
  it.each(['en', 'pt-BR'])('sends %s on signed-out auth requests', async (language) => {
    const { i18n } = await import('@/lib/i18n')
    await i18n.changeLanguage(language)
    getTokenMock.mockResolvedValue(null)
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }))
    await apiClient(API.auth.sendCode, { method: 'POST', body: '{}' })
    expect(new Headers(fetchMock.mock.calls.at(-1)?.[1].headers).get('Accept-Language')).toBe(language)
    await i18n.changeLanguage('en')
  })
  it('sends a token-only notification action once without reading or recovering account credentials', async () => {
    vi.clearAllMocks()
    getTokenMock.mockResolvedValue('account-token')
    fetchMock.mockResolvedValue(Response.json({ error: 'Expired' }, { status: 401 }))
    await expect(apiClient('/api/reminders/done', { method: 'POST', anonymous: true, silent: true, body: JSON.stringify({ token: 'one-use' }) })).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]![1].headers).not.toHaveProperty('Authorization')
    expect(getTokenMock).not.toHaveBeenCalled()
    expect(refreshSessionMock).not.toHaveBeenCalled()
    expect(routerReplaceMock).not.toHaveBeenCalled()
  })

})
