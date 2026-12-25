import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { ServiceWorkerBridge } from '@/components/service-worker-bridge'
import { LoginContent } from '@/app/(auth)/login/login-content'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, fireEvent, renderHook, waitFor } from '@testing-library/react'

import { useLoginFlow } from '@/app/(auth)/login/use-login-flow'
import { advanceSessionEpoch } from '@/lib/session-epoch'
import { POST as verifyCodeRoute } from '@/app/api/auth/verify-code/route'
import { setSessionCookies } from '@/lib/auth-api'
import { resolveSessionTokens } from '@/lib/auth-api'
import { hydrateProfilePresentation } from '@/lib/profile-presentation'
import { applyThemeTokensToDOM } from '@/lib/theme-dom'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { buildOnboardingHabitInput, buildOnboardingScheduleFromPhrase } from '@orbit/shared/utils'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { jsonResponse, requestBodyFor, toUrlString, typeCode, type LoginFetch } from '../support/login-flow'

vi.mock('@/lib/auth-api', () => ({
  ACCOUNT_ID_HEADER: 'x-account-id',
  getAccountIdFromToken: vi.fn(() => null),
  AUTH_COOKIE: 'auth_token',
  REFRESH_COOKIE: 'refresh_token',
  resolveSessionTokens: vi.fn(),
  setSessionCookies: vi.fn(),
}))

const mocks = vi.hoisted(() => ({
  search: '',
  authenticated: false,
  authListeners: new Set<() => void>(),
  language: 'en',
  translate: (key: string) => key,
  isOnline: true,
  reducedMotion: true,
  setAuth: vi.fn(),
  showError: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
  confirmSessionRefreshFailure: vi.fn().mockResolvedValue(undefined),
  recoverSessionRefreshFailure: vi.fn().mockResolvedValue(undefined),
  assign: vi.fn(),
}))

vi.mock('@/app/actions/chat', () => ({ reportProactiveOpened: vi.fn() }))

vi.mock('next-intl', () => ({
  useTranslations: () => mocks.translate,
  useLocale: () => mocks.language,
}))

vi.mock('motion/react', async (original) => ({
  ...await original<typeof import('motion/react')>(),
  useReducedMotion: () => mocks.reducedMotion,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(mocks.search),
}))

vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: mocks.showError }) }))

vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: mocks.isOnline }) }))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: Object.assign(() => ({ setAuth: mocks.setAuth, isAuthenticated: mocks.authenticated }), {
    subscribe: (listener: () => void) => { mocks.authListeners.add(listener); return () => { mocks.authListeners.delete(listener) } },
    getState: () => ({
      isAuthenticated: mocks.authenticated,
      confirmSessionRefreshFailure: mocks.confirmSessionRefreshFailure,
      recoverSessionRefreshFailure: mocks.recoverSessionRefreshFailure,
    }),
  }),
  getHeldAccountId: () => null,
  withCookieSettingLogin: (task: () => Promise<unknown>) => task(),
}))

vi.mock('@/lib/profile-presentation', () => ({
  hydrateProfilePresentation: vi.fn().mockResolvedValue(null),
}))

const loginResponse = {
  token: 'access-token',
  refreshToken: 'refresh-token',
  userId: 'user-1',
  name: 'Ada',
  email: 'user@test.com',
  wasReactivated: false,
}

const fetchMock: LoginFetch = vi.fn()
const requestedUrls = () => fetchMock.mock.calls.map(([input]) => toUrlString(input))

interface VerifyOutcome {
  body: unknown
  status: number
}

function wireAuthNetwork(verify: VerifyOutcome = { body: loginResponse, status: 200 }) {
  fetchMock.mockImplementation((input) => {
    const url = toUrlString(input)
    if (url.includes('/api/auth/send-code')) return Promise.resolve(jsonResponse({}))
    if (url.includes('/api/auth/verify-code')) {
      return Promise.resolve(jsonResponse(verify.body, verify.status))
    }
    return Promise.reject(new Error(`unexpected auth fetch: ${url}`))
  })
}

function setNavigatorOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value })
}

async function advanceToCodeStep(result: { current: ReturnType<typeof useLoginFlow> }) {
  act(() => result.current.setEmail('user@test.com'))
  await act(async () => {
    await result.current.sendCode()
  })
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.clearAllMocks()
  mocks.language = 'en'
  mocks.translate = (key: string) => key
  mocks.search = ''
  mocks.isOnline = true
  mocks.authenticated = false
  mocks.setAuth.mockReset()
  mocks.reducedMotion = true
  setNavigatorOnline(true)
  localStorage.clear()
  sessionStorage.clear()
  document.cookie = 'referral_code=;max-age=0;path=/'
  wireAuthNetwork()
})

it('reports the session of the auth store as signed in, so the sign-in surface reads no store of its own', () => {
  expect(renderHook(() => useLoginFlow()).result.current.signedIn).toBe(false)
  mocks.authenticated = true
  expect(renderHook(() => useLoginFlow()).result.current.signedIn).toBe(true)
})

describe('Google sign in', () => {
  it('starts through the BFF and preserves the destination', () => {
    vi.stubGlobal('location', { assign: mocks.assign })
    const { result } = renderHook(() => useLoginFlow())

    act(() => { result.current.signInWithGoogle() })

    expect(mocks.assign).toHaveBeenCalledWith('/api/auth/google/start?purpose=signin')
    expect(sessionStorage.getItem('auth_return_url')).toBe('/')
  })
})

