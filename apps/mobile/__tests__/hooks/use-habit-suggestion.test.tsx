import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'

const TestRenderer = require('react-test-renderer') as typeof import('react-test-renderer')

const requests: { method: string; path: string; body: unknown }[] = []
let answer: () => Response | Promise<Response>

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
  beforeEach(async () => {
    requests.length = 0
    answer = () => Response.json(validSuggestion)
    await setToken('access-token')
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      requests.push({ method: init?.method ?? 'GET', path: new URL(input, 'http://localhost').pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null })
      return Promise.resolve(answer())
    })
    client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    client.setQueryData(subscriptionKeys.status(), {})
    client.setQueryData(profileKeys.detail(), {})
  })

  afterEach(async () => {
    await TestRenderer.act(() => tree.update(<></>))
    client.clear()
    vi.unstubAllGlobals()
    await clearAllTokens()
  })

  it('POSTs to the suggest-setup endpoint and returns the suggestion', async () => {
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await expect(suggestion.mutateAsync({ title: 'Run', language: 'en' })).resolves.toEqual(validSuggestion)
    })

    expect(requests).toEqual([{ method: 'POST', path: API.habits.suggestSetup, body: { title: 'Run', language: 'en' } }])
  })

  it('rejects a response that fails the schema and keeps the allowance queries', async () => {
    answer = () => Response.json({ emoji: 123 })
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await expect(suggestion.mutateAsync({ title: 'Run', language: 'en' })).rejects.toBeTruthy()
    })

    expect(allowanceInvalidated()).toEqual([false, false])
  })

  it('invalidates the allowance queries on success', async () => {
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await suggestion.mutateAsync({ title: 'Run', language: 'en' })
    })

    expect(allowanceInvalidated()).toEqual([true, true])
  })

  it('propagates an apiClient error and keeps the allowance queries', async () => {
    answer = () => Promise.reject(new Error('limit reached'))
    const suggestion = await mount()

    await TestRenderer.act(async () => {
      await expect(suggestion.mutateAsync({ title: 'Run', language: 'en' })).rejects.toThrow('limit reached')
    })

    expect(allowanceInvalidated()).toEqual([false, false])
  })
})
