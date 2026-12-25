import { QueryObserver, QueryClient } from '@tanstack/react-query'
import { shouldRetryQuery } from '@orbit/shared/query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { wrapServerAction } from '@/app/actions/action-result'
import { createApiClientError } from '@orbit/shared'
import { createElement } from 'react'
import { useAppToastStore } from '@/stores/app-toast-store'
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error'
import { act, fireEvent, render, screen } from '@testing-library/react'
import en from '@orbit/shared/i18n/en.json'
import { setApiFetchTranslate } from '@/lib/api-fetch'
import {
  captureAccountIntent,
  reportAccountChanged,
  applyServerActionFailure,
  runServerAction,
} from '@/lib/client-action'
import { setAccountEventOrigin } from '@/lib/account-event-origin'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { useVersionGateStore } from '@/stores/version-gate-store'

const account = vi.hoisted(() => ({ id: 'account-a' as string | null, generation: 1 }))

vi.mock('@/stores/auth-store', () => ({
  getHeldAccountId: () => account.id,
  useAuthStore: { getState: () => ({ recoverSessionRefreshFailure: vi.fn(async () => {}) }) },
}))
vi.mock('@/lib/session-epoch', () => ({ getAccountGeneration: () => account.generation }))

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    if (key === 'errors.api.accountChanged') return en.errors.api.accountChanged
    if (key === 'errors.api.appUpdated') return en.errors.api.appUpdated
    if (key === 'errors.api.reload') return en.errors.api.reload
    return key
  },
}))

const reloadMock = vi.fn()

describe('client account intent', () => {
  beforeEach(() => {
    sessionStorage.clear()
    setAccountEventOrigin(null)
    account.id = 'account-a'
    account.generation = 1
    useAppToastStore.setState({ currentToast: null, queue: [] })
    reloadMock.mockReset()
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    Object.defineProperty(globalThis, 'location', {
      value: { ...globalThis.location, reload: reloadMock },
      writable: true,
      configurable: true,
    })
    setApiFetchTranslate((key) => {
      if (key === 'errors.api.accountChanged') return en.errors.api.accountChanged
      if (key === 'errors.api.appUpdated') return en.errors.api.appUpdated
      if (key === 'errors.api.reload') return en.errors.api.reload
      return key
    })
  })


  it('keeps the account and generation from the action start', async () => {
    const intent = captureAccountIntent()
    expect(intent.intendedAccountId).toBe('account-a')
    expect(intent.stillCurrent()).toBe(true)

    account.generation++
    expect(intent.stillCurrent()).toBe(false)
  })

  it('shows account-specific reload guidance for an account refusal', async () => {
    reportAccountChanged()

    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({
      kind: 'neutral', message: en.errors.api.accountChanged, actionLabel: en.errors.api.reload,
    })
  })

  it('keeps account-changed guidance visible after its toast is dismissed', async () => {
    render(createElement(UpdateAvailableBanner))
    await act(async () => {})
    act(() => reportAccountChanged())
    act(() => useAppToastStore.getState().dismissToast())

    expect(screen.getByText(en.errors.api.accountChanged)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'versionUpdate.laterCta' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.errors.api.reload }))
    expect(reloadMock).toHaveBeenCalledOnce()
  })

  it('shows account-changed guidance after the version banner was dismissed', async () => {
    useVersionGateStore.getState().markUpgradeRequired('1.5.0')
    render(createElement(UpdateAvailableBanner))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'versionUpdate.laterCta' }))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    act(() => reportAccountChanged())
    expect(screen.getByText(en.errors.api.accountChanged)).toBeInTheDocument()
  })


  it('reports and stops an account refusal before callers can apply success state', async () => {
    await expect(applyServerActionFailure({
      ok: false, error: 'Account changed', status: 409,
      code: 'ACCOUNT_CHANGED', sessionRefreshFailed: false,
    })).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe(en.errors.api.accountChanged)
  })

  it('offers a reload when the current server does not recognize the action', async () => {
    const action = runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action')))
    const onUnexpectedRejection = vi.fn()
    void action.catch(onUnexpectedRejection)

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(reloadMock).toHaveBeenCalledOnce()
    expect(useVersionGateStore.getState().reloadReason).toBe('appUpdated')
    expect(useAppToastStore.getState().currentToast).toBeNull()
    expect(onUnexpectedRejection).not.toHaveBeenCalled()
  })

  it('keeps app-updated guidance visible after its toast is dismissed', async () => {
    render(createElement(UpdateAvailableBanner))
    await act(async () => {})
    const action = runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action')))
    const onUnexpectedRejection = vi.fn()
    void action.catch(onUnexpectedRejection)

    expect(await screen.findByText(en.errors.api.appUpdated)).toBeInTheDocument()
    act(() => useAppToastStore.getState().dismissToast())
    expect(screen.getByText(en.errors.api.appUpdated)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'versionUpdate.laterCta' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.errors.api.reload }))
    expect(reloadMock).toHaveBeenCalledTimes(2)
    expect(onUnexpectedRejection).not.toHaveBeenCalled()
  })

  it('shows upgrade guidance from the real serialized failure producer', async () => {
    await expect(runServerAction(wrapServerAction(async () => {
      throw createApiClientError(426, null, 'Upgrade required')
    }))).rejects.toMatchObject({ status: 426 })
    expect(useVersionGateStore.getState().upgradeRequired).toBe(true)
  })

  it('leaves network failures for the existing connection error path', async () => {
    const networkError = new TypeError('Failed to fetch')
    await expect(runServerAction(Promise.reject(networkError))).rejects.toBe(networkError)
    expect(useAppToastStore.getState().currentToast).toBeNull()
  })
})

it('preserves validation fields and paired codes through the action boundary', async () => {
  const { verificationValidationResponses } = await import('@orbit/shared/test-support/validation-fixtures')
  const payload = verificationValidationResponses['pt-BR']
  const result = await wrapServerAction(async () => { throw createApiClientError(400, payload, 'Fallback') })
  expect(result).toMatchObject({ ok: false, fieldErrors: payload.errors, errorDetails: payload.errorDetails })
  await expect(runServerAction(Promise.resolve(result))).rejects.toMatchObject({ fieldErrors: payload.errors, errorDetails: payload.errorDetails })
})

it('stops retrying an action from an obsolete desktop web build and reloads once', async () => {
  sessionStorage.clear()
  const client = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: 0 } } })
  const invoke = vi.fn(async () => runServerAction(Promise.reject(new UnrecognizedActionError('Unknown action')), 'reject'))
  const query = new QueryObserver(client, { queryKey: ['obsolete-action'], queryFn: invoke })
  const stop = query.subscribe(() => {})
  try {
    await vi.waitFor(() => expect(query.getCurrentResult().isError).toBe(true))
    expect(invoke).toHaveBeenCalledOnce()
    expect(reloadMock).toHaveBeenCalled()
    const count = reloadMock.mock.calls.length
    await query.refetch()
    expect(reloadMock).toHaveBeenCalledTimes(count)
    expect(query.getCurrentResult().error).toMatchObject({ status: 409, code: 'STALE_WEB_BUILD' })
  } finally { stop(); client.clear() }
})