it('starts Google sign in through the BFF and preserves the destination', async () => {
  vi.stubGlobal('location', { assign: mocks.assign })
  vi.stubEnv('API_BASE', 'https://api.example.test')
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.example.test')
  vi.mocked(resolveSessionTokens).mockResolvedValue({
    token: null, expiresAt: null, refreshed: false, refreshFailed: false,
  })
  const response = await proxy(new NextRequest('https://app.example.test/habits/new?title=Beber%20%C3%A1gua'))
  mocks.search = new URL(response.headers.get('location')!).search
  const { result } = renderHook(() => useLoginFlow())

  act(() => { result.current.signInWithGoogle() })

  expect(mocks.assign).toHaveBeenCalledWith('/api/auth/google/start?purpose=signin')
  expect(sessionStorage.getItem('auth_return_url')).toBe('/habits/new?title=Beber%20%C3%A1gua')
})

it.each([
  ['orbit', 'open'], ['orbit', 'proactive'], ['astra', 'open'], ['astra', 'proactive'],
] as const)('keeps the conversation entry %s=%s from the anonymous notification redirect through Google sign-in, written as the orbit form', (name, entry) => {
  vi.stubGlobal('location', { assign: mocks.assign })
  mocks.search = `${name}=${entry}&returnUrl=%2F`
  const { result } = renderHook(() => useLoginFlow())
  act(() => { result.current.signInWithGoogle() })
  expect(sessionStorage.getItem('auth_return_url')).toBe(`/?orbit=${entry}`)
})

