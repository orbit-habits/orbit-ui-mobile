import React from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { captureMessage } from '@sentry/react-native'
import { createApiClientError } from '@orbit/shared/utils'

import AuthCallbackScreen from '@/app/auth-callback'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  login: vi.fn(),
  getSessionGeneration: vi.fn(),
  completeGoogleAuthFromUrl: vi.fn(),
  clearStoredReferralCode: vi.fn(),
  getStoredReferralCode: vi.fn(),
  getStoredAuthReturnUrl: vi.fn(),
  clearStoredAuthReturnUrl: vi.fn(),
  createAuthReturnUrlAttempt: vi.fn(),
  isAuthReturnUrlAttemptCurrent: vi.fn(),
  pendingGoogleSession: { callbackUrl: null as string | null, isPending: false,
    returnUrlAttemptId: null as string | null },
  rawCallbackUrl: 'https://app.useorbit.org/auth-callback?code=old',
  continueAccount: null as null | (() => void),
  callbackState: 'pending',
  callbackParams: { error: undefined as string | undefined },
}))

vi.mock('@/components/auth/login-content', () => ({
  LoginContent: ({ callback }: { callback: { state: string; onContinue: () => void } }) => {
    mocks.continueAccount = callback.onContinue
    mocks.callbackState = callback.state
    return null
  },
}))
vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ replace: mocks.replace }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }))
vi.mock('@/lib/auth-flow', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/auth-flow')>(),
  clearStoredReferralCode: mocks.clearStoredReferralCode,
  getStoredReferralCode: mocks.getStoredReferralCode,
  getStoredAuthReturnUrl: mocks.getStoredAuthReturnUrl,
  clearStoredAuthReturnUrl: mocks.clearStoredAuthReturnUrl,
  createAuthReturnUrlAttempt: mocks.createAuthReturnUrlAttempt,
  isAuthReturnUrlAttemptCurrent: mocks.isAuthReturnUrlAttemptCurrent,
}))
vi.mock('@/lib/google-auth-callback', () => ({
  AUTH_CALLBACK_URL: 'https://app.useorbit.org/auth-callback',
  completePendingGoogleAuthSession: (_attempt: string, complete: () => Promise<void>) => complete(),
  clearPendingGoogleAuthSession: vi.fn(() => Promise.resolve()),
  extractGoogleAuthParams: () => mocks.callbackParams,
  setPendingGoogleAuthCallbackUrl: vi.fn(() => Promise.resolve(false)),
  resolveGoogleAuthCallbackUrl: ({ sessionCallbackUrl }: { sessionCallbackUrl: string | null }) =>
    sessionCallbackUrl ?? mocks.rawCallbackUrl,
  usePendingGoogleAuthSession: () => mocks.pendingGoogleSession,
}))
vi.mock('@/lib/google-auth', () => ({ completeGoogleAuthFromUrl: mocks.completeGoogleAuthFromUrl }))
vi.mock('@/stores/auth-store', () => ({
  getSessionGeneration: mocks.getSessionGeneration,
  useAuthStore: (selector: (state: { login: typeof mocks.login }) => unknown) => selector({ login: mocks.login }),
}))
vi.mock('@/lib/capture-mode', () => ({
  captureBuildEnabled: false,
  shouldRetainEmptyAuthCallback: () => false,
}))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.continueAccount = null
  mocks.callbackState = 'pending'
  mocks.callbackParams = { error: undefined }
  mocks.completeGoogleAuthFromUrl.mockResolvedValue({ token: 'old-access', refreshToken: 'old-refresh',
    userId: 'old-user', name: 'Old', email: 'old@example.com' })
  mocks.getStoredReferralCode.mockResolvedValue(null)
  mocks.getStoredAuthReturnUrl.mockResolvedValue('/home')
  mocks.createAuthReturnUrlAttempt.mockReturnValue('attempt-1')
  mocks.isAuthReturnUrlAttemptCurrent.mockReturnValue(true)
  mocks.getSessionGeneration.mockReturnValue({ epoch: 0, credentialVersion: 0 })
  mocks.rawCallbackUrl = 'https://app.useorbit.org/auth-callback?code=old'
  mocks.pendingGoogleSession = { callbackUrl: mocks.rawCallbackUrl, isPending: false,
    returnUrlAttemptId: 'attempt-1' }
  trackLoginEpoch()
})

