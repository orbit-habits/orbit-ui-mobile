import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { signedInCookies, stubUpstream, type UpstreamRequest } from '@/__tests__/support/server-api'
import { installWebLocks } from '../helpers/web-locks'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => signedInCookies('account-a') }))
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

function mockUnrecognizedUnsubscribeAction() {
  vi.doMock('@/app/actions/notifications', async (importOriginal) => ({
    ...await importOriginal<typeof import('@/app/actions/notifications')>(),
    unsubscribePush: () => Promise.reject(new UnrecognizedActionError('Unknown action')),
  }))
}

async function settleWithin<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Sign-out or cookie lock still pending')), 6500)
    })])
  } finally { clearTimeout(timer) }
}

async function installSignedInBrowser() {
  const { useAuthStore, seedRenderedAccount } = await import('@/stores/auth-store')
  const { setAccountId } = await import('@/lib/account-scope')
  const { recordPushSubscriptionOwner } = await import('@/lib/push-subscription-owner')
  const { setApiFetchTranslate } = await import('@/lib/api-fetch')
  setApiFetchTranslate((key) => `translated:${key}`)
  seedRenderedAccount('account-a')
  useAuthStore.setState({ isAuthenticated: true })
  setAccountId('account-a')
  recordPushSubscriptionOwner('account-a')
  const subscription = {
    endpoint: 'https://push.example.com/browser',
    toJSON: () => ({ endpoint: 'https://push.example.com/browser', expirationTime: null, keys: { p256dh: 'device-key', auth: 'device-auth' } }),
    unsubscribe: vi.fn(async () => true),
  }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: {
    getRegistration: vi.fn(async () => ({ pushManager: { getSubscription: async () => subscription } })),
  } })
  return { useAuthStore, subscription, recordPushSubscriptionOwner }
}