it.each(['/profile', '/chat'])('carries the destination of a notification clicked while signed out through Google sign in (%s)', (url) => {
  vi.stubGlobal('location', { assign: mocks.assign })
  mocks.search = `notificationUrl=${encodeURIComponent(url)}&returnUrl=%2F`
  const { result } = renderHook(() => useLoginFlow())

  act(() => { result.current.signInWithGoogle() })

  expect(sessionStorage.getItem('auth_return_url')).toBe(url === '/chat' ? '/?orbit=proactive' : url)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('carries an anonymous onboarding push through the proxy and code login return', async () => {
  window.history.replaceState(null, '', '/onboarding?notificationUrl=%2Fchat')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const bridge = render(React.createElement(QueryClientProvider, { client }, React.createElement(ServiceWorkerBridge)))
  expect(mocks.push).toHaveBeenCalledWith('/?orbit=proactive')
  expect(requestedUrls()).not.toContainEqual(expect.stringContaining(API.proactive.current))
  const destination = mocks.push.mock.calls[0]![0] as string
  const response = await proxy(new NextRequest(new URL(destination, 'https://app.useorbit.org')))
  const login = new URL(response.headers.get('location')!)
  expect(login.pathname).toBe('/login')
  expect(login.searchParams.get('returnUrl')).toBe('/?orbit=proactive')
  bridge.unmount()
  mocks.push.mockClear()
  mocks.search = login.searchParams.toString()
  const { result } = renderHook(() => useLoginFlow())
  await advanceToCodeStep(result)
  await act(async () => { await result.current.verifyCode('123456') })
  expect(mocks.setAuth).toHaveBeenCalledWith(loginResponse)
  expect(mocks.push).toHaveBeenCalledWith('/?orbit=proactive')
  expect(requestedUrls()).not.toContainEqual(expect.stringContaining(API.proactive.current))
  client.clear()
  window.history.replaceState(null, '', '/')
})

describe('the saved plan on the sign-in step', () => {
  afterEach(() => {
    useOnboardingDraftStore.setState({ habits: [], onboardingLocallyDone: false })
    mocks.search = ''
  })

  it.each([
    { name: 'a reopen after onboarding ended here', search: '', habits: 1, locallyDone: true, shown: true },
    { name: 'the arrival from onboarding', search: 'from=onboarding', habits: 1, locallyDone: false, shown: true },
    { name: 'a skip that saved no habit', search: 'from=onboarding', habits: 0, locallyDone: true, shown: false },
    { name: 'a plain sign-in with a draft', search: '', habits: 1, locallyDone: false, shown: false },
  ])('$name shows the plan: $shown', ({ search, habits, locallyDone, shown }) => {
    mocks.search = search
    useOnboardingDraftStore.setState({ habits: Array.from({ length: habits }, () => buildOnboardingHabitInput({ sentence: 'Walk every day', locale: 'en', emoji: '', reminderEnabled: false, schedule: buildOnboardingScheduleFromPhrase('Walk every day', 'en') })), onboardingLocallyDone: locallyDone })
    const { result } = renderHook(() => useLoginFlow())
    expect(result.current.fromOnboarding).toBe(shown)
  })
})

describe('useLoginFlow send-code step', () => {
  it('rejects an invalid email through the real validator without hitting the network', async () => {
    const { result } = renderHook(() => useLoginFlow())

    act(() => result.current.setEmail('not-an-email'))
    await act(async () => {
      await result.current.sendCode()
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.errorMessage).toBe('auth.errors.invalidEmail')
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(result.current.step).toBe('email')
  })

  it('blocks sending while the browser is offline', async () => {
    setNavigatorOnline(false)
    const { result } = renderHook(() => useLoginFlow())

    act(() => result.current.setEmail('user@test.com'))
    await act(async () => {
      await result.current.sendCode()
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(mocks.showError).not.toHaveBeenCalled()
    expect(result.current.step).toBe('email')
  })

  it('posts the email, advances to the code step, and starts the resend countdown', async () => {
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)

    expect(requestBodyFor(fetchMock, '/api/auth/send-code')).toEqual({ email: 'user@test.com', language: 'en' })
    expect(result.current.step).toBe('code')
    expect(result.current.successMessage).toBe('auth.codeSent')
    expect(result.current.canResend).toBe(false)
    expect(result.current.resendCountdown).toBe(60)
    expect(result.current.errorMessage).toBeNull()
  })
})

describe('useLoginFlow verify-code success', () => {
  it.each([
    ['/habits/new?title=X', '/habits/new?title=X'],
    ['/habits/new?title=Beber%20%C3%A1gua&tag=one&tag=two', '/habits/new?title=Beber%20%C3%A1gua&tag=one&tag=two'],
    ['/?date=2026-10-03', '/?date=2026-10-03'],
    ['/habits/new?title=X#draft', '/habits/new?title=X'],
    ['/habits/new?returnUrl=https%3A%2F%2Fevil.example&googleError=1&email=other%40example.com&code=123456',
      '/habits/new?returnUrl=https%3A%2F%2Fevil.example&googleError=1&email=other%40example.com&code=123456'],
  ])('returns a signed-out request for %s to %s after sign in', async (requestedPath, destination) => {
    vi.stubEnv('API_BASE', 'https://api.example.test')
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://app.example.test')
    vi.mocked(resolveSessionTokens).mockResolvedValue({
      token: null, expiresAt: null, refreshed: false, refreshFailed: false,
    })
    const response = await proxy(new NextRequest(`https://app.example.test${requestedPath}`))
    const loginUrl = new URL(response.headers.get('location')!)
    mocks.search = loginUrl.search
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    await act(async () => { await result.current.verifyCode('123456') })

    expect(mocks.push).toHaveBeenCalledExactlyOnceWith(destination)
    expect([...loginUrl.searchParams.keys()]).toEqual(['returnUrl'])
    expect(result.current.errorMessage).toBeNull()
    expect(requestBodyFor(fetchMock, '/api/auth/verify-code')).toMatchObject({ email: 'user@test.com' })
  })

  it('verifies the code, stores the session, and redirects to a safe returnUrl', async () => {
    mocks.search = 'returnUrl=/dashboard'
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    await act(async () => {
      await result.current.verifyCode('123456')
    })

    expect(requestBodyFor(fetchMock, '/api/auth/verify-code')).toEqual({
      email: 'user@test.com',
      code: '123456',
      language: 'en',
    })
    expect(mocks.setAuth).toHaveBeenCalledWith(loginResponse)
    expect(mocks.push).toHaveBeenCalledWith('/dashboard')
    expect(result.current.isSubmitting).toBe(false)
  })

  it.each([
    ['orbit', 'open'], ['orbit', 'proactive'], ['astra', 'open'], ['astra', 'proactive'],
  ] as const)('keeps the conversation entry %s=%s from the anonymous notification redirect after code verification, written as the orbit form', async (name, entry) => {
    mocks.search = `${name}=${entry}&returnUrl=%2F`
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    await act(async () => { await result.current.verifyCode('123456') })
    expect(mocks.push).toHaveBeenCalledWith(`/?orbit=${entry}`)
  })

  it('returns to the destination of a notification clicked while signed out', async () => {
    mocks.search = 'notificationUrl=%2Fprogress&returnUrl=%2F'
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    await act(async () => {
      await result.current.verifyCode('123456')
    })

    expect(mocks.push).toHaveBeenCalledWith('/progress')
  })

  it.each(['%2F%2Fevil.example', 'https%3A%2F%2Fevil.example', '%2Fsocial%2Fx'])(
    'ignores a notification destination the shared rule rejects (%s)',
    async (notificationUrl) => {
      mocks.search = `notificationUrl=${notificationUrl}&returnUrl=%2Fdashboard`
      const { result } = renderHook(() => useLoginFlow())

      await advanceToCodeStep(result)
      await act(async () => {
        await result.current.verifyCode('123456')
      })

      expect(mocks.push).toHaveBeenCalledWith('/dashboard')
    },
  )

  it.each(['//evil.example.com', 'https://evil.example.com', 'https://evil.example.com/habits/new?title=X', '/\\evil.example.com', '/\t/evil.example.com', '/login', '/auth-callback'])(
    'rejects an unsafe returnUrl %s and redirects home instead', async (returnUrl) => {
      mocks.search = new URLSearchParams({ returnUrl }).toString()
      const { result } = renderHook(() => useLoginFlow())

      await advanceToCodeStep(result)
      await act(async () => {
        await result.current.verifyCode('123456')
      })

      expect(mocks.push).toHaveBeenCalledWith('/')
    },
  )

  it('applies a referral cookie and surfaces the reactivation message on success', async () => {
    document.cookie = 'referral_code=friend-42'
    wireAuthNetwork({ body: { ...loginResponse, wasReactivated: true }, status: 200 })
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    await act(async () => {
      await result.current.verifyCode('123456')
    })

    expect(requestBodyFor(fetchMock, '/api/auth/verify-code')).toMatchObject({ referralCode: 'friend-42' })
    expect(result.current.accountBack).toMatchObject({ wasReactivated: true })
    expect(mocks.push).not.toHaveBeenCalled()
    await act(async () => result.current.continueAccount())
    expect(mocks.push).toHaveBeenCalledWith('/')
  })

  it('auto-submits once six digits are entered and completes the session', async () => {
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    typeCode(result, '246810')

    await waitFor(() => expect(mocks.setAuth).toHaveBeenCalledWith(loginResponse))
    expect(requestBodyFor(fetchMock, '/api/auth/verify-code')).toMatchObject({ code: '246810' })
    expect(mocks.push).toHaveBeenCalledTimes(1)
  })
})

it.each(['dark', 'light'] as const)('persists the account %s launch mode before navigating from the acceptance email link', async mode => {
  const realPresentation = await vi.importActual<typeof import('@/lib/profile-presentation')>('@/lib/profile-presentation')
  vi.mocked(hydrateProfilePresentation).mockImplementationOnce(realPresentation.hydrateProfilePresentation)
  const initial = mode === 'dark' ? 'light' : 'dark'
  applyThemeTokensToDOM('orange', initial)
  let acknowledge!: () => void
  const saved = new Promise<void>(resolve => { acknowledge = resolve })
  let storedMode = initial
  const nativeReport = vi.fn(async () => {
    const reported = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    await saved
    storedMode = reported
  })
  vi.stubGlobal('__ORBIT_DESKTOP_LAUNCH__', nativeReport)
  const profile = createMockProfile({ themePreference: mode })
  const { token: _token, refreshToken: _refreshToken, ...verified } = loginResponse
  fetchMock.mockImplementation(input => Promise.resolve(jsonResponse(
    toUrlString(input) === '/api/profile' ? profile : verified,
  )))
  mocks.search = new URLSearchParams({ email: loginResponse.email, code: '741852' }).toString()
  render(React.createElement(LoginContent))
  await waitFor(() => expect(nativeReport).toHaveBeenCalledOnce())
  expect(document.documentElement).toHaveClass(mode)
  expect(storedMode).toBe(initial)
  expect(mocks.push).not.toHaveBeenCalled()
  expect(mocks.assign).not.toHaveBeenCalled()
  await act(async () => { acknowledge(); await saved })
  await waitFor(() => expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/'))
  expect(storedMode).toBe(mode)
})

describe('useLoginFlow verify-code failure', () => {
  it('maps a 401 to the unauthorized message and clears the entered code for retry', async () => {
    wireAuthNetwork({ body: { error: 'Unauthorized' }, status: 401 })
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    typeCode(result, '111111')

    await waitFor(() => expect(result.current.errorMessage).toBe('auth.errors.unauthorized'))
    expect(mocks.setAuth).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
    expect(result.current.step).toBe('code')
    expect(result.current.codeDigits.join('')).toBe('111111')
  })

  it('maps a 5xx failure to the server-error message', async () => {
    wireAuthNetwork({ body: null, status: 503 })
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    await act(async () => {
      await result.current.verifyCode('123456')
    })

    expect(result.current.errorMessage).toBe('auth.errors.unknownError')
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })

  it('maps a recognized backend error string to its specific message', async () => {
    wireAuthNetwork({ body: { error: 'Invalid verification code' }, status: 400 })
    const { result } = renderHook(() => useLoginFlow())

    await advanceToCodeStep(result)
    await act(async () => {
      await result.current.verifyCode('123456')
    })

    expect(result.current.errorMessage).toBe('auth.errors.invalidCode')
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })
})

describe('auth state recovery', () => {
  it.each(['success', 'failure'])('tracks the pending resend through %s without replaying verification', async (outcome) => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    await act(async () => vi.advanceTimersByTime(60_000))
    let settle!: (response: Response) => void
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => { settle = resolve }))
    let pending!: Promise<void>
    act(() => { pending = result.current.resendCode() })
    expect(result.current).toMatchObject({ isSubmitting: true, isResending: true })
    const calls = fetchMock.mock.calls.length
    await act(async () => { await result.current.resendCode(); await result.current.verifyCode('123456') })
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    await act(async () => { settle(jsonResponse({}, outcome === 'success' ? 200 : 503)); await pending })
    expect(result.current).toMatchObject({ isSubmitting: false, isResending: false })
    expect(result.current.errorKey).toBe(outcome === 'success' ? null : 'auth.errors.sendFailed')
    expect(result.current.successMessage).toBe(outcome === 'success' ? 'auth.codeResent' : null)
    expect(mocks.setAuth).not.toHaveBeenCalled()
    unmount()
  })

  it.each([429, 500, 503])('keeps the address and one send failure for HTTP %s', async (status) => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Request failed' }, status))
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    expect(result.current.step).toBe('email')
    expect(result.current.email).toBe('user@test.com')
    expect(result.current.errorKey).toBe('auth.errors.sendFailed')
    expect(mocks.showError).not.toHaveBeenCalled()
  })

  it('keeps the same send failure after a thrown network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('network disconnected'))
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    expect(result.current.errorKey).toBe('auth.errors.sendFailed')
    expect(result.current.email).toBe('user@test.com')
  })

  it('completes a valid email link once through the ordinary verification request', async () => {
    mocks.search = 'email=user%40test.com&code=123456'
    const { result } = renderHook(() => useLoginFlow())
    expect(result.current.step).toBe('code')
    expect(result.current.codeDigits.join('')).toBe('123456')
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => toUrlString(url).includes('/api/auth/verify-code')).length).toBe(1))
    await waitFor(() => expect(mocks.setAuth).toHaveBeenCalledTimes(1))
  })

  it('deduplicates the sixth digit and a simultaneous verify action', async () => {
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    await act(async () => {
      result.current.onCodeChange('123456')
      await result.current.verifyCode('123456')
    })
    expect(fetchMock.mock.calls.filter(([url]) => typeof url === 'string' && url.includes('verify-code'))).toHaveLength(1)
  })

  it('locks after three wrong codes, retains the address lock, and allows another address', async () => {
    wireAuthNetwork({ body: { error: 'Invalid verification code' }, status: 400 })
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    for (const code of ['111111', '222222', '333333']) {
      await act(async () => { result.current.onCodeChange(code) })
    }
    expect(result.current.codeFailure).toBe('locked')
    expect(result.current.lockCountdown).toBe(900)
    expect(result.current.codeDigits.join('')).toBe('333333')
    const calls = fetchMock.mock.calls.length
    await act(async () => { await result.current.verifyCode('444444'); await result.current.resendCode() })
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    act(() => result.current.backToEmail())
    act(() => result.current.setEmail('other@test.com'))
    await act(async () => result.current.sendCode())
    expect(result.current.step).toBe('code')
    expect(result.current.codeFailure).toBeNull()
    act(() => result.current.backToEmail())
    act(() => result.current.setEmail('USER@test.com'))
    const before = fetchMock.mock.calls.length
    await act(async () => result.current.sendCode())
    expect(result.current.codeFailure).toBe('locked')
    expect(fetchMock).toHaveBeenCalledTimes(before)
  })

  it('allows verification after the observed lock elapses without automatic replay', async () => {
    vi.useFakeTimers()
    wireAuthNetwork({ body: { error: 'Invalid verification code' }, status: 400 })
    const { result, unmount } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    for (const code of ['111111', '222222', '333333']) await act(async () => result.current.verifyCode(code))
    expect(result.current.codeFailure).toBe('locked')
    const calls = fetchMock.mock.calls.length
    await act(async () => vi.advanceTimersByTime(900_000))
    expect(result.current.codeFailure).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(calls)
    wireAuthNetwork()
    await act(async () => result.current.verifyCode('123456'))
    expect(mocks.setAuth).toHaveBeenCalledTimes(1)
    await act(async () => result.current.resendCode())
    expect(result.current.codeFailure).toBeNull()
    expect(result.current.successMessage).toBe('auth.codeResent')
    expect(result.current.resendCountdown).toBe(60)
    unmount()
  })
  it('lets the server decide retries after a reload with an unknown lock deadline', async () => {
    wireAuthNetwork({ body: { error: 'Too many attempts. Try again in 15 minutes' }, status: 400 })
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    await act(async () => result.current.verifyCode('123456'))
    expect(result.current.codeFailure).toBe('locked')
    const calls = fetchMock.mock.calls.length
    await act(async () => result.current.verifyCode('123456'))
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1)
    wireAuthNetwork()
    await act(async () => result.current.verifyCode('123456'))
    expect(mocks.setAuth).toHaveBeenCalledTimes(1)
  })
})