function trackLoginEpoch() {
  let epoch = 0
  mocks.getSessionGeneration.mockImplementation(() => ({ epoch, credentialVersion: epoch }))
  mocks.login.mockImplementation((_token: string, _refreshToken: string | null, _user: unknown, expectedEpoch?: number) => {
    if (expectedEpoch !== undefined && expectedEpoch !== epoch) return Promise.resolve(null)
    const ownedEpoch = ++epoch
    return Promise.resolve(() => epoch === ownedEpoch)
  })
}

async function mountCallback() {
  await TestRenderer.act(async () => {
    TestRenderer.create(<AuthCallbackScreen />)
    await Promise.resolve()
  })
}

it.each(['logout', 'replacement login'])('does not install an exchanged account after %s', async () => {
  let releaseExchange!: (value: unknown) => void
  mocks.completeGoogleAuthFromUrl.mockReturnValue(new Promise((resolve) => { releaseExchange = resolve }))

  await mountCallback()
  await vi.waitFor(() => expect(mocks.completeGoogleAuthFromUrl).toHaveBeenCalledOnce())
  mocks.getSessionGeneration.mockReturnValue({ epoch: 1, credentialVersion: 1 })
  await TestRenderer.act(async () => {
    releaseExchange({ token: 'old-access', refreshToken: 'old-refresh', userId: 'old-user',
      name: 'Old', email: 'old@example.com' })
    await Promise.resolve()
  })

  expect(mocks.login).not.toHaveBeenCalled()
  expect(mocks.replace).not.toHaveBeenCalled()
  expect(captureMessage).toHaveBeenCalledExactlyOnceWith('auth_callback_failed', {
    level: 'error', tags: { provider: 'google', reason: 'session_changed' }, fingerprint: ['auth_callback_failed', 'google', 'session_changed'],
  })
})

it.each([new Error('private-code private-state private@example.test'), new TypeError('Network request failed'),
  createApiClientError(503, null, 'Unavailable')])('reports a fixed exchange reason once without exposing the rejected error: %s', async (failure) => {
  mocks.completeGoogleAuthFromUrl.mockRejectedValue(failure)
  await mountCallback()
  expect(mocks.callbackState).toBe('failed')
  expect(captureMessage).toHaveBeenCalledExactlyOnceWith('auth_callback_failed', {
    level: 'error', tags: { provider: 'google', reason: 'exchange_failed' }, fingerprint: ['auth_callback_failed', 'google', 'exchange_failed'],
  })
  expect(mocks.login).not.toHaveBeenCalled()
  expect(mocks.replace).not.toHaveBeenCalled()
})

it('reports session hydration failure without sending the rejected error content', async () => {
  mocks.login.mockRejectedValueOnce(new Error('private profile content'))
  await mountCallback()
  expect(mocks.callbackState).toBe('failed')
  expect(captureMessage).toHaveBeenCalledExactlyOnceWith('auth_callback_failed', {
    level: 'error', tags: { provider: 'google', reason: 'profile_hydration_failed' }, fingerprint: ['auth_callback_failed', 'google', 'profile_hydration_failed'],
  })
  expect(mocks.replace).not.toHaveBeenCalled()
})

it('stops Google callback effects when a replacement login lands during referral storage', async () => {
  trackLoginEpoch()
  mocks.getStoredReferralCode.mockResolvedValue('REF123')
  let releaseReferral!: () => void
  mocks.clearStoredReferralCode.mockImplementation(() => new Promise<void>((resolve) => { releaseReferral = resolve }))

  await mountCallback()
  await vi.waitFor(() => expect(mocks.clearStoredReferralCode).toHaveBeenCalledTimes(1))
  await TestRenderer.act(async () => {
    await mocks.login('new-access', 'new-refresh', { userId: 'new-user' })
    releaseReferral()
  })

  expect(mocks.getStoredAuthReturnUrl).not.toHaveBeenCalled()
  expect(mocks.replace).not.toHaveBeenCalled()
})