describe('sign-out through the real notifications action wrapper', () => {
  let requests: UpstreamRequest[] = []

  beforeEach(() => {
    vi.doUnmock('@/app/actions/notifications')
    vi.resetModules()
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    installWebLocks()
    vi.stubGlobal('__ORBIT_DESKTOP_COMMANDS__', ['desktop_push'])
    requests = stubUpstream()
    vi.stubGlobal('location', { href: '/', reload: vi.fn() })
  })
  afterEach(() => {
    vi.doUnmock('@/app/actions/notifications')
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it.each([true, false])('finishes desktop sign-out after the API revocation settles: %s', async (succeeds) => {
    const { useAuthStore, subscription } = await installSignedInBrowser()
    const registration = {
      endpoint: 'https://dm3p.notify.windows.com/?token=current', p256dh: 'wns', auth: 'wns', apnsTopic: null,
      deviceId: '11111111-1111-4111-8111-111111111111',
    }
    const invoke = vi.fn(async (_command: string, payload: { action: string }) => ({
      supported: true, permission: 'granted', owner: payload.action === 'clear' ? null : 'account-a',
      registration: payload.action === 'clear' ? null : registration, candidate: null, pending: [],
    }))
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke } })
    let notifyReleaseStarted: () => void = () => undefined
    const releaseStarted = new Promise<void>((resolve) => { notifyReleaseStarted = resolve })
    let finishRelease: () => void = () => undefined
    requests = stubUpstream(async (request) => {
      if (request.path !== '/api/notifications/unsubscribe') return undefined
      notifyReleaseStarted()
      await new Promise<void>((resolve) => { finishRelease = resolve })
      if (!succeeds) throw new TypeError('Native revocation failed')
      return new Response(null, { status: 204 })
    })
    const signedOut = useAuthStore.getState().logout()
    await releaseStarted
    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(requests.map((request) => request.path)).toEqual(['/api/notifications/unsubscribe'])
    finishRelease()
    await signedOut
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(requests.map((request) => request.path)).toEqual(['/api/notifications/unsubscribe', '/api/auth/logout'])
    expect(invoke.mock.calls.some(([, payload]) => payload.action === 'clear')).toBe(succeeds)
    expect(invoke.mock.calls.some(([, payload]) => payload.action === 'suspend')).toBe(!succeeds)
    expect(subscription.unsubscribe).not.toHaveBeenCalled()
  })

  it('reports a failed logout request and still ends the session', async () => {
    const { useAuthStore, subscription } = await installSignedInBrowser()
    const failure = new TypeError('Failed to fetch')
    requests = stubUpstream((request) => (request.path === '/api/auth/logout' ? Promise.reject(failure) : undefined))

    await settleWithin(useAuthStore.getState().logout())

    const Sentry = await import('@sentry/nextjs')
    expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(failure)
    expect(requests.map((request) => request.path)).toEqual(['/api/notifications/unsubscribe', '/api/auth/logout'])
    expect(subscription.unsubscribe).toHaveBeenCalledOnce()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('settles sign-out and the next cookie operation after an unrecognized action with translations installed', async () => {
    mockUnrecognizedUnsubscribeAction()
    const { useAuthStore, subscription } = await installSignedInBrowser()
    const { withSessionCookieLock } = await import('@/lib/session-cookie-lock')
    const signedOut = useAuthStore.getState().logout()
    const followingCookieOperation = withSessionCookieLock(async () => 'cookies available')

    await settleWithin(signedOut)
    expect(await settleWithin(followingCookieOperation)).toBe('cookies available')
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(requests.map((request) => request.path)).toEqual(['/api/auth/logout'])
    expect(subscription.unsubscribe).toHaveBeenCalledOnce()
  })

  it('settles sign-out behind a predecessor stuck in the real reload-guidance wrapper', async () => {
    mockUnrecognizedUnsubscribeAction()
    const { useAuthStore, subscription } = await installSignedInBrowser()
    const { serializePushSubscriptionMutation } = await import('@/lib/push-subscription-owner')
    const { unsubscribePush } = await import('@/lib/actions/notifications')
    void serializePushSubscriptionMutation(() => unsubscribePush(subscription.toJSON(), 'account-a'))
    await vi.waitFor(() => expect(globalThis.location.reload).toHaveBeenCalledOnce())
    const { withSessionCookieLock } = await import('@/lib/session-cookie-lock')

    await settleWithin(useAuthStore.getState().logout())
    expect(await settleWithin(withSessionCookieLock(async () => 'cookies available'))).toBe('cookies available')
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(subscription.unsubscribe).not.toHaveBeenCalled()
  })

  it('keeps the replacement account endpoint when a stale held account signs out', async () => {
    const { useAuthStore, subscription, recordPushSubscriptionOwner } = await installSignedInBrowser()
    recordPushSubscriptionOwner('account-b')
    requests = stubUpstream((request) => (request.path === '/api/notifications/unsubscribe'
      ? Response.json({ error: 'Account changed', errorCode: 'ACCOUNT_CHANGED' }, { status: 409 })
      : undefined))

    await settleWithin(useAuthStore.getState().logout())
    expect(requests.map((request) => request.path)).toEqual(['/api/auth/logout'])
    expect(subscription.unsubscribe).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('keeps the browser endpoint on account refusal even if the owner marker still matches the stale account', async () => {
    const { useAuthStore, subscription } = await installSignedInBrowser()
    requests = stubUpstream((request) => (request.path === '/api/notifications/unsubscribe'
      ? Response.json({ error: 'Account changed', errorCode: 'ACCOUNT_CHANGED' }, { status: 409 })
      : undefined))

    await settleWithin(useAuthStore.getState().logout())
    expect(requests.map((request) => request.path)).toEqual(['/api/notifications/unsubscribe', '/api/auth/logout'])
    expect(subscription.unsubscribe).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('preserves another tab claim made while release waits for the origin push lock', async () => {
    const { useAuthStore, subscription } = await installSignedInBrowser()
    await import('@/hooks/use-push-notification-preferences')
    vi.resetModules()
    const otherTab = await import('@/lib/push-subscription-owner')
    let finishClaim: () => void = () => undefined
    const claiming = otherTab.serializePushSubscriptionMutation(async () => {
      await new Promise<void>((resolve) => { finishClaim = resolve })
      otherTab.recordPushSubscriptionOwner('account-b')
    })
    const signedOut = useAuthStore.getState().logout()
    await new Promise((resolve) => setTimeout(resolve, 0))
    finishClaim()

    await settleWithin(Promise.all([claiming, signedOut]))
    expect(subscription.unsubscribe).not.toHaveBeenCalled()
    expect(otherTab.isPushSubscriptionOwner('account-b')).toBe(true)
  })

  it('ends the matching account endpoint after a genuine network failure through the real wrapper', async () => {
    const { useAuthStore, subscription } = await installSignedInBrowser()
    requests = stubUpstream((request) => (request.path === '/api/notifications/unsubscribe'
      ? Promise.reject(new TypeError('Failed to fetch'))
      : undefined))

    await settleWithin(useAuthStore.getState().logout())
    expect(requests.map((request) => request.path)).toEqual(['/api/notifications/unsubscribe', '/api/auth/logout'])
    expect(subscription.unsubscribe).toHaveBeenCalledOnce()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  it('ends the same-account endpoint after the server confirms the account and the upstream release fails', async () => {
    const { subscription } = await installSignedInBrowser()
    const upstream = vi.fn().mockRejectedValue(new TypeError('Release failed'))
    vi.stubGlobal('__ORBIT_DESKTOP_COMMANDS__', ['desktop_push'])
    vi.stubGlobal('fetch', upstream)
    const { releasePushSubscription } = await import('@/hooks/use-push-notification-preferences')

    await expect(releasePushSubscription('account-a')).rejects.toThrow('Release failed')

    expect(upstream).toHaveBeenCalledWith(expect.stringContaining('/api/notifications/unsubscribe'), expect.objectContaining({ method: 'POST' }))
    expect(subscription.unsubscribe).toHaveBeenCalledOnce()
  })

  it.each(['success', 'account refusal'] as const)('settles a pending release without dropping the endpoint before late %s', async (outcome) => {
    const { useAuthStore, subscription } = await installSignedInBrowser()
    await import('@/hooks/use-push-notification-preferences')
    let notifyReleaseStarted: () => void = () => undefined
    const releaseStarted = new Promise<void>((resolve) => { notifyReleaseStarted = resolve })
    let finishRelease: () => void = () => undefined
    requests = stubUpstream(async (request) => {
      if (request.path !== '/api/notifications/unsubscribe') return undefined
      notifyReleaseStarted()
      await new Promise<void>((resolve) => { finishRelease = resolve })
      if (outcome === 'account refusal') {
        return Response.json({ error: 'Account changed', errorCode: 'ACCOUNT_CHANGED' }, { status: 409 })
      }
      return new Response(null, { status: 204 })
    })
    vi.useFakeTimers()
    const signedOut = useAuthStore.getState().logout()
    await releaseStarted
    await vi.advanceTimersByTimeAsync(5000)
    await signedOut
    expect(subscription.unsubscribe).not.toHaveBeenCalled()
    finishRelease()
    await vi.advanceTimersByTimeAsync(0)

    expect(subscription.unsubscribe).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    const { withSessionCookieLock } = await import('@/lib/session-cookie-lock')
    expect(await withSessionCookieLock(async () => 'cookies available')).toBe('cookies available')
  })
})