describe('field validation responses', () => {
  it.each(['en', 'pt-BR'] as const)('retains %s server copy and paired codes', async (language) => {
    const { verificationValidationResponses } = await import('@orbit/shared/test-support/validation-fixtures')
    const payload = verificationValidationResponses[language]
    wireAuthNetwork({ body: payload, status: 400 })
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    await act(() => result.current.verifyCode('123456'))
    expect(result.current).toMatchObject({ codeFieldError: payload.errors.Code.join('\n'), validationErrorDetails: payload.errorDetails, codeFailure: null })
  })

  it('makes the format code available when five digits are submitted', async () => {
    const { result } = renderHook(() => useLoginFlow())
    await advanceToCodeStep(result)
    await act(() => result.current.verifyCode('12345'))
    expect(result.current).toMatchObject({ errorMessage: 'auth.errors.codeFormat', validationCode: 'VALIDATION_VERIFICATION_CODE_FORMAT', codeFailure: null })
  })

  it('shows legacy email validation beside the email field', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ errors: { Email: ['Legacy email failure'] } }, 400))
    const { result } = renderHook(() => useLoginFlow())
    act(() => result.current.setEmail('user@test.com'))
    await act(() => result.current.sendCode())
    expect(result.current).toMatchObject({ emailFieldError: 'Legacy email failure' })
    act(() => result.current.setEmail('corrected@test.com'))
    expect(result.current.emailFieldError).toBeUndefined()
  })
})