it('keeps a newer flow return URL while the older callback waits for login', async () => {
  mocks.pendingGoogleSession = { callbackUrl: 'https://app.useorbit.org/auth-callback?code=old',
    isPending: false, returnUrlAttemptId: 'attempt-1' }
  let currentAttemptId = 'attempt-1'
  mocks.isAuthReturnUrlAttemptCurrent.mockImplementation((id: string) => id === currentAttemptId)
  let releaseLogin!: () => void
  mocks.login.mockImplementation(() => new Promise<() => boolean>((resolve) => {
    releaseLogin = () => resolve(() => true)
  }))
  let storedUrl = '/older'
  mocks.getStoredAuthReturnUrl.mockImplementation(() => Promise.resolve(storedUrl))
  mocks.clearStoredAuthReturnUrl.mockImplementation(() => { storedUrl = ''; return Promise.resolve() })

  await mountCallback()
  await vi.waitFor(() => expect(mocks.login).toHaveBeenCalledTimes(1))
  currentAttemptId = 'attempt-2'
  storedUrl = '/newer'
  await TestRenderer.act(async () => { releaseLogin(); await Promise.resolve() })

  expect(mocks.getStoredAuthReturnUrl).not.toHaveBeenCalled()
  expect(mocks.clearStoredAuthReturnUrl).not.toHaveBeenCalled()
  expect(mocks.replace).not.toHaveBeenCalledWith('/newer')
  expect(storedUrl).toBe('/newer')
})

it('waits for the pending Google session before claiming a raw callback', async () => {
  mocks.pendingGoogleSession = { callbackUrl: null, isPending: true, returnUrlAttemptId: 'attempt-2' }
  mocks.isAuthReturnUrlAttemptCurrent.mockImplementation((id: string) => id === 'attempt-2')
  let renderer!: { update: (element: React.ReactElement) => void }
  await TestRenderer.act(async () => {
    renderer = TestRenderer.create(<AuthCallbackScreen />)
    await Promise.resolve()
  })
  expect(mocks.completeGoogleAuthFromUrl).not.toHaveBeenCalled()

  const newCallbackUrl = 'https://app.useorbit.org/auth-callback?code=new'
  mocks.pendingGoogleSession = { callbackUrl: newCallbackUrl, isPending: false, returnUrlAttemptId: 'attempt-2' }
  await TestRenderer.act(async () => { renderer.update(<AuthCallbackScreen />); await Promise.resolve() })
  await vi.waitFor(() => expect(mocks.completeGoogleAuthFromUrl).toHaveBeenCalledWith(newCallbackUrl, 'en', undefined))
  await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/home'))
})

it('keeps the return URL when a replacement login lands during its storage read', async () => {
  trackLoginEpoch()
  let releaseReturnUrl!: (url: string) => void
  const pendingRead = new Promise<string>((resolve) => { releaseReturnUrl = resolve })
  mocks.getStoredAuthReturnUrl.mockReturnValue(pendingRead)

  await mountCallback()
  await vi.waitFor(() => expect(
    mocks.getStoredAuthReturnUrl.mock.calls.length,
  ).toBe(1))
  await TestRenderer.act(async () => {
    await mocks.login('new-access', 'new-refresh', { userId: 'new-user' })
    releaseReturnUrl('/home')
  })

  expect(mocks.clearStoredAuthReturnUrl).not.toHaveBeenCalled()
  expect(mocks.replace).not.toHaveBeenCalled()
})

it('passes login ownership through pending Google return URL removal', async () => {
  trackLoginEpoch()
  let releaseRemoval!: () => void
  mocks.clearStoredAuthReturnUrl.mockImplementation(() => new Promise<void>((resolve) => { releaseRemoval = resolve }))

  await mountCallback()
  await vi.waitFor(() => expect(mocks.clearStoredAuthReturnUrl).toHaveBeenCalledTimes(1))
  expect(typeof mocks.clearStoredAuthReturnUrl.mock.calls[0]?.[1]).toBe('function')
  await TestRenderer.act(async () => {
    await mocks.login('new-access', 'new-refresh', { userId: 'new-user' })
    releaseRemoval()
  })

  expect(mocks.clearStoredAuthReturnUrl.mock.calls[0]?.[1]()).toBe(false)
  expect(mocks.replace).not.toHaveBeenCalled()
})

