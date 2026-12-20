import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { getStepUpStorageKey } from '@orbit/shared/utils'
import { API } from '@orbit/shared/api'
import { StepUpScreen } from '@/app/step-up/step-up-screen'
import {
  holdAccount,
  recoverSameAccount,
  replaceAccountWith,
  respondWithInactiveSession,
  retireHeldAccount,
} from '@/__tests__/support/account-change'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'
import { hasApiKeyCreationGrant } from '@/lib/step-up-storage'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'

const mocks = vi.hoisted(() => ({
  operation: 'keys',
  router: { replace: vi.fn() },
  cookieAccountId: 'user-1',
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken(mocks.cookieAccountId) } : undefined) }),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
  useSearchParams: () => new URLSearchParams(`operation=${mocks.operation}`),
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
}))
vi.mock('@/hooks/use-flag', () => ({ useFlag: () => false }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { email: 'person@example.com', hasProAccess: false } }),
}))
vi.mock('@/hooks/use-date-format', () => ({
  useDateFormat: () => ({ displayDate: (value: string) => value }),
}))
vi.mock('@/components/shell/flow-shell', () => ({
  FlowShell: ({ children, action }: Readonly<{ children: React.ReactNode; action?: React.ReactNode }>) => (
    <main><section>{children}</section><footer data-testid="shell-action">{action}</footer></main>
  ),
}))