it.each(['en', 'pt-BR'] as const)('shows the five-digit format error in the mounted %s login form', async (language) => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import(`@orbit/shared/i18n/${language}.json`)).default
  const translate = createTranslator({ locale: language, messages })
  mocks.language = language
  mocks.translate = translate
  render(React.createElement(LoginContent))
  fireEvent.change(screen.getByRole('textbox', { name: translate('auth.email') }), { target: { value: 'user@test.com' } })
  fireEvent.click(screen.getByRole('button', { name: translate('auth.sendCode') }))
  const code = await screen.findByRole('textbox', { name: translate('auth.verificationCode') })
  fireEvent.change(code, { target: { value: '12345' } })
  fireEvent.blur(code)
  expect(code).toHaveAttribute('aria-invalid', 'true')
  expect(document.getElementById(code.getAttribute('aria-describedby') ?? '')).toHaveTextContent(translate('auth.errors.codeFormat'))
  const verifyCalls = () => fetchMock.mock.calls.filter(([input]) => toUrlString(input).includes('verify-code')).length
  expect(verifyCalls()).toBe(0)
  fireEvent.click(screen.getByRole('button', { name: translate('auth.verify') }))
  expect(verifyCalls(), 'a code of five digits is never sent').toBe(0)
  expect(code).toHaveAttribute('aria-invalid', 'true')
  fireEvent.change(code, { target: { value: '1234' } })
  expect(code).not.toHaveAttribute('aria-invalid')
})


