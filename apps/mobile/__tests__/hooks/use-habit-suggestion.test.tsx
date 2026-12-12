import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { habitSetupSuggestionSchema } from '@orbit/shared/types/habit'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'

const TestRenderer = require('react-test-renderer') as typeof import('react-test-renderer')

const mocks = vi.hoisted(() => ({ apiClient: vi.fn() }))

vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

let client: QueryClient
let tree: ReturnType<typeof TestRenderer.create>

async function mount() {
  let suggestion!: ReturnType<typeof useHabitSuggestion>
  function Harness() {
    suggestion = useHabitSuggestion()
    return null
  }
  await TestRenderer.act(() => {
    tree = TestRenderer.create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>)
  })
  return suggestion
}

function allowanceInvalidated() {
  return [subscriptionKeys.status(), profileKeys.detail()].map((key) => client.getQueryState(key)?.isInvalidated)
}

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

describe('mobile useHabitSuggestion', () => {
  beforeEach(() => {
    mocks.apiClient.mockReset()
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(subscriptionKeys.status(), {})
    client.setQueryData(profileKeys.detail(), {})
  })

  afterEach(async () => {
    await TestRenderer.act(() => tree.update(<></>))
    client.clear()
  })

  it('POSTs to the suggest-setup endpoint and forwards the response schema for boundary validation', async () => {
    mocks.apiClient.mockResolvedValue(validSuggestion)
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await expect(suggestion.mutateAsync({ title: 'Run', language: 'en' })).resolves.toEqual(validSuggestion)
    })

    expect(mocks.apiClient).toHaveBeenCalledWith(
      API.habits.suggestSetup,
      {
        method: 'POST',
        body: JSON.stringify({ title: 'Run', language: 'en' }),
      },
      habitSetupSuggestionSchema,
    )
  })

  it('invalidates the allowance queries on success', async () => {
    mocks.apiClient.mockResolvedValue(validSuggestion)
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await suggestion.mutateAsync({ title: 'Run', language: 'en' })
    })

    expect(allowanceInvalidated()).toEqual([true, true])
  })

  it('propagates an apiClient error and keeps the allowance queries', async () => {
    mocks.apiClient.mockRejectedValue(new Error('limit reached'))
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await expect(suggestion.mutateAsync({ title: 'Run', language: 'en' })).rejects.toThrow('limit reached')
    })

    expect(allowanceInvalidated()).toEqual([false, false])
  })
})