function storeChallenge(accountId: string, operation: 'keys' | 'delete' = 'keys', sentAt = Date.now()) {
  globalThis.localStorage.setItem(
    getStepUpStorageKey(operation, accountId),
    JSON.stringify({ operation, sentAt }),
  )
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

let writes: [method: string | undefined, path: string, body: unknown][] = []
let answerWrite: () => Promise<Response>

function replyWith(body: unknown) {
  answerWrite = () => Promise.resolve(Response.json(body))
}

function stubNetwork(session: () => Promise<Response>) {
  vi.mocked(globalThis.fetch).mockImplementation((input, init) => {
    const path = new URL(input as string, 'http://localhost').pathname
    if (path === '/api/auth/session') return session()
    writes.push([init?.method, path, init?.body])
    return answerWrite()
  })
}

async function renderChallenge(operation: 'keys' | 'delete' = 'keys') {
  mocks.operation = operation
  holdAccount('user-1')
  stubNetwork(() => Promise.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' })))
  storeChallenge('user-1', operation, Date.now() - 60_000)
  await act(async () => { render(<StepUpScreen serverAccountId="user-1" />) })
  return screen.getByLabelText('codeLabel')
}

async function renderColdChallenge(operation: 'keys' | 'delete') {
  mocks.operation = operation
  holdAccount('user-1')
  respondWithInactiveSession()
  useAuthStore.getState().adoptAccountFromSignal(null)
  await waitFor(() => expect(getHeldAccountId()).toBeNull())
  useAuthStore.setState({ sessionInactive: false })
  const sentAt = Date.now() - 60_000
  storeChallenge('user-1', operation, sentAt)
  const pendingSession = deferred<Response>()
  stubNetwork(() => pendingSession.promise)
  await act(async () => { render(<StepUpScreen serverAccountId="user-1" />) })
  expect(getHeldAccountId()).toBe('user-1')
  expect(screen.getByLabelText('codeLabel')).toBeInTheDocument()
  return { sentAt, pendingSession }
}

function confirmCode() {
  fireEvent.change(screen.getByLabelText('codeLabel'), { target: { value: '123456' } })
  fireEvent.click(within(screen.getByTestId('shell-action')).getByRole('button'))
}

beforeEach(() => {
  globalThis.localStorage.clear()
  vi.stubGlobal('fetch', vi.fn())
  mocks.operation = 'keys'
  mocks.router.replace.mockReset()
  mocks.cookieAccountId = 'user-1'
  writes = []
  replyWith({ message: 'sent' })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('accepts a cold-load resend completed before session hydration', async () => {
  const { sentAt } = await renderColdChallenge('keys')

  fireEvent.click(screen.getByText('resend'))

  await waitFor(() => expect(writes).toEqual([['POST', API.apiKeys.requestCreationChallenge, undefined]]))
  await waitFor(() => expect(JSON.parse(
    globalThis.localStorage.getItem(getStepUpStorageKey('keys', 'user-1')) ?? '{}',
  ).sentAt).toBeGreaterThan(sentAt))
})

it('accepts a cold-load key confirmation completed before session hydration', async () => {
  replyWith({ message: 'confirmed' })
  const { pendingSession } = await renderColdChallenge('keys')

  confirmCode()

  await waitFor(() => expect(writes).toEqual([['POST', API.apiKeys.confirmCreationChallenge, '{"code":"123456"}']]))
  await waitFor(() => expect(hasApiKeyCreationGrant()).toBe(true))
  expect(mocks.router.replace).toHaveBeenCalledWith('/profile/ai')

  await act(async () => {
    pendingSession.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' }))
    await pendingSession.promise
  })
  expect(getHeldAccountId()).toBe('user-1')
  expect(hasApiKeyCreationGrant()).toBe(true)
})

it('shows a cold-load deletion completed before session hydration', async () => {
  replyWith({ message: 'confirmed', scheduledDeletionAt: '2026-09-04T03:00:00Z' })
  const { pendingSession } = await renderColdChallenge('delete')

  confirmCode()

  await waitFor(() => expect(writes).toEqual([['POST', API.auth.confirmDeletion, '{"code":"123456"}']]))
  expect(await screen.findByText(/successTitle/)).toBeInTheDocument()

  await act(async () => {
    pendingSession.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' }))
    await pendingSession.promise
  })
  expect(getHeldAccountId()).toBe('user-1')
  expect(screen.getByText(/successTitle/)).toBeInTheDocument()
  expect(mocks.router.replace).not.toHaveBeenCalledWith('/profile/ai')
})

it('accepts a cold resend when the same account hydrates while it is pending', async () => {
  const pendingAction = deferred<Response>()
  answerWrite = () => pendingAction.promise
  const { sentAt, pendingSession } = await renderColdChallenge('keys')

  fireEvent.click(screen.getByText('resend'))
  await waitFor(() => expect(writes).toHaveLength(1))
  await act(async () => {
    pendingSession.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' }))
    await pendingSession.promise
  })
  await act(async () => { pendingAction.resolve(Response.json({ message: 'sent' })); await pendingAction.promise })

  expect(JSON.parse(globalThis.localStorage.getItem(getStepUpStorageKey('keys', 'user-1')) ?? '{}').sentAt)
    .toBeGreaterThan(sentAt)
  expect(screen.queryByText('errors.api.accountChanged')).not.toBeInTheDocument()
})

it('keeps a cold key confirmation when the same account hydrates while it is pending', async () => {
  const pendingAction = deferred<Response>()
  answerWrite = () => pendingAction.promise
  const { pendingSession } = await renderColdChallenge('keys')

  confirmCode()
  await waitFor(() => expect(writes).toHaveLength(1))
  await act(async () => {
    pendingSession.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' }))
    await pendingSession.promise
  })
  await act(async () => { pendingAction.resolve(Response.json({ message: 'confirmed' })); await pendingAction.promise })

  expect(hasApiKeyCreationGrant()).toBe(true)
  expect(mocks.router.replace).toHaveBeenCalledWith('/profile/ai')
})

it('shows cold deletion success when the same account hydrates while it is pending', async () => {
  const pendingAction = deferred<Response>()
  answerWrite = () => pendingAction.promise
  const { pendingSession } = await renderColdChallenge('delete')

  confirmCode()
  await waitFor(() => expect(writes).toHaveLength(1))
  await act(async () => {
    pendingSession.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' }))
    await pendingSession.promise
  })
  await act(async () => {
    pendingAction.resolve(Response.json({ message: 'confirmed', scheduledDeletionAt: '2026-09-04T03:00:00Z' }))
    await pendingAction.promise
  })

  expect(screen.getByText(/successTitle/)).toBeInTheDocument()
  expect(mocks.router.replace).not.toHaveBeenCalledWith('/profile/ai')
})

it.each([
  ['keys', 'resend'], ['keys', 'confirm'], ['delete', 'resend'], ['delete', 'confirm'],
] as const)('sends no %s %s write when the cookie names another account than the held one', async (operation, write) => {
  await renderChallenge(operation)
  mocks.cookieAccountId = 'user-2'

  if (write === 'confirm') confirmCode()
  else fireEvent.click(screen.getByText('resend'))

  expect(await screen.findByText('errors.api.accountChanged')).toBeInTheDocument()
  expect(writes).toEqual([])
})

it('discards a deferred key confirmation after account replacement', async () => {
  const pending = deferred<Response>()
  answerWrite = () => pending.promise
  await renderChallenge()
  confirmCode()
  await waitFor(() => expect(writes).toEqual([['POST', API.apiKeys.confirmCreationChallenge, '{"code":"123456"}']]))
  storeChallenge('user-2')
  await replaceAccountWith('user-2')
  mocks.router.replace.mockClear()

  await act(async () => { pending.resolve(Response.json({ message: 'confirmed' })); await pending.promise })

  expect(hasApiKeyCreationGrant()).toBe(false)
  expect(mocks.router.replace).not.toHaveBeenCalled()
  expect(screen.getByLabelText('codeLabel')).toHaveValue('')
})

it('discards a deferred deletion failure after account replacement', async () => {
  const pending = deferred<Response>()
  answerWrite = () => pending.promise
  await renderChallenge('delete')
  confirmCode()
  await waitFor(() => expect(writes).toEqual([['POST', API.auth.confirmDeletion, '{"code":"123456"}']]))
  storeChallenge('user-2', 'delete')
  await replaceAccountWith('user-2')

  await act(async () => { pending.reject(new Error('old request failed')); await expect(pending.promise).rejects.toThrow('old request failed') })

  expect(screen.getByLabelText('codeLabel')).toHaveValue('')
  expect(screen.queryByText('genericError')).not.toBeInTheDocument()
})

it('discards a deferred resend after account replacement', async () => {
  const pending = deferred<Response>()
  answerWrite = () => pending.promise
  await renderChallenge()
  fireEvent.click(screen.getByText('resend'))
  await waitFor(() => expect(writes).toEqual([['POST', API.apiKeys.requestCreationChallenge, undefined]]))
  const nextSentAt = Date.now() - 61_000
  storeChallenge('user-2', 'keys', nextSentAt)
  await replaceAccountWith('user-2')

  await act(async () => { pending.resolve(Response.json({ message: 'sent' })); await pending.promise })

  expect(JSON.parse(globalThis.localStorage.getItem(getStepUpStorageKey('keys', 'user-2')) ?? '{}'))
    .toMatchObject({ sentAt: nextSentAt })
  expect(screen.getByText('resend')).toBeInTheDocument()
})

it('retires the server account after a poll finds an inactive session', async () => {
  vi.useFakeTimers()
  await renderChallenge()
  vi.mocked(globalThis.fetch).mockResolvedValue({
    ok: true, status: 200, json: () => Promise.resolve({ expiresAt: null }),
  } as Response)

  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })

  expect(getHeldAccountId()).toBeNull()
  expect(screen.queryByLabelText('codeLabel')).not.toBeInTheDocument()
  expect(mocks.router.replace).toHaveBeenCalledWith('/login')
})

it('retires the server account after a cross-tab sign-out', async () => {
  await renderChallenge()

  respondWithInactiveSession()
  act(() => { useAuthStore.getState().adoptAccountFromSignal(null) })

  await waitFor(() => expect(getHeldAccountId()).toBeNull())
  expect(getHeldAccountId()).toBeNull()
  expect(screen.queryByLabelText('codeLabel')).not.toBeInTheDocument()
  expect(mocks.router.replace).toHaveBeenCalledWith('/login')
})

it('keeps a cold step-up signed out when an older session check finishes after the signal', async () => {
  holdAccount('user-1')
  await retireHeldAccount()
  useAuthStore.setState({ sessionInactive: false })
  storeChallenge('user-1')
  const pending = deferred<Response>()
  vi.mocked(globalThis.fetch).mockImplementationOnce(() => pending.promise)
  respondWithInactiveSession()

  await act(async () => { render(<StepUpScreen serverAccountId="user-1" />) })
  expect(screen.getByLabelText('codeLabel')).toBeInTheDocument()
  act(() => { useAuthStore.getState().adoptAccountFromSignal(null) })
  await waitFor(() => expect(getHeldAccountId()).toBeNull())
  expect(screen.queryByLabelText('codeLabel')).not.toBeInTheDocument()
  expect(mocks.router.replace).toHaveBeenCalledWith('/login')

  await act(async () => {
    pending.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-1' }))
    await pending.promise
  })
  expect(getHeldAccountId()).toBeNull()
  expect(screen.queryByLabelText('codeLabel')).not.toBeInTheDocument()
  expect(mocks.router.replace).toHaveBeenCalledWith('/login')
})

it('keeps the challenge and typed code through same-account recovery', async () => {
  await renderChallenge()
  fireEvent.change(screen.getByLabelText('codeLabel'), { target: { value: '123456' } })

  await recoverSameAccount('user-1')

  expect(screen.getByLabelText('codeLabel')).toHaveValue('123456')
  expect(mocks.router.replace).not.toHaveBeenCalledWith('/login')
})

it('drops a typed code and disables confirmation after a session check names another account', async () => {
  await renderChallenge()
  fireEvent.change(screen.getByLabelText('codeLabel'), { target: { value: '123456' } })
  expect(within(screen.getByTestId('shell-action')).getByRole('button')).toBeEnabled()
  storeChallenge('user-2')

  await replaceAccountWith('user-2')

  expect(screen.getByLabelText('codeLabel')).toHaveValue('')
  expect(within(screen.getByTestId('shell-action')).getByRole('button')).toBeDisabled()
})

it('removes the previous account deletion date after a session check names another account', async () => {
  replyWith({ message: 'confirmed', scheduledDeletionAt: '2026-09-04T03:00:00Z' })
  await renderChallenge('delete')
  confirmCode()
  expect(await screen.findByText(/successTitle/)).toBeInTheDocument()
  storeChallenge('user-2', 'delete')

  await replaceAccountWith('user-2')

  expect(screen.queryByText(/successTitle/)).not.toBeInTheDocument()
  expect(screen.getByLabelText('codeLabel')).toHaveValue('')
  expect(within(screen.getByTestId('shell-action')).getByRole('button')).toBeDisabled()
})

it('drops server-account code when the first client session names another account', async () => {
  holdAccount('user-1')
  await retireHeldAccount()
  useAuthStore.setState({ sessionInactive: false })
  expect(getHeldAccountId()).toBeNull()
  storeChallenge('user-1')
  storeChallenge('user-2')
  const pending = deferred<Response>()
  vi.mocked(globalThis.fetch).mockImplementation(() => pending.promise)

  await act(async () => { render(<StepUpScreen serverAccountId="user-1" />) })
  fireEvent.change(screen.getByLabelText('codeLabel'), { target: { value: '123456' } })
  expect(screen.getByLabelText('codeLabel')).toHaveValue('123456')

  await act(async () => {
    pending.resolve(Response.json({ expiresAt: Date.now() + 3600000, userId: 'user-2' }))
    await pending.promise
  })

  expect(getHeldAccountId()).toBe('user-2')
  expect(screen.getByLabelText('codeLabel')).toHaveValue('')
})
