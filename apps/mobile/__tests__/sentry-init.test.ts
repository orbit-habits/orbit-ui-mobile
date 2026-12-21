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

      const { initSentry, beforeSendEvent } = await import('@/lib/sentry')
      initSentry()

      expect(Sentry.init).toHaveBeenCalledExactlyOnceWith({
        dsn: 'https://public@example.com/1',
        enabled: true,
        environment: environment || 'production',
        sendDefaultPii: false,
        tracesSampler: expect.any(Function),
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

describe('the tap response observer', () => {
  it('starts with Sentry and reports a slow tap as a ui.tap.response span', async () => {
    const delivery: { send: (entries: object[]) => void } = { send: vi.fn() }
    const observe = vi.fn()
    vi.stubGlobal('PerformanceObserver', class {
      constructor(callback: (list: { getEntries: () => object[] }) => void) { delivery.send = (entries) => callback({ getEntries: () => entries }) }
      observe = observe
      disconnect = vi.fn()
    })
    const end = vi.fn()
    vi.mocked(Sentry.startInactiveSpan).mockClear()
    vi.mocked(Sentry.startInactiveSpan).mockReturnValue({ setAttribute: vi.fn(), end } as never)
    const { initSentry } = await import('@/lib/sentry')
    initSentry()
    expect(observe).toHaveBeenCalledExactlyOnceWith({ type: 'event', buffered: true, durationThreshold: 16 })
    vi.mocked(Sentry.startInactiveSpan).mockClear()
    delivery.send([{ name: 'click', startTime: 10, duration: 250, interactionId: 1 }])
    expect(Sentry.startInactiveSpan).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'ui.tap.response', attributes: expect.objectContaining({ 'ui.platform': 'mobile', 'ui.tap.slow': true }) }))
    expect(end).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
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
