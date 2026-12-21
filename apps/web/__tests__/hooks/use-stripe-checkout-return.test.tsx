import React from 'react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, onlineManager, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { subscriptionStatusSchema, type Profile } from '@orbit/shared/types/profile'
import { holdAccount, replaceAccountWith } from '@/__tests__/support/account-change'
import { useStripeCheckoutReturn } from '@/hooks/use-stripe-checkout-return'
import { useSubscriptionStatus } from '@/hooks/use-subscription-status'
import { fetchJson } from '@/lib/api-fetch'
import { useAppToastStore } from '@/stores/app-toast-store'
import { subscriptionPlansFixture } from '@/test-support/hermetic/mock-api/fixtures/subscription-plans'
import { billingDetailsFixture } from '@/test-support/hermetic/mock-api/fixtures/subscriptions'

const { translate } = vi.hoisted(() => ({ translate: (key: string) => key }))
vi.mock('next-intl', () => ({ useTranslations: () => translate }))
const toasts = () => {
  const { currentToast, queue } = useAppToastStore.getState()
  return [currentToast, ...queue].flatMap((item) => (item && 'message' in item.toast ? [item.toast.message] : []))
}
beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); useAppToastStore.setState({ currentToast: null, queue: [] }); holdAccount('account-1'); history.replaceState({}, '', '/upgrade?subscription=success&keep=1') })
afterEach(() => { cleanup(); onlineManager.setOnline(true); vi.useRealTimers() })
const settledProfile = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: false })
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const profileResponses = vi.fn<() => Promise<Profile>>().mockResolvedValue(settledProfile)
  const subscriptionStatus = subscriptionStatusSchema.parse({ ...settledProfile, source: null })
  client.setQueryData(subscriptionKeys.status(), subscriptionStatus)
  client.setQueryData(subscriptionKeys.plans(), subscriptionPlansFixture)
  client.setQueryData(subscriptionKeys.billing(), billingDetailsFixture)
  const subscriptionResponses = vi.fn<() => Response>(() => Response.json(subscriptionStatus))
  vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
    if (input === API.profile.get) return Response.json(await profileResponses())
    return input === API.subscription.status ? subscriptionResponses() : Response.json({})
  })
  const reads = (url: string) => vi.mocked(globalThis.fetch).mock.calls.filter(([input]) => input === url)
  const profileReads = () => reads(API.profile.get)
  const subscriptionReads = () => reads(API.subscription.status)
  function SubscriptionObserver() {
    useSubscriptionStatus()
    return null
  }
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}><SubscriptionObserver />{children}</QueryClientProvider>
  return { client, profileResponses, profileReads, subscriptionResponses, subscriptionReads, wrapper }
}
describe('Stripe return', () => {
  it.each(['/upgrade', '/profile/ai'])('preserves an offline return on %s until the resumed entitlement read succeeds, then settles once', async (route) => {
    history.replaceState({}, '', `${route}?subscription=success&keep=1`)
    const { client, profileResponses, profileReads, wrapper } = mount()
    const free = createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: false })
    const pro = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: false })
    let release!: () => void
    profileResponses.mockImplementation(() => new Promise<typeof pro>((resolve) => { release = () => resolve(pro) }))
    onlineManager.setOnline(false)
    const view = renderHook(() => {
      const profile = useQuery({ queryKey: profileKeys.detail(), queryFn: () => fetchJson<Profile>(API.profile.get), initialData: free, staleTime: Infinity })
      return { fetchStatus: profile.fetchStatus, isError: profile.isError, ...useStripeCheckoutReturn() }
    }, { wrapper })
    await waitFor(() => expect(view.result.current.fetchStatus).toBe('paused'))
    expect(profileReads()).toHaveLength(0)
    expect(client.getQueryData(profileKeys.detail())).toEqual(free)
    expect(location.search).toBe('?subscription=success&keep=1')
    expect(toasts()).toEqual([])
    expect(view.result.current.isSettling).toBe(true)
    await act(async () => { onlineManager.setOnline(true) })
    await waitFor(() => expect(profileReads()).toHaveLength(1))
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
    await act(async () => { release() })
    await waitFor(() => expect(toasts()).toEqual(['upgrade.purchaseSuccess']))
    expect(client.getQueryData(profileKeys.detail())).toEqual(pro)
    expect(location.search).toBe('?keep=1')
    view.unmount()
    renderHook(() => useStripeCheckoutReturn(), { wrapper })
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
  })
  it('consumes the return only after entitlement refresh and shows the done toast once', async () => {
    const { client, subscriptionReads, wrapper } = mount()
    const view = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await waitFor(() => expect(toasts()).toEqual(['upgrade.purchaseSuccess']))
    expect(subscriptionReads()).toHaveLength(1)
    expect(client.getQueryState(subscriptionKeys.plans())?.isInvalidated).toBe(true)
    expect(client.getQueryState(subscriptionKeys.billing())?.isInvalidated).toBe(true)
    expect(client.getQueryData(profileKeys.detail())).toEqual(settledProfile)
    expect(location.search).toBe('?keep=1')
    view.unmount(); renderHook(() => useStripeCheckoutReturn(), { wrapper })
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
  })
  it('does not toast a checkout from an account replaced during refresh', async () => {
    const { client, profileResponses, profileReads, wrapper } = mount()
    let release!: () => void
    profileResponses.mockReturnValue(new Promise<Profile>((resolve) => { release = () => resolve(settledProfile) }))
    renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await waitFor(() => expect(profileReads()).toHaveLength(1))
    await replaceAccountWith('account-2')
    await act(async () => { release() })
    await waitFor(() => expect(client.getQueryData(profileKeys.detail())).toEqual(settledProfile))
    await act(async () => {})
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
  })
  it('keeps the return and does not toast when the subscription read fails', async () => {
    const { subscriptionResponses, wrapper } = mount()
    subscriptionResponses.mockImplementation(() => new Response(null, { status: 500 }))
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await waitFor(() => expect(result.current.hasReturnError).toBe(true))
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
  })
  it('retains a failed return for recovery and toasts only after a failed profile refresh is retried with Pro access', async () => {
    const { client, profileResponses, wrapper } = mount()
    const free = createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: false })
    const pro = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: false })
    profileResponses.mockRejectedValue(new Error('Profile refresh failed'))
    function useReturnWithProfile() {
      const profile = useQuery({ queryKey: profileKeys.detail(), queryFn: () => fetchJson<Profile>(API.profile.get), initialData: free, staleTime: Infinity })
      const settlement = useStripeCheckoutReturn()
      return { fetchStatus: profile.fetchStatus, isError: profile.isError, ...settlement }
    }
    const view = renderHook(useReturnWithProfile, { wrapper })
    await waitFor(() => expect(view.result.current.isError).toBe(true))
    expect(client.getQueryData(profileKeys.detail())).toEqual(free)
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
    await waitFor(() => expect(view.result.current.hasReturnError).toBe(true))
    view.unmount()
    profileResponses.mockResolvedValue(pro)
    const recovery = renderHook(useReturnWithProfile, { wrapper })
    await waitFor(() => expect(toasts()).toEqual(['upgrade.purchaseSuccess']))
    expect(client.getQueryData(profileKeys.detail())).toEqual(pro)
    expect(location.search).toBe('?keep=1')
    recovery.unmount()
    renderHook(useReturnWithProfile, { wrapper })
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
  })

})