it.each([
  { step: 'email', mixed: true }, { step: 'code', mixed: true },
  { step: 'email', mixed: false }, { step: 'code', mixed: false },
])('keeps unmapped validation visible in the owning $step form (mixed: $mixed)', async ({ step, mixed }) => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  mocks.translate = createTranslator({ locale: 'en', messages }) as typeof mocks.translate
  render(React.createElement(LoginContent))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'user@test.com' } })
  if (step === 'code') {
    fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
    await screen.findByRole('textbox', { name: mocks.translate('auth.verificationCode') })
  }
  const field = step === 'email' ? 'Email' : 'Code'
  const other = 'Other'
  fetchMock.mockResolvedValue(jsonResponse({ errors: { ...(mixed ? { [field]: ['Field failure'] } : {}), [other]: ['Other failure', 'Second failure'] } }, 400))
  const input = screen.getByRole('textbox')
  if (step === 'email') fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
  else fireEvent.change(input, { target: { value: '123456' } })
  if (mixed) await waitFor(() => expect(input).toHaveAccessibleDescription('Field failure'))
  else await waitFor(() => expect(screen.getByText('Other failure', { exact: false })).toBeInTheDocument())
  expect(screen.getByText('Other failure', { exact: false })).toHaveTextContent('Other failure Second failure')
  if (mixed) await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveValue(step === 'email' ? 'user@test.com' : '123456')
  fetchMock.mockResolvedValue(jsonResponse({ errors: { [other]: ['Unknown first', 'Unknown second'] } }, 400))
  fireEvent.change(input, { target: { value: step === 'email' ? 'corrected@test.com' : '123457' } })
  if (step === 'email') fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
  await waitFor(() => expect(screen.getByText('Unknown first', { exact: false })).toHaveTextContent('Unknown first Unknown second'))
  expect(input).not.toHaveAttribute('aria-invalid')
})


it.each([
  { step: 'email', mixed: true }, { step: 'code', mixed: true },
  { step: 'email', mixed: false }, { step: 'code', mixed: false },
])('recovers from pending validation in the owning $step form (mixed: $mixed)', async ({ step, mixed }) => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  mocks.translate = createTranslator({ locale: 'en', messages }) as typeof mocks.translate
  render(React.createElement(React.Fragment, {}, React.createElement(LoginContent), React.createElement('button', {}, 'Another action')))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'user@test.com' } })
  if (step === 'code') {
    fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
    await screen.findByRole('textbox', { name: mocks.translate('auth.verificationCode') })
  }
  const field = step === 'email' ? 'Email' : 'Code'
  const value = step === 'email' ? 'user@test.com' : '123456'
  const correctedValue = step === 'email' ? 'corrected@test.com' : '123457'
  const intermediateValue = step === 'email' ? 'corrected@test.com' : '12345'
  const errors = { ...(mixed ? { [field]: ['Field failure'] } : {}), Other: ['Other failure', 'Second failure'] }
  const input = screen.getByRole('textbox')
  const away = screen.getByRole('button', { name: 'Another action' })
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let resolveValidation!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { resolveValidation = resolve }))
    fireEvent.change(input, { target: { value } })
    if (step === 'email') fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
    await waitFor(() => expect(input).toBeDisabled())
    act(() => away.focus())
    expect(away).toHaveFocus()
    resolveValidation(jsonResponse({ errors }, 400))
    await waitFor(() => expect(input).toBeEnabled())
    if (mixed) {
      await waitFor(() => expect(input).toHaveAccessibleDescription('Field failure'))
      await waitFor(() => expect(input).toHaveFocus())
    } else {
      expect(input).not.toHaveAttribute('aria-invalid')
      expect(away).toHaveFocus()
    }
    expect(screen.getByText('Other failure', { exact: false })).toHaveTextContent('Other failure Second failure')
    expect(screen.getByText('Other failure', { exact: false })).toHaveAttribute('role', 'status')
    expect(input).toHaveValue(value)
    if (attempt === 0) {
      fireEvent.change(input, { target: { value: intermediateValue } })
      expect(input).not.toHaveAttribute('aria-invalid')
      expect(screen.queryByText('Other failure', { exact: false })).not.toBeInTheDocument()
    }
  }
  fetchMock.mockResolvedValueOnce(jsonResponse({ errors: { Other: ['Unknown first', 'Unknown second'] } }, 400))
  fireEvent.change(input, { target: { value: correctedValue } })
  if (step === 'email') fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
  await waitFor(() => expect(screen.getByText('Unknown first', { exact: false })).toHaveTextContent('Unknown first Unknown second'))
  expect(input).not.toHaveAttribute('aria-invalid')
  expect(input).toHaveValue(correctedValue)
})


it('keeps the general announcement region stable when verification returns email validation', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  mocks.translate = createTranslator({ locale: 'en', messages }) as typeof mocks.translate
  render(React.createElement(LoginContent))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'user@test.com' } })
  fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
  const code = await screen.findByRole('textbox', { name: mocks.translate('auth.verificationCode') })
  const generalRegion = screen.getAllByRole('status').at(-1)
  expect(generalRegion).toBeEmptyDOMElement()
  fetchMock.mockResolvedValue(jsonResponse({ errors: { Email: ['Email failure'], Other: ['Other failure', 'Second failure'] } }, 400))
  fireEvent.change(code, { target: { value: '123456' } })
  const email = await screen.findByRole('textbox', { name: mocks.translate('auth.email') })
  expect(email).toHaveAccessibleDescription('Email failure')
  await waitFor(() => expect(email).toHaveFocus())
  expect(email).toHaveValue('user@test.com')
  expect(screen.getByText('Other failure', { exact: false })).toBe(generalRegion)
  expect(generalRegion).toHaveTextContent('Other failure Second failure')
})


