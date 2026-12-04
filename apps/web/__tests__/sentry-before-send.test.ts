import { describe, it, expect } from 'vitest'
import type { ErrorEvent, EventHint } from '@sentry/nextjs'
import { defaultStackParser, eventFromException, eventFromMessage } from '@sentry/browser'
import { ApiClientError } from '@orbit/shared'
import { createTurnstileLoadFailureReporter } from '@orbit/shared/hooks/turnstile-token-core'
import {
  beforeSendEvent,
  DesktopPushRequestError,
  isExpectedApiClientError,
  isExpectedDesktopPushFailure,
  scrubEvent,
} from '@/lib/sentry-scrub'

function makeEvent(): ErrorEvent {
  return {
    type: undefined,
    user: {
      id: 'opaque-guid',
      email: 'alice@example.com',
      username: 'alice',
      ip_address: '203.0.113.7',
    },
    request: {
      method: 'POST',
      url: 'https://app.useorbit.org/api/auth/verify-code',
      headers: {
        Authorization: 'Bearer eyJabc.def.ghi',
        Cookie: 'orbit_session=secret-token',
        'Content-Type': 'application/json',
      },
      cookies: { orbit_session: 'secret-token' },
      data: { email: 'bob@example.com', code: '123456' },
    },
  }
}

describe('scrubEvent', () => {
  it('removes user email, username, and ip but keeps opaque id', () => {
    const scrubbed = scrubEvent(makeEvent())
    expect(scrubbed.user?.email).toBeUndefined()
    expect(scrubbed.user?.username).toBeUndefined()
    expect(scrubbed.user?.ip_address).toBeUndefined()
    expect(scrubbed.user?.id).toBe('opaque-guid')
  })

  it('removes Authorization and Cookie headers but keeps Content-Type', () => {
    const scrubbed = scrubEvent(makeEvent())
    expect(scrubbed.request?.headers?.Authorization).toBeUndefined()
    expect(scrubbed.request?.headers?.Cookie).toBeUndefined()
    expect(scrubbed.request?.headers?.['Content-Type']).toBe('application/json')
  })

  it('drops request cookies and request body entirely', () => {
    const scrubbed = scrubEvent(makeEvent())
    expect(scrubbed.request?.cookies).toBeUndefined()
    expect(scrubbed.request?.data).toBeUndefined()
  })

  it('leaves no email or token anywhere in the serialized event', () => {
    const serialized = JSON.stringify(scrubEvent(makeEvent()))
    expect(serialized).not.toContain('alice@example.com')
    expect(serialized).not.toContain('bob@example.com')
    expect(serialized).not.toContain('eyJabc.def.ghi')
    expect(serialized).not.toContain('secret-token')
    expect(serialized).not.toContain('123456')
  })

  it('keeps non-PII request method and url', () => {
    const scrubbed = scrubEvent(makeEvent())
    expect(scrubbed.request?.method).toBe('POST')
    expect(scrubbed.request?.url).toContain('/api/auth/verify-code')
  })
})

describe('isExpectedApiClientError', () => {
  it.each([502, 503, 504, 520, 521, 522, 523, 524])(
    'treats transient gateway status %i as expected',
    (status) => {
      expect(isExpectedApiClientError(new ApiClientError(status, 'gateway'))).toBe(true)
    },
  )

  it('treats the AI-unavailable code as expected', () => {
    const error = new ApiClientError(503, 'AI service temporarily unavailable', {
      code: 'AI_UNAVAILABLE',
    })
    expect(isExpectedApiClientError(error)).toBe(true)
  })

  it('treats the optimistic-concurrency conflict code as expected', () => {
    const error = new ApiClientError(409, 'changed at the same time', {
      code: 'CONCURRENT_UPDATE_CONFLICT',
    })
    expect(isExpectedApiClientError(error)).toBe(true)
  })

  it('does not treat a genuine 500 as expected', () => {
    expect(isExpectedApiClientError(new ApiClientError(500, 'boom'))).toBe(false)
  })

  it('does not treat a validation 400 as expected', () => {
    const error = new ApiClientError(400, 'bad', { code: 'VALIDATION_ERROR' })
    expect(isExpectedApiClientError(error)).toBe(false)
  })

  it('ignores non-ApiClientError values', () => {
    expect(isExpectedApiClientError(new Error('Failed with status 520'))).toBe(false)
    expect(isExpectedApiClientError(undefined)).toBe(false)
  })
})

