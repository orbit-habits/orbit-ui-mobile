import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockConfigResponse, createMockGamificationProfile, createMockNotification, createMockProactiveItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { configKeys, gamificationKeys, habitKeys, notificationKeys, proactiveKeys, profileKeys, referralKeys, subscriptionKeys } from '@orbit/shared/query'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import { useBilling } from '@/hooks/use-billing'
import { useCalendarData } from '@/hooks/use-calendar-data'
import { useConfig } from '@/hooks/use-config'
import { useGamificationProfile } from '@/hooks/use-gamification'
import { useHabitDetail, useHabitMetrics, useHabits } from '@/hooks/use-habit-queries'
import { useNotificationInbox } from '@/hooks/use-notification-inbox'
import { useNotifications } from '@/hooks/use-notifications'
import { useProactiveItem } from '@/hooks/use-proactive-item'
import { useProfile } from '@/hooks/use-profile'
import { useReferral } from '@/hooks/use-referral'
import { useSubscriptionPlans } from '@/hooks/use-subscription-plans'
import { useSubscriptionStatus } from '@/hooks/use-subscription-status'
import { setAccountId } from '@/lib/account-scope'
import { useAuthStore } from '@/stores/auth-store'

const TestRenderer = require('react-test-renderer')

vi.mock('react-i18next', () => {
  const translation = { i18n: { language: 'en', changeLanguage: () => Promise.resolve() } }
  return { useTranslation: () => translation }
})

const metrics = { currentStreak: 1, longestStreak: 1, weeklyCompletionRate: 50, monthlyCompletionRate: 50, totalCompletions: 1, lastCompletedDate: null }
const emptyPage = { items: [], page: 1, pageSize: 100, totalCount: 0, totalPages: 0 }
const billing = { status: 'active', currentPeriodEnd: '2026-12-31T00:00:00Z', cancelAtPeriodEnd: false, interval: 'month', amountPerPeriod: 999, currency: 'usd', paymentMethod: null, recentInvoices: [] }
const status: SubscriptionStatus = { plan: 'pro', hasProAccess: true, isTrialActive: false, trialEndsAt: null, planExpiresAt: null, aiMessagesUsed: 0, aiMessagesLimit: 50, isLifetimePro: false, subscriptionInterval: 'monthly', source: 'stripe' }
const price = { unitAmount: 999, currency: 'usd' }
const plans = { monthly: price, yearly: price, savingsPercent: 0, couponPercentOff: null, currency: 'usd' }
const referral = { code: 'ABC123', link: 'https://app.useorbit.org/r/ABC123', stats: { referralCode: 'ABC123', referralLink: 'https://app.useorbit.org/r/ABC123', successfulReferrals: 3, pendingReferrals: 1, maxReferrals: 10, rewardType: 'discount', discountPercent: 10 } }
const notifications = { items: [createMockNotification()], unreadCount: 1 }
const calendarMonth = { habits: [], logs: {} }
const fetchStub = vi.fn<typeof fetch>()

describe('mobile query hook render scope', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let renderer: { unmount: () => void } | undefined

  beforeEach(() => {
    fetchStub.mockReset()
    vi.stubGlobal('fetch', fetchStub)
    useAuthStore.setState({ isAuthenticated: true })
    setAccountId('account-a')
  })

  afterEach(async () => {
    await TestRenderer.act(() => { renderer?.unmount() })
    queryClient.clear()
    setAccountId(null)
  })

  it.each([
    { name: 'useProfile', body: createMockProfile(), queryKey: profileKeys.all, useRead: () => useProfile().profile },
    { name: 'useHabits', body: emptyPage, queryKey: habitKeys.lists(), useRead: () => useHabits({}).data },
    { name: 'useHabitMetrics', body: metrics, queryKey: habitKeys.metrics('h-1'), useRead: () => useHabitMetrics('h-1').data },
    { name: 'useConfig', body: createMockConfigResponse(), queryKey: configKeys.all, useRead: () => useConfig().resolvedConfig },
    { name: 'useBilling', body: billing, queryKey: subscriptionKeys.billing(), useRead: () => useBilling(true).billing },
    { name: 'useSubscriptionStatus', body: status, queryKey: subscriptionKeys.status(), useRead: () => useSubscriptionStatus().status },
    { name: 'useSubscriptionPlans', body: plans, queryKey: subscriptionKeys.plans(), useRead: () => useSubscriptionPlans().plans },
    { name: 'useReferral', body: referral, queryKey: referralKeys.all, useRead: () => useReferral().stats },
    { name: 'useNotifications', body: notifications, queryKey: notificationKeys.all, useRead: () => useNotifications().data },
    { name: 'useNotificationInbox', body: notifications, queryKey: notificationKeys.all, useRead: () => useNotificationInbox().data },
    { name: 'useGamificationProfile', body: createMockGamificationProfile(), queryKey: gamificationKeys.all, useRead: () => useGamificationProfile().profile },
    { name: 'useCalendarData', body: calendarMonth, queryKey: habitKeys.all, useRead: () => useCalendarData(new Date(2026, 8, 1)).dayMap },
    { name: 'useProactiveItem', body: createMockProactiveItem(), queryKey: proactiveKeys.current(), useRead: () => useProactiveItem().item },
  ])('does not render a $name consumer for a background refetch with equal data', async ({ body, queryKey, useRead }) => {
    fetchStub.mockImplementation(() => Promise.resolve(Response.json(body)))
    let renders = 0
    let observed: unknown
    function Consumer() {
      renders += 1
      observed = useRead()
      return null
    }
    await TestRenderer.act(() => {
      renderer = TestRenderer.create(<QueryClientProvider client={queryClient}><Consumer /></QueryClientProvider>)
    })
    await vi.waitFor(() => expect(observed).toBeTruthy())
    await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0))
    await TestRenderer.act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    const settledRenders = renders
    const reads = fetchStub.mock.calls.length

    await TestRenderer.act(async () => {
      await queryClient.refetchQueries({ queryKey })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(fetchStub.mock.calls.length).toBeGreaterThan(reads)
    expect(renders).toBe(settledRenders)
  })

  it('renders a consumer that reads isFetching while its refetch is in flight', async () => {
    fetchStub.mockRejectedValueOnce(new Error('unavailable')).mockReturnValue(new Promise(() => {}))
    let observed: Pick<ReturnType<typeof useHabitDetail>, 'data' | 'isFetching' | 'retry'> | undefined
    function Consumer() {
      const detail = useHabitDetail('h-1')
      observed = { data: detail.data, isFetching: detail.isFetching, retry: detail.retry }
      return null
    }
    await TestRenderer.act(() => {
      renderer = TestRenderer.create(<QueryClientProvider client={queryClient}><Consumer /></QueryClientProvider>)
    })
    await vi.waitFor(() => expect(observed?.isFetching).toBe(false))

    await TestRenderer.act(() => { void observed?.retry() })

    await vi.waitFor(() => expect(observed?.isFetching).toBe(true))
  })
})
