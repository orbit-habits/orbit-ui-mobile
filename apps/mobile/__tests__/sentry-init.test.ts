import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Sentry from '@sentry/react-native'

vi.mock('@sentry/react-native', () => ({ init: vi.fn(), startInactiveSpan: vi.fn(() => ({ setAttribute: vi.fn(), end: vi.fn() })) }))
vi.unmock('@/lib/sentry')

beforeEach(() => {
  vi.resetModules()
  vi.mocked(Sentry.init).mockClear()
  vi.stubEnv('NODE_ENV', 'production')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('initSentry deployment environment', () => {
  it.each(['staging', 'production', undefined, ''])(
    'reports the build environment %s with a production default',
    async (environment) => {
      vi.stubEnv('EXPO_PUBLIC_SENTRY_ENVIRONMENT', environment)
      vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.com/1')

      const { initSentry, beforeSendEvent, beforeBreadcrumb } = await import('@/lib/sentry')
      initSentry()

      expect(Sentry.init).toHaveBeenCalledExactlyOnceWith({
        dsn: 'https://public@example.com/1',
        enabled: true,
        environment: environment || 'production',
        sendDefaultPii: false,
        tracesSampler: expect.any(Function),
        beforeSend: beforeSendEvent,
        beforeBreadcrumb,
        beforeSendTransaction: expect.any(Function),
      })
    },
  )

  it.each([undefined, ''])('stays disabled without a DSN (%s)', async (dsn) => {
    vi.stubEnv('EXPO_PUBLIC_SENTRY_ENVIRONMENT', 'staging')
    vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', dsn)

    const { initSentry } = await import('@/lib/sentry')
    initSentry()

    expect(Sentry.init).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      dsn,
      enabled: false,
    }))
  })
})

it.each(['ui.tap.response', 'app.launch.to_today_content'])('sends the span %s with no sign-in secret and no label of a control', async (transaction) => {
  const { initSentry } = await import('@/lib/sentry')
  initSentry()
  const sent = vi.mocked(Sentry.init).mock.calls[0]?.[0]?.beforeSendTransaction?.({
    type: 'transaction',
    transaction,
    request: { url: 'orbit://login?email=person%40example.test&code=135790' },
    breadcrumbs: [{ category: 'touch', message: 'Log habit: Read ten pages' }],
  }, {})
  expect(sent).toEqual({ type: 'transaction', transaction, request: { url: 'orbit://login' } })
})

describe('the Sentry beforeSend hook', () => {
  function apiError(status: number, code?: string): Error {
    return Object.assign(new Error(`Failed with status ${status}`), { name: 'ApiClientError', status, code })
  }

  async function send(originalException: unknown) {
    const { initSentry } = await import('@/lib/sentry')
    initSentry()
    const beforeSend = vi.mocked(Sentry.init).mock.calls[0]?.[0]?.beforeSend
    return beforeSend?.({ type: undefined, user: { id: 'opaque', email: 'a@example.com' } }, { originalException })
  }

  it.each([
    [502, undefined], [503, undefined], [504, undefined], [520, undefined], [524, undefined],
    [503, 'AI_UNAVAILABLE'], [409, 'CONCURRENT_UPDATE_CONFLICT'],
  ])('drops status %i, code %s', async (status, code) => {
    expect(await send(apiError(status, code))).toBeNull()
  })

  it.each([apiError(500), apiError(400), new Error('Failed with status 502')])(
    'still sends %o after scrubbing',
    async (error) => {
      expect((await send(error))?.user).toEqual({ id: 'opaque' })
    },
  )
})

it.each(['touch', 'ui.multiClick'])('scrubs %s before native breadcrumb sync', async (category) => {
  const { initSentry } = await import('@/lib/sentry')
  initSentry()
  const beforeBreadcrumb = vi.mocked(Sentry.init).mock.calls[0]?.[0]?.beforeBreadcrumb
  const result = beforeBreadcrumb?.({ category, message: 'Medication, 18:25, done', data: { path: 'days free 17' } }, {})
  expect(result).toEqual({ category })
})