describe('Stripe webhook settlement window', () => {
  const free = createMockProfile({ plan: 'free', hasProAccess: false, isTrialActive: false })
  const pro = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: false })
  beforeEach(() => { vi.useFakeTimers() })

  async function advanceSettlement(milliseconds = 0) {
    await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) })
  }

  it('toasts once when Pro is confirmed on the first read without scheduling another read', async () => {
    const { profileReads, subscriptionReads, wrapper } = mount()
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false })
    expect(location.search).toBe('?keep=1')
    await advanceSettlement(15000)
    expect(profileReads()).toHaveLength(1)
    expect(subscriptionReads()).toHaveLength(1)
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
  })

  it('keeps settling without an error until Pro arrives on the third read', async () => {
    const { profileResponses, profileReads, subscriptionReads, wrapper } = mount()
    profileResponses.mockResolvedValueOnce(free).mockResolvedValueOnce(free).mockResolvedValueOnce(pro)
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: true })
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
    await advanceSettlement(999)
    expect(profileReads()).toHaveLength(1)
    await advanceSettlement(1)
    expect(profileReads()).toHaveLength(2)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: true })
    await advanceSettlement(1999)
    expect(profileReads()).toHaveLength(2)
    await advanceSettlement(1)
    expect(profileReads()).toHaveLength(3)
    expect(subscriptionReads()).toHaveLength(3)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false })
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
    expect(location.search).toBe('?keep=1')
    await advanceSettlement(15000)
    expect(profileReads()).toHaveLength(3)
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
  })

  it('keeps the query and shows Retry only after all four backoffs expire without Pro', async () => {
    const { profileResponses, profileReads, subscriptionReads, wrapper } = mount()
    profileResponses.mockResolvedValue(free)
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    for (const [index, delay] of [1000, 2000, 4000, 8000].entries()) {
      expect(result.current).toMatchObject({ hasReturnError: false, isSettling: true })
      await advanceSettlement(delay - 1)
      expect(profileReads()).toHaveLength(index + 1)
      await advanceSettlement(1)
      expect(profileReads()).toHaveLength(index + 2)
    }
    expect(subscriptionReads()).toHaveLength(5)
    expect(result.current).toMatchObject({ hasReturnError: true, isSettling: false })
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
    await advanceSettlement(15000)
    expect(profileReads()).toHaveLength(5)
  })

  it('confirms the purchase only after the read reports Pro, and leaves the feedback to the caller with the toast off', async () => {
    const { profileResponses, wrapper } = mount()
    profileResponses.mockResolvedValueOnce(free).mockResolvedValueOnce(pro)
    const { result } = renderHook(() => useStripeCheckoutReturn({ toastOnSuccess: false }), { wrapper })
    await advanceSettlement()
    expect(result.current).toMatchObject({ isSettling: true, purchaseConfirmed: false })
    await advanceSettlement(1000)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false, purchaseConfirmed: true })
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?keep=1')
  })

  it('keeps settling a trial person until the paid plan replaces the trial, so the trial access alone confirms nothing', async () => {
    const trial = createMockProfile({ plan: 'pro', hasProAccess: true, isTrialActive: true })
    const { profileResponses, profileReads, wrapper } = mount()
    profileResponses.mockResolvedValueOnce(trial).mockResolvedValueOnce(pro)
    const { result } = renderHook(() => useStripeCheckoutReturn({ toastOnSuccess: false }), { wrapper })
    await advanceSettlement()
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: true, purchaseConfirmed: false })
    expect(location.search).toBe('?subscription=success&keep=1')
    await advanceSettlement(1000)
    expect(profileReads()).toHaveLength(2)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false, purchaseConfirmed: true })
    expect(location.search).toBe('?keep=1')
  })

  it('never confirms a purchase that the read does not report', async () => {
    const { profileResponses, wrapper } = mount()
    profileResponses.mockResolvedValue(free)
    const { result } = renderHook(() => useStripeCheckoutReturn({ toastOnSuccess: false }), { wrapper })
    await advanceSettlement()
    await advanceSettlement(15000)
    expect(result.current).toMatchObject({ hasReturnError: true, isSettling: false, purchaseConfirmed: false })
  })

  it('never confirms a return that carries no success mark, such as a cancelled checkout', async () => {
    history.replaceState({}, '', '/upgrade?keep=1')
    const { profileReads, wrapper } = mount()
    const { result } = renderHook(() => useStripeCheckoutReturn({ toastOnSuccess: false }), { wrapper })
    await advanceSettlement(15000)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false, purchaseConfirmed: false })
    expect(profileReads()).toHaveLength(0)
    expect(location.search).toBe('?keep=1')
  })

  it('starts a fresh settlement window and clears the error when Retry is pressed', async () => {
    const { profileResponses, profileReads, wrapper } = mount()
    profileResponses.mockResolvedValue(free)
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    await advanceSettlement(15000)
    expect(result.current).toMatchObject({ hasReturnError: true, isSettling: false })
    profileResponses.mockResolvedValueOnce(free).mockResolvedValueOnce(pro)
    await act(async () => result.current.retryReturn())
    expect(profileReads()).toHaveLength(6)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: true })
    expect(location.search).toBe('?subscription=success&keep=1')
    await advanceSettlement(1000)
    expect(profileReads()).toHaveLength(7)
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false })
    expect(toasts()).toEqual(['upgrade.purchaseSuccess'])
    expect(location.search).toBe('?keep=1')
  })

  it('stops the settlement window when another account replaces the session', async () => {
    const { profileResponses, profileReads, subscriptionReads, wrapper } = mount()
    profileResponses.mockResolvedValueOnce(free).mockResolvedValue(pro)
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    expect(result.current.isSettling).toBe(true)
    await replaceAccountWith('account-2')
    await advanceSettlement(15000)
    expect(profileReads()).toHaveLength(1)
    expect(subscriptionReads()).toHaveLength(1)
    expect(toasts()).toEqual([])
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: false })
    expect(location.search).toBe('?subscription=success&keep=1')
    await act(async () => result.current.retryReturn())
    expect(profileReads()).toHaveLength(1)
  })

  it('stops refetching when the return hook unmounts during backoff', async () => {
    const { profileResponses, profileReads, subscriptionReads, wrapper } = mount()
    profileResponses.mockResolvedValue(free)
    const view = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    view.unmount()
    await advanceSettlement(15000)
    expect(profileReads()).toHaveLength(1)
    expect(subscriptionReads()).toHaveLength(1)
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
  })

  it('stops the window and preserves the return when a later profile read fails', async () => {
    const { profileResponses, profileReads, wrapper } = mount()
    profileResponses.mockResolvedValueOnce(free).mockRejectedValueOnce(new Error('Profile refresh failed'))
    const { result } = renderHook(() => useStripeCheckoutReturn(), { wrapper })
    await advanceSettlement()
    expect(result.current).toMatchObject({ hasReturnError: false, isSettling: true })
    await advanceSettlement(1000)
    expect(result.current).toMatchObject({ hasReturnError: true, isSettling: false })
    await advanceSettlement(15000)
    expect(profileReads()).toHaveLength(2)
    expect(toasts()).toEqual([])
    expect(location.search).toBe('?subscription=success&keep=1')
  })
})