it.each([true, false])('recovers email focus after pending verification validation (reduced motion: %s)', async (reducedMotion) => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  mocks.translate = createTranslator({ locale: 'en', messages }) as typeof mocks.translate
  mocks.reducedMotion = reducedMotion
  render(React.createElement(React.Fragment, {}, React.createElement(LoginContent), React.createElement('button', {}, 'Another action')))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'user@test.com' } })
  const generalRegion = screen.getAllByRole('status').at(-1)
  expect(generalRegion).toBeEmptyDOMElement()
  for (let attempt = 0; attempt < 2; attempt += 1) {
    fireEvent.click(screen.getByRole('button', { name: mocks.translate('auth.sendCode') }))
    const code = await screen.findByRole('textbox', { name: mocks.translate('auth.verificationCode') })
    let resolveValidation!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { resolveValidation = resolve }))
    fireEvent.change(code, { target: { value: '123456' } })
    await waitFor(() => expect(code).toBeDisabled())
    const away = screen.getByRole('button', { name: 'Another action' })
    act(() => away.focus())
    expect(away).toHaveFocus()
    resolveValidation(jsonResponse({ errors: { Email: ['Email failure'], Other: ['Other failure', 'Second failure'] } }, 400))
    const email = await screen.findByRole('textbox', { name: mocks.translate('auth.email') })
    await waitFor(() => expect(email).toBeEnabled())
    expect(code).not.toBeInTheDocument()
    expect(email).toHaveAccessibleDescription('Email failure')
    await waitFor(() => expect(email).toHaveFocus())
    expect(email).toHaveValue(attempt === 0 ? 'user@test.com' : 'corrected@test.com')
    expect(screen.getByText('Other failure', { exact: false })).toBe(generalRegion)
    expect(generalRegion).toHaveTextContent('Other failure Second failure')
    if (attempt === 0) {
      fireEvent.change(email, { target: { value: 'corrected@test.com' } })
      expect(email).not.toHaveAttribute('aria-invalid')
      expect(generalRegion).toBeEmptyDOMElement()
    }
  }
})

it('returns focus to the editable OTP after a pending wrong-code rejection', async () => {
  const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  mocks.translate = Object.assign((key: string) => key, { rich: createTranslator({ locale: 'en', messages }).rich })
  let rejectCode!: () => void
  fetchMock.mockImplementation((input) => toUrlString(input).includes('/api/auth/send-code')
    ? Promise.resolve(jsonResponse({}))
    : new Promise<Response>((resolve) => { rejectCode = () => resolve(jsonResponse({ errorCode: 'INVALID_VERIFICATION_CODE' }, 400)) }))
  render(React.createElement(React.Fragment, {}, React.createElement(LoginContent), React.createElement('button', {}, 'Another action')))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'user@test.com' } })
  fireEvent.click(screen.getByRole('button', { name: 'auth.sendCode' }))
  const code = await screen.findByRole('textbox', { name: 'auth.verificationCode' })
  fireEvent.change(code, { target: { value: '123456' } })
  await waitFor(() => expect(code).toBeDisabled())
  const away = screen.getByRole('button', { name: 'Another action' })
  act(() => away.focus())
  expect(away).toHaveFocus()
  await act(async () => rejectCode())
  await waitFor(() => expect(code).toBeEnabled())
  expect(code).toHaveAttribute('aria-invalid', 'true')
  await waitFor(() => expect(code).toHaveFocus())
})

