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
  vi.unstubAllGlobals()
})

describe('initSentry deployment environment', () => {
  it.each(['staging', 'production', undefined, ''])(
    'reports the build environment %s with a production default',
    async (environment) => {
      vi.stubEnv('EXPO_PUBLIC_SENTRY_ENVIRONMENT', environment)
      vi.stubEnv('EXPO_PUBLIC_SENTRY_DSN', 'https://public@example.com/1')

      const { initSentry, beforeSendEvent, scrubEvent } = await import('@/lib/sentry')
      initSentry()

      expect(Sentry.init).toHaveBeenCalledExactlyOnceWith({
        dsn: 'https://public@example.com/1',
        enabled: true,
        environment: environment || 'production',
        sendDefaultPii: false,
        tracesSampler: expect.any(Function),
        beforeSendTransaction: scrubEvent,
        beforeSend: beforeSendEvent,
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

describe('the tap response reading', () => {
  it('sends a slow tap of the app to Sentry', async () => {
    let receive: ((list: { getEntries: () => object[] }) => void) | undefined
    vi.stubGlobal('PerformanceObserver', class {
      static supportedEntryTypes = ['event']
      constructor(callback: (list: { getEntries: () => object[] }) => void) {
        receive = callback
      }
      observe() {}
    })
    const { initSentry } = await import('@/lib/sentry')
    initSentry()

    receive?.({ getEntries: () => [{ name: 'touchend', duration: 320 }] })

    expect(Sentry.startInactiveSpan).toHaveBeenCalledWith(expect.objectContaining({
      name: 'ui.tap.response',
      attributes: { 'tap.event': 'touchend', 'tap.slow': true },
    }))
  })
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