describe('isExpectedDesktopPushFailure', () => {
  it.each(['registration', 'timeout'] as const)('treats the %s reason as expected', (reason) => {
    expect(isExpectedDesktopPushFailure(new DesktopPushRequestError(reason))).toBe(true)
  })

  it.each(['unknown', 'authorization', 'internal'] as const)('keeps the %s reason reported', (reason) => {
    expect(isExpectedDesktopPushFailure(new DesktopPushRequestError(reason))).toBe(false)
  })

  it('ignores a plain error or a string with the same text', () => {
    expect(isExpectedDesktopPushFailure(new Error('Native push request failed: registration'))).toBe(false)
    expect(isExpectedDesktopPushFailure('Native push request failed: registration')).toBe(false)
  })
})

describe('beforeSendEvent', () => {
  function makeHint(originalException: unknown): EventHint {
    return { originalException }
  }

  it('drops expected ApiClientErrors', () => {
    const hint = makeHint(new ApiClientError(520, 'Failed with status 520'))
    expect(beforeSendEvent(makeEvent(), hint)).toBeNull()
  })

  it('drops a desktop push failure that a later try ends', () => {
    expect(beforeSendEvent(makeEvent(), makeHint(new DesktopPushRequestError('registration')))).toBeNull()
    expect(beforeSendEvent(makeEvent(), makeHint(new DesktopPushRequestError('timeout')))).toBeNull()
  })

  it('keeps a desktop push failure with another reason and names the reason', () => {
    for (const reason of ['unknown', 'authorization', 'internal'] as const) {
      const hint = makeHint(new DesktopPushRequestError(reason))
      expect(beforeSendEvent(makeEvent(), hint)).not.toBeNull()
      expect((hint.originalException as Error).message).toContain(reason)
    }
  })

  it('scrubs and forwards unexpected errors', () => {
    const hint = makeHint(new ApiClientError(500, 'boom'))
    const result = beforeSendEvent(makeEvent(), hint)
    expect(result).not.toBeNull()
    expect(result?.user?.email).toBeUndefined()
  })

  it('forwards non-ApiClientError events after scrubbing', () => {
    const hint = makeHint(new Error('unexpected'))
    const result = beforeSendEvent(makeEvent(), hint)
    expect(result).not.toBeNull()
    expect(result?.request?.data).toBeUndefined()
  })
})


it('removes incoming auth secrets from request URLs and navigation breadcrumbs', () => {
  const link = 'https://app.example.test/login?email=entry%40example.invalid&code=427169'
  const event = makeEvent()
  event.request = { url: link, query_string: 'email=entry%40example.invalid&code=427169' }
  event.breadcrumbs = [{ category: 'navigation', data: { from: link, to: '/login?email=entry%40example.invalid&code=427169' } }]
  const serialized = JSON.stringify(scrubEvent(event))
  expect(serialized.includes('427169')).toBe(false)
  expect(serialized.includes('entry%40example.invalid')).toBe(false)
  expect(serialized.includes('/login')).toBe(true)
})

it.each(['https://app-staging.useorbit.org/', 'orbit-staging://', '/'])('scrubs OAuth URLs throughout a callback failure event: %s', (prefix) => {
  const callback = `${prefix}auth-callback?code=private-code&state=private-state&handoff=private-handoff&error=private-error`
  const cleanup = 'https://app-staging.useorbit.org/api/auth/google/code?state=private-state'
  const result = beforeSendEvent({ type: undefined, message: 'auth_callback_failed', transaction: callback,
    request: { url: callback, headers: { Referer: callback } }, breadcrumbs: [
      { category: 'fetch', type: 'http', level: 'info', data: { method: 'DELETE', url: cleanup, status_code: 200 } },
      { category: 'navigation', data: { from: callback, to: '/login?state=private-state' } },
      { message: `Opening ${callback}` },
      { category: 'fetch', data: { url: '/api/calendar?mode=review', status_code: 200 } },
    ] }, {})
  expect(JSON.stringify(result)).not.toContain('private-')
  expect(result?.transaction).toBe(`${prefix}auth-callback`)
  expect(result?.breadcrumbs?.[0]?.data).toEqual({ method: 'DELETE', url: 'https://app-staging.useorbit.org/api/auth/google/code', status_code: 200 })
  expect(result?.breadcrumbs?.[3]?.data?.url).toBe('/api/calendar?mode=review')
})


