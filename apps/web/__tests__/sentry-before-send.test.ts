import { describe, it, expect } from 'vitest'
import type { ErrorEvent, EventHint } from '@sentry/nextjs'
import { defaultStackParser, eventFromException, eventFromMessage } from '@sentry/browser'
import { ApiClientError } from '@orbit/shared'
import { createTurnstileLoadFailureReporter } from '@orbit/shared/hooks/turnstile-token-core'
import {
  beforeSendEvent,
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

function otherCopyError(status: number, code?: string): Error {
  class ApiClientError extends Error {
    override name = 'ApiClientError'
    status = status
    code = code
  }
  return new ApiClientError(`Failed with status ${status}`)
}

describe('beforeSendEvent', () => {
  function makeHint(originalException: unknown): EventHint {
    return { originalException }
  }

  it('drops expected ApiClientErrors', () => {
    const hint = makeHint(new ApiClientError(520, 'Failed with status 520'))
    expect(beforeSendEvent(makeEvent(), hint)).toBeNull()
  })

  it.each([
    [502, undefined], [503, undefined], [504, undefined], [520, undefined], [524, undefined],
    [503, 'AI_UNAVAILABLE'], [409, 'CONCURRENT_UPDATE_CONFLICT'],
  ])('drops status %i, code %s thrown by another copy of the class', (status, code) => {
    expect(beforeSendEvent(makeEvent(), makeHint(otherCopyError(status, code)))).toBeNull()
  })

  it.each([otherCopyError(500), otherCopyError(400), new Error('Failed with status 502')])(
    'still sends %o after scrubbing',
    (error) => {
      expect(beforeSendEvent(makeEvent(), makeHint(error))?.user).toEqual({ id: 'opaque-guid' })
    },
  )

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

it('removes private control labels from interaction breadcrumbs in error reports', () => {
  const event: ErrorEvent = {
    type: undefined,
    breadcrumbs: [
      { category: 'ui.click', message: 'button[aria-label="Goal reminder. 12/30 sober days"]', data: { detail: '12/30 sober days' } },
      { category: 'navigation', data: { from: '/notifications', to: '/progress' } },
    ],
  }
  const reported = beforeSendEvent(event, {})
  expect(JSON.stringify(reported)).not.toContain('12/30 sober days')
  expect(reported?.breadcrumbs).toEqual([
    { category: 'ui.click' },
    { category: 'navigation', data: { from: '/notifications', to: '/progress' } },
  ])
})
