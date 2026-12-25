import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscriptionKeys } from '@orbit/shared/query'
import type { SubscriptionPlans } from '@orbit/shared/types/subscription'

import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { setAccountId } from '@/lib/account-scope'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => {
  const state = {
    data: undefined as SubscriptionPlans | undefined,
  }

  return {
    state,
    useQuery: vi.fn(() => ({
      data: state.data,
      isLoading: false,
      isError: false,
      error: null,
    })),
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQuery: mocks.useQuery,
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: vi.fn(),
}))

async function renderUseSubscriptionPlans(
  options?: Parameters<typeof useSubscriptionPlans>[0],
): Promise<ReturnType<typeof useSubscriptionPlans>> {
  const latestValueHolder: {
    current: ReturnType<typeof useSubscriptionPlans> | null
  } = { current: null }

  function Harness() {
    latestValueHolder.current = useSubscriptionPlans(options)
    return null
  }

  await TestRenderer.act(async () => {
    TestRenderer.create(<Harness />)
    await Promise.resolve()
  })

  if (!latestValueHolder.current) {
    throw new Error('useSubscriptionPlans did not render')
  }

  return latestValueHolder.current
}

describe('mobile useSubscriptionPlans', () => {
  beforeEach(() => {
    setAccountId('subscription-test-account')
    mocks.state.data = undefined
    mocks.useQuery.mockClear()
  })

  afterEach(() => {
    setAccountId(null)
  })

  it('returns null plans when nothing has loaded yet', async () => {
    const result = await renderUseSubscriptionPlans()

    expect(result.plans).toBeNull()
  })

  it('waits for the account session before fetching plans', async () => {
    setAccountId(null)
    const result = await renderUseSubscriptionPlans()

    expect(mocks.useQuery).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }))
    expect(result.isLoading).toBe(true)
  })

  it('uses the shared pricing helpers for loaded plans', async () => {
    mocks.state.data = {
      monthly: { unitAmount: 999, currency: 'usd' },
      yearly: { unitAmount: 7999, currency: 'usd' },
      savingsPercent: 20,
      couponPercentOff: 20,
      currency: 'usd',
    }

    const result = await renderUseSubscriptionPlans()

    expect(result.plans?.couponPercentOff).toBe(20)
    expect(result.formatPrice(999, 'usd')).toBe('$9.99')
    expect(result.monthlyEquivalent(7999)).toBe(667)
  })

  it('forces a refetch whenever the plans hook mounts', async () => {
    await renderUseSubscriptionPlans()

    expect(mocks.useQuery).toHaveBeenCalledWith(expect.objectContaining({
      refetchOnMount: 'always',
    }))
  })

  it('keeps caller handled and upgrade observers on the shared plans query', async () => {
    await renderUseSubscriptionPlans()
    await renderUseSubscriptionPlans()

    expect(mocks.useQuery).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ queryKey: subscriptionKeys.plans() }),
    )
    expect(mocks.useQuery).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ queryKey: subscriptionKeys.plans() }),
    )
  })
})