it('scrubs event stream tickets from URLs and breadcrumb messages while retaining request context', () => {
  const url = 'https://api.useorbit.org/api/events?ticket=private.jwt.signature&cursor=next'
  const result = scrubEvent({ type: undefined, request: { url }, breadcrumbs: [
    { category: 'fetch', data: { url, method: 'GET', status_code: 503 } },
    { message: `Request failed: ${url}` },
    { category: 'navigation', data: { to: '/api/events?cursor=next&ticket=private.jwt.signature' } },
    { category: 'fetch', data: { url: '/api/events/ticket', method: 'POST' } },
  ] })
  expect(JSON.stringify(result)).not.toContain('private.jwt.signature')
  expect(result.breadcrumbs?.[0]?.data).toEqual({
    url: 'https://api.useorbit.org/api/events?ticket=[Filtered]&cursor=next', method: 'GET', status_code: 503,
  })
  expect(result.breadcrumbs?.[1]?.message).toContain('ticket=[Filtered]')
  expect(result.breadcrumbs?.[2]?.data?.to).toBe('/api/events?cursor=next&ticket=[Filtered]')
  expect(result.breadcrumbs?.[3]?.data?.url).toBe('/api/events/ticket')
})


it('tags webview errors with the running shell version', () => {
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: vi.fn() })
  vi.stubGlobal('__ORBIT_DESKTOP_VERSION__', '0.1.12')
  try {
    expect(beforeSendEvent({ type: undefined }, {})?.tags?.desktop_shell_version).toBe('0.1.12')
  } finally { vi.unstubAllGlobals() }
})


describe('the title of a synthetic event', () => {
  const capturedFrom = () => ({ syntheticException: new Error('Sentry syntheticException') })

  it('is the message when the React Native SDK attaches a stack to a message from a callback', async () => {
    const captured: PromiseLike<unknown>[] = []
    createTurnstileLoadFailureReporter((message) => {
      captured.push(eventFromMessage(defaultStackParser, message, 'warning', capturedFrom(), true))
    })({ kind: 'bridge_deadline', host: 'app.useorbit.org' })
    const event = await captured[0] as ErrorEvent
    expect(event.exception?.values?.[0]?.mechanism?.synthetic).toBe(true)

    const [exception] = beforeSendEvent(event, {})?.exception?.values ?? []
    expect(exception).toMatchObject({ type: 'Message', value: 'turnstile_load_failed', mechanism: { synthetic: false } })
    expect(exception?.stacktrace?.frames?.length).toBeGreaterThan(0)
  })

  it.each([
    [{ code: 'E_TASK', message: 'Task failed' }, 'Error', 'Object captured as exception with keys: code, message'],
    ['native refusal', 'Error', 'native refusal'],
  ])('is the content of a captured value that is no Error: %o', async (value, type, text) => {
    const event = await eventFromException(defaultStackParser, value, capturedFrom(), true) as ErrorEvent

    expect(beforeSendEvent(event, {})?.exception?.values?.[0]).toMatchObject({ type, value: text, mechanism: { synthetic: false } })
  })

  it('stays the type and the message of a captured Error', async () => {
    const event = await eventFromException(defaultStackParser, new TypeError('boom'), capturedFrom(), true) as ErrorEvent

    const [exception] = beforeSendEvent(event, {})?.exception?.values ?? []
    expect(exception).toMatchObject({ type: 'TypeError', value: 'boom' })
    expect(exception?.mechanism?.synthetic).toBeUndefined()
  })
})