describe('email-link attempt ownership', () => {
  const link = (email = 'user@test.com', code = '123456') => new URLSearchParams({ email, code, returnUrl: '/progress' }).toString()
  const verificationCount = () => fetchMock.mock.calls.filter(([url]) => toUrlString(url).includes('/api/auth/verify-code')).length

  it('shows the loading button of an unsent link again after a lost connection, and verifies it once with the next token', async () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key')
    mocks.search = link()
    window.history.replaceState(null, '', `/login?${mocks.search}`)
    const { result, rerender } = renderHook(() => useLoginFlow())
    expect(result.current.awaitsCheck).toBe(true)
    mocks.isOnline = false
    rerender()
    expect(result.current.awaitsCheck).toBe(false)
    mocks.isOnline = true
    rerender()
    expect(result.current.awaitsCheck).toBe(true)
    expect(verificationCount()).toBe(0)
    act(() => result.current.onTurnstileToken('fresh-widget-token'))
    await waitFor(() => expect(verificationCount()).toBe(1))
  })

  it('waits for protection, strips the secret, and ignores rerendered and repeated deliveries', async () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key')
    mocks.search = link()
    window.history.replaceState(null, '', `/login?${mocks.search}`)
    const { result, rerender } = renderHook(() => useLoginFlow())
    expect(verificationCount()).toBe(0)
    expect(new URL(window.location.href).searchParams.has('code')).toBe(false)
    expect(new URL(window.location.href).searchParams.has('email')).toBe(false)
    expect(JSON.stringify(window.history.state).includes('123456')).toBe(false)
    expect(new URL(window.location.href).searchParams.get('returnUrl') === '/progress').toBe(true)
    mocks.search = 'returnUrl=%2Fprogress'
    rerender()
    act(() => result.current.onTurnstileState('loading'))
    expect(result.current.awaitsCheck, 'the link waits for the check with a loading button').toBe(true)
    act(() => result.current.onTurnstileToken('fresh-widget-token'))
    expect(result.current.awaitsCheck).toBe(false)
    await waitFor(() => expect(verificationCount()).toBe(1))
    mocks.search = link()
    rerender()
    act(() => result.current.onCodeChange('123456'))
    await act(async () => { await Promise.resolve() })
    expect(verificationCount()).toBe(1)
    expect(requestBodyFor(fetchMock, '/api/auth/verify-code').email === 'user@test.com').toBe(true)
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/progress')
  })

  it('completes once across StrictMode effect replay', async () => {
    mocks.search = link()
    renderHook(() => useLoginFlow(), { wrapper: React.StrictMode })
    await waitFor(() => expect(mocks.setAuth).toHaveBeenCalledTimes(1))
    expect(verificationCount()).toBe(1)
  })

  it('lets editing the captured code replace automatic completion with manual recovery', async () => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key')
    mocks.search = link()
    const { result } = renderHook(() => useLoginFlow())
    act(() => result.current.onCodeChange('12345'))
    act(() => result.current.onTurnstileToken('fresh-token'))
    await act(async () => { await Promise.resolve() })
    expect(verificationCount()).toBe(0)
    act(() => result.current.onCodeChange('123457'))
    await waitFor(() => expect(verificationCount()).toBe(1))
    expect(requestBodyFor(fetchMock, '/api/auth/verify-code').code === '123457').toBe(true)
  })

  it('retains an offline link until connectivity permits its first completion', async () => {
    mocks.isOnline = false
    mocks.search = link()
    const { result, rerender } = renderHook(() => useLoginFlow())
    expect(result.current.codeDigits.join('').length).toBe(6)
    expect(verificationCount()).toBe(0)
    mocks.isOnline = true
    rerender()
    await waitFor(() => expect(verificationCount()).toBe(1))
  })

  it.each(['email', 'cancel', 'account'])('cancels pending protection on %s change', async (change) => {
    vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'test-site-key')
    mocks.search = link()
    const { result } = renderHook(() => useLoginFlow())
    const lateWidget = result.current.onTurnstileToken
    act(() => {
      if (change === 'email') result.current.setEmail('other@test.com')
      else if (change === 'cancel') result.current.backToEmail()
      else { advanceSessionEpoch(); for (const listener of mocks.authListeners) listener() }
    })
    act(() => lateWidget('stale-widget-token'))
    await act(async () => { await Promise.resolve() })
    expect(verificationCount()).toBe(0)
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })

  it('binds a warm replacement to its new email even when the digits match', async () => {
    wireAuthNetwork({ body: { error: 'Invalid verification code' }, status: 400 })
    mocks.search = link()
    const { result, rerender } = renderHook(() => useLoginFlow())
    await waitFor(() => expect(result.current.codeFailure).toBe('wrong'))
    mocks.search = link('other@test.com')
    rerender()
    await waitFor(() => expect(verificationCount()).toBe(2))
    const requests = fetchMock.mock.calls.filter(([url]) => toUrlString(url).includes('/api/auth/verify-code'))
    const rawBody = requests[1]?.[1]?.body
    const body = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}') as Record<string, unknown>
    expect(body.email === 'other@test.com').toBe(true)
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })

  it.each(['expired', 'replayed', 'wrong-email', 'locked', 'transport'])('retains recovery without automatic retry for %s', async (failure) => {
    const errors = { expired: 'Verification code expired or not found', replayed: 'Verification code expired or not found', 'wrong-email': 'Invalid verification code', locked: 'Too many attempts. Try again in 15 minutes' }
    if (failure === 'transport') fetchMock.mockRejectedValue(new TypeError('Network disconnected'))
    else wireAuthNetwork({ body: { error: errors[failure as keyof typeof errors] }, status: 400 })
    mocks.search = link()
    const { result, rerender } = renderHook(() => useLoginFlow())
    await waitFor(() => expect(result.current.isSubmitting).toBe(false))
    await act(async () => { await Promise.resolve() })
    rerender()
    expect(verificationCount()).toBe(1)
    expect(result.current.step === 'code').toBe(true)
    expect(result.current.codeDigits.join('').length).toBe(6)
    expect(mocks.setAuth).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.some(([url]) => toUrlString(url).includes('/send-code'))).toBe(false)
    act(() => result.current.backToEmail())
    expect(result.current.step).toBe('email')
  })

  it.each(['email', 'account', 'unmount'])('prevents a late real BFF response from publishing cookies after %s changes', async (change) => {
    let release!: (response: Response) => void
    const pending = new Promise<Response>((resolve) => { release = resolve })
    fetchMock.mockImplementation((url, options) => {
      if (toUrlString(url) === '/api/auth/verify-code') return verifyCodeRoute(new NextRequest('https://app.example.test/api/auth/verify-code', { ...options, signal: options?.signal ?? undefined }))
      return pending
    })
    mocks.search = link()
    const { result, unmount } = renderHook(() => useLoginFlow())
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => toUrlString(url).startsWith('http://localhost:5000'))).toBe(true))
    act(() => {
      if (change === 'email') result.current.setEmail('other@test.com')
      else if (change === 'unmount') unmount()
      else { advanceSessionEpoch(); for (const listener of mocks.authListeners) listener() }
    })
    await act(async () => { release(jsonResponse(loginResponse)); await Promise.resolve(); await Promise.resolve() })
    expect(setSessionCookies).not.toHaveBeenCalled()
    expect(mocks.setAuth).not.toHaveBeenCalled()
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('does not exchange a link over an existing signed-in account', async () => {
    mocks.authenticated = true
    mocks.search = link()
    renderHook(() => useLoginFlow())
    await act(async () => { await Promise.resolve() })
    expect(verificationCount()).toBe(0)
    expect(mocks.setAuth).not.toHaveBeenCalled()
  })

  it.each(['email=user%40test.com', 'code=123456', 'email=user%40test.com&code=bad', 'email=user%40test.com&email=other%40test.com&code=123456', 'email=user%40test.com&code=123456&code=654321'])('rejects malformed link parameters without a request (%#)', async (query) => {
    mocks.search = query
    renderHook(() => useLoginFlow())
    await act(async () => { await Promise.resolve() })
    expect(verificationCount()).toBe(0)
  })
})
