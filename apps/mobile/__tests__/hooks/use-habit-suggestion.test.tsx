import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { stubApiFetch } from '@/__tests__/support/api-fetch'
import '@/stores/auth-store'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useOnboardingSuggestion } from '@/hooks/use-onboarding-suggestion'

vi.mock('@react-native-community/netinfo', () => ({
  default: { addEventListener: () => () => {}, fetch: () => Promise.resolve({ isConnected: true, isInternetReachable: true }) },
}))

const validSuggestion = {
  emoji: '🏃',
  frequencyUnit: 'Day',
  frequencyQuantity: 1,
  days: ['Monday'],
  isFlexible: false,
  flexibleTarget: null,
  dueTime: null,
  subHabits: ['Warm up'],
  checklistItems: [],
}

let tree: ReactTestRenderer

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(subscriptionKeys.status(), {})
  client.setQueryData(profileKeys.detail(), {})
  client.setQueryData(habitKeys.lists(), [])
  const allowanceInvalidated = () => [subscriptionKeys.status(), profileKeys.detail(), habitKeys.lists()].map((key) => client.getQueryState(key)?.isInvalidated)
  let mutation!: ReturnType<typeof useHabitSuggestion>
  function Harness() { mutation = useHabitSuggestion(); return null }
  await act(() => { tree = create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  const mutate = async (data: Parameters<typeof mutation.mutateAsync>[0]) => {
    let result!: Awaited<ReturnType<typeof mutation.mutateAsync>>
    await act(async () => { result = await mutation.mutateAsync(data) })
    return result
  }
  return { mutate, allowanceInvalidated }
}

afterEach(async () => {
  await act(() => { tree.unmount() })
  vi.unstubAllGlobals()
})

describe('mobile useHabitSuggestion', () => {
  it('returns the parsed suggestion, sends the request and refreshes the allowance queries', async () => {
    const requests = stubApiFetch(() => Response.json(validSuggestion))
    const { mutate, allowanceInvalidated } = await mount()
    const result = await mutate({ title: 'Run', language: 'en' })
    expect(requests).toEqual([{ method: 'POST', path: API.habits.suggestSetup, body: { title: 'Run', language: 'en', stage: 'schedule' } }])
    expect(result.emoji).toBe('🏃')
    expect(result.frequencyUnit).toBe('Day')
    await vi.waitFor(() => expect(allowanceInvalidated()).toEqual([true, true, false]))
  })

  it('asks the schedule, then the lists, and gives the caller both', async () => {
    const answers = [{ ...validSuggestion, subHabits: [], isComplete: false }, { ...validSuggestion, isComplete: true }]
    const requests = stubApiFetch(() => Response.json(answers.shift()))
    const { mutate } = await mount()
    const onSchedule = vi.fn()

    const result = await mutate({ title: 'Run', language: 'en', onSchedule })

    expect(requests.map(({ body }) => body)).toEqual([
      { title: 'Run', language: 'en', stage: 'schedule' },
      { title: 'Run', language: 'en', stage: 'details' },
    ])
    expect(onSchedule).toHaveBeenCalledWith(expect.objectContaining({ subHabits: [] }))
    expect(result.subHabits).toEqual(['Warm up'])
  })

  it.each([
    ['answers a cached title', true],
    ['comes from an API without stages', undefined],
  ])('makes one call when the first answer %s', async (_case, isComplete) => {
    const requests = stubApiFetch(() => Response.json({ ...validSuggestion, isComplete }))
    const { mutate } = await mount()
    const result = await mutate({ title: 'Run', language: 'en' })
    expect(requests).toHaveLength(1)
    expect(result.subHabits).toEqual(['Warm up'])
  })

  it('rejects when the lists call fails and still refreshes the allowance that the first call used', async () => {
    const answers = [Response.json({ ...validSuggestion, subHabits: [], isComplete: false }), Response.json({ error: 'failed' }, { status: 500 })]
    const requests = stubApiFetch(() => answers.shift())
    const { mutate, allowanceInvalidated } = await mount()
    await expect(mutate({ title: 'Run' })).rejects.toMatchObject({ status: 500 })
    expect(requests).toHaveLength(2)
    expect(allowanceInvalidated()).toEqual([true, true, false])
  })

  it('keeps the signed-in introduction at one call without a stage', async () => {
    const requests = stubApiFetch(() => Response.json(validSuggestion))
    let introduction!: ReturnType<typeof useOnboardingSuggestion>
    function Harness() { introduction = useOnboardingSuggestion(true); return null }
    await act(() => { tree = create(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>) })
    await act(async () => { await introduction.mutateAsync({ title: 'Run', language: 'en' }) })
    expect(requests.map(({ body }) => body)).toEqual([{ title: 'Run', language: 'en' }])
  })

  it('rejects an API refusal and leaves the allowance queries alone', async () => {
    stubApiFetch(() => Response.json({ error: 'limit reached' }, { status: 403 }))
    const { mutate, allowanceInvalidated } = await mount()
    await expect(mutate({ title: 'Run' })).rejects.toMatchObject({ status: 403 })
    expect(allowanceInvalidated()).toEqual([false, false, false])
  })

  it('rejects a response that fails the schema and leaves the allowance queries alone', async () => {
    stubApiFetch(() => Response.json({ emoji: 123 }))
    const { mutate, allowanceInvalidated } = await mount()
    await expect(mutate({ title: 'Run' })).rejects.toMatchObject({ status: 502 })
    expect(allowanceInvalidated()).toEqual([false, false, false])
  })
})
