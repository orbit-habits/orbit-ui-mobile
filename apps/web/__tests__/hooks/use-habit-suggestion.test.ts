import allowanceRefusals from '@orbit/shared/test-support/astra-allowance-refusals.fixture.json'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { useAuthStore } from '@/stores/auth-store'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { API } from '@orbit/shared/api'
import { stubUpstream } from '@/__tests__/support/server-api'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useOnboardingSuggestion } from '@/hooks/use-onboarding-suggestion'
import { extractBackendErrorCode } from '@orbit/shared/utils'
import type { HabitSetupSuggestion } from '@orbit/shared/types/habit'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

function makeSuggestion(overrides: Partial<HabitSetupSuggestion> = {}): HabitSetupSuggestion {
  return {
    emoji: '🏃',
    frequencyUnit: 'Day',
    frequencyQuantity: 1,
    days: ['Monday'],
    isFlexible: false,
    flexibleTarget: null,
    dueTime: null,
    subHabits: ['Warm up'],
    checklistItems: [],
    ...overrides,
  }
}

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('useHabitSuggestion', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns the parsed suggestion and refreshes allowance queries on success', async () => {
    const requests = stubUpstream(() => Response.json(makeSuggestion()))
    const queryClient = createClient()
    queryClient.setQueryData(subscriptionKeys.status(), {})
    queryClient.setQueryData(profileKeys.detail(), {})

    const { result } = renderHook(() => useHabitSuggestion(), {
      wrapper: createWrapper(queryClient),
    })

    const suggestion = await result.current.mutateAsync({ title: 'Run', language: 'en' })

    expect(requests).toEqual([{ method: 'POST', path: API.habits.suggestSetup, body: { title: 'Run', language: 'en', stage: 'schedule' } }])
    expect(suggestion.emoji).toBe('🏃')
    expect(suggestion.frequencyUnit).toBe('Day')
    await waitFor(() => {
      expect(queryClient.getQueryState(subscriptionKeys.status())?.isInvalidated).toBe(true)
      expect(queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
    })
  })

  it('asks the schedule, then the lists, and gives the caller both', async () => {
    const requests = stubUpstream((request) => Response.json((request.body as { stage: string }).stage === 'schedule'
      ? makeSuggestion({ subHabits: [], isComplete: false })
      : makeSuggestion({ isComplete: true })))
    const { result } = renderHook(() => useHabitSuggestion(), { wrapper: createWrapper(createClient()) })
    const onSchedule = vi.fn()

    const suggestion = await result.current.mutateAsync({ title: 'Run', language: 'en', onSchedule })

    expect(requests.map(({ body }) => body)).toEqual([
      { title: 'Run', language: 'en', stage: 'schedule' },
      { title: 'Run', language: 'en', stage: 'details' },
    ])
    expect(onSchedule).toHaveBeenCalledWith(expect.objectContaining({ subHabits: [] }))
    expect(suggestion.subHabits).toEqual(['Warm up'])
  })

  it.each([
    ['answers a cached title', true],
    ['comes from an API without stages', undefined],
  ])('makes one call when the first answer %s', async (_case, isComplete) => {
    const requests = stubUpstream(() => Response.json(makeSuggestion({ isComplete })))
    const { result } = renderHook(() => useHabitSuggestion(), { wrapper: createWrapper(createClient()) })
    const suggestion = await result.current.mutateAsync({ title: 'Run', language: 'en' })
    expect(requests).toHaveLength(1)
    expect(suggestion.subHabits).toEqual(['Warm up'])
  })

  it('marks a failed lists call and refreshes the allowance that the first call used', async () => {
    const answers = [Response.json(makeSuggestion({ subHabits: [], isComplete: false })), Response.json({ error: 'failed' }, { status: 500 })]
    const requests = stubUpstream(() => answers.shift()!)
    const queryClient = createClient()
    queryClient.setQueryData(subscriptionKeys.status(), {})
    queryClient.setQueryData(profileKeys.detail(), {})
    const { result } = renderHook(() => useHabitSuggestion(), { wrapper: createWrapper(queryClient) })
    await expect(result.current.mutateAsync({ title: 'Run', language: 'en' })).resolves.toMatchObject({ detailsFailed: true })
    expect(requests).toHaveLength(2)
    expect(queryClient.getQueryState(subscriptionKeys.status())?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
  })

  it('rejects an account-changed refusal of the lists call, so the account reset runs', async () => {
    const answers = [Response.json(makeSuggestion({ subHabits: [], isComplete: false })), Response.json({ errorCode: 'ACCOUNT_CHANGED' }, { status: 409 })]
    stubUpstream(() => answers.shift()!)
    const { result } = renderHook(() => useHabitSuggestion(), { wrapper: createWrapper(createClient()) })
    await expect(result.current.mutateAsync({ title: 'Run', language: 'en' })).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })
  })

  it('keeps the signed-in introduction at one call without a stage', async () => {
    const requests = stubUpstream(() => Response.json(makeSuggestion()))
    const { result } = renderHook(() => useOnboardingSuggestion(true), { wrapper: createWrapper(createClient()) })
    await result.current.mutateAsync({ title: 'Run', language: 'en' })
    expect(requests.map(({ body }) => body)).toEqual([{ title: 'Run', language: 'en' }])
  })

  it.each(allowanceRefusals)('refreshes the $period allowance after a producer refusal in $locale for habits and onboarding', async ({ body }) => {
    stubUpstream(() => Response.json(body, { status: 403 }))
    const queryClient = createClient()
    queryClient.setQueryData(profileKeys.detail(), { aiMessagesUsed: 0 })

    const { result } = renderHook(() => useHabitSuggestion(), {
      wrapper: createWrapper(queryClient),
    })

    let caught: unknown
    try {
      await result.current.mutateAsync({ title: 'Run', language: 'en' })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeTruthy()
    expect(extractBackendErrorCode(caught)).toBe('PAY_GATE')
    expect(queryClient.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
  })

  it('rejects when the response fails schema validation', async () => {
    stubUpstream(() => Response.json({ emoji: 123 }))
    const queryClient = createClient()

    const { result } = renderHook(() => useHabitSuggestion(), {
      wrapper: createWrapper(queryClient),
    })

    await expect(
      result.current.mutateAsync({ title: 'Run', language: 'en' }),
    ).rejects.toBeTruthy()
  })
})