it('keeps the replacement return URL during reactivated Google continuation cleanup', async () => {
  trackLoginEpoch()
  mocks.completeGoogleAuthFromUrl.mockResolvedValue({ token: 'old-access', refreshToken: 'old-refresh',
    userId: 'old-user', name: 'Old', email: 'old@example.com', wasReactivated: true })
  let releaseRemoval!: () => void
  mocks.clearStoredAuthReturnUrl.mockImplementation(() => new Promise<void>((resolve) => { releaseRemoval = resolve }))

  await mountCallback()
  await vi.waitFor(() => expect(mocks.callbackState).toBe('account'))
  await TestRenderer.act(() => { mocks.continueAccount?.() })
  await vi.waitFor(() => expect(mocks.clearStoredAuthReturnUrl).toHaveBeenCalledTimes(1))
  expect(typeof mocks.clearStoredAuthReturnUrl.mock.calls[0]?.[1]).toBe('function')
  await TestRenderer.act(async () => {
    await mocks.login('new-access', 'new-refresh', { userId: 'new-user' })
    releaseRemoval()
  })

  expect(mocks.clearStoredAuthReturnUrl.mock.calls[0]?.[1]()).toBe(false)
  expect(mocks.replace).not.toHaveBeenCalled()
})

it.each(['/calendar?import=1', '/calendar?mode=review'])('returns a reactivated account to %s', async (returnUrl) => {
  mocks.completeGoogleAuthFromUrl.mockResolvedValue({ token: 'access', refreshToken: 'refresh',
    userId: 'user-1', name: 'A', email: 'a@example.com', wasReactivated: true })
  mocks.getStoredAuthReturnUrl.mockResolvedValue(returnUrl)
  await mountCallback()
  await vi.waitFor(() => expect(mocks.callbackState).toBe('account'))
  await TestRenderer.act(async () => { mocks.continueAccount?.(); await Promise.resolve() })
  await vi.waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(returnUrl))
  expect(mocks.clearStoredAuthReturnUrl).toHaveBeenCalledWith('attempt-1', expect.any(Function))
})

it.each([false, true])('leaves the owning callback on an allowed explicit route, reactivated=%s', async (reactivated) => {
  mocks.completeGoogleAuthFromUrl.mockResolvedValue({ token: 'access', refreshToken: 'refresh',
    userId: 'user-1', name: 'A', email: 'a@example.com', wasReactivated: reactivated })
  mocks.getStoredAuthReturnUrl.mockResolvedValue(null)
  await mountCallback()
  if (reactivated) {
    expect(mocks.callbackState).toBe('account')
    await TestRenderer.act(async () => { mocks.continueAccount?.(); await Promise.resolve() })
  }
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith('/(tabs)')
  expect(mocks.getSessionGeneration().epoch).toBe(1)
  expect(mocks.clearStoredAuthReturnUrl).toHaveBeenCalledWith('attempt-1', expect.any(Function))
  expect(mocks.replace).not.toHaveBeenCalledWith('/')
})

it.each(['/', '/?source=login', '/login', '/auth-callback?code=old', '/(onboarding)', '//evil.example'])
('rejects a return URL that cannot leave the signed-in callback: %s', async (returnUrl) => {
  mocks.getStoredAuthReturnUrl.mockResolvedValue(returnUrl)
  await mountCallback()
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
    returnUrl === '/?source=login' ? '/(tabs)?source=login' : '/(tabs)',
  )
})

it.each(['access_denied', 'cancel', 'dismiss'])('shows a person who left the consent screen with %s as a cancel, not as a failure', async (error) => {
  mocks.callbackParams = { error }
  await mountCallback()
  await vi.waitFor(() => expect(mocks.callbackState).toBe('cancelled'))
  expect(mocks.login).not.toHaveBeenCalled()
})

it('shows a provider error that is not a cancel as a failure', async () => {
  mocks.callbackParams = { error: 'server_error' }
  await mountCallback()
  await vi.waitFor(() => expect(mocks.callbackState).toBe('failed'))
})
