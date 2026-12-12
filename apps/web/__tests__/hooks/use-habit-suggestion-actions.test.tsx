import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { habitSuggestionDraftFixture as draft, makeHabitSuggestionMessage, makeHabitSuggestionPreview } from '@orbit/shared/test-support/chat-fixtures'
import { stubUpstream, type UpstreamRequest } from '@/__tests__/support/server-api'
import { useHabitSuggestionActions } from '@/hooks/use-habit-suggestion-actions'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAuthStore } from '@/stores/auth-store'
import { useChatStore } from '@/stores/chat-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))

let requests: UpstreamRequest[]
let answer: (request: UpstreamRequest) => Response | Promise<Response | undefined> | undefined
const refined = { ...draft, title: 'Read a page' }

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(subscriptionKeys.status(), {})
  client.setQueryData(profileKeys.detail(), {})
  const allowanceInvalidated = () => [subscriptionKeys.status(), profileKeys.detail()].map(key => client.getQueryState(key)?.isInvalidated)
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { ...renderHook(() => useHabitSuggestionActions('suggestions', 'pt-BR'), { wrapper }), allowanceInvalidated }
}

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Person', email: 'person@example.com' })
  useChatStore.setState({ messages: [makeHabitSuggestionMessage()] })
  answer = ({ path }) => Response.json(path === API.chat.refineHabitSuggestion ? refined : makeHabitSuggestionPreview())
  requests = stubUpstream((request) => answer(request))
})

afterEach(() => vi.unstubAllGlobals())

describe('web habit suggestion action adapter', () => {
  it('returns the refinement and refreshes allowance for the intended account', async () => {
    const { result, allowanceInvalidated } = mount()
    expect(await result.current.refine(draft, 'one page')).toEqual(refined)
    expect(requests).toEqual([{ method: 'POST', path: API.chat.refineHabitSuggestion, body: { draft, instruction: 'one page', language: 'pt-BR' } }])
    expect(allowanceInvalidated()).toEqual([true, true])
  })

  it.each([false, true])('returns the preview with all=%s and preserves the account intent', async all => {
    const { result } = mount()
    expect(await result.current.preview([draft], all)).toEqual({ response: makeHabitSuggestionPreview() })
    expect(requests).toEqual([{ method: 'POST', path: all ? API.chat.previewAllHabitSuggestions : API.chat.previewHabitSuggestion, body: all ? { drafts: [draft], language: 'pt-BR' } : { draft, language: 'pt-BR' } }])
  })

  it.each(['refine', 'preview'] as const)('rejects %s without a request when the cookie holds another account', async operation => {
    useAuthStore.getState().setAuth({ userId: 'account-b', name: 'Person', email: 'person@example.com' })
    const { result } = mount()
    await expect(operation === 'refine' ? result.current.refine(draft, 'one page') : result.current.preview([draft], false)).rejects.toMatchObject({ status: 409 })
    expect(requests).toEqual([])
  })

  it('returns a conflict for the caller to mark the unavailable card', async () => {
    answer = () => Response.json({ error: 'Unavailable', errorCode: 'HABIT_SUGGESTION_UNAVAILABLE', draftIndex: 0 }, { status: 400 })
    const { result } = mount()
    expect(await result.current.preview([draft], true)).toEqual({ conflictIndex: 0 })
  })

  it.each(['refine', 'preview'] as const)('rejects a failed %s action', async operation => {
    answer = () => Response.json({ error: 'Unavailable' }, { status: 503 })
    const { result, allowanceInvalidated } = mount()
    const request = operation === 'refine' ? result.current.refine(draft, 'one page') : result.current.preview([draft], false)
    await expect(request).rejects.toThrow('Unavailable')
    expect(allowanceInvalidated()).toEqual([false, false])
  })

  it('does not refresh the next account when an in-flight refinement completes', async () => {
    let finish!: () => void
    answer = () => new Promise(resolve => { finish = () => resolve(Response.json(refined)) })
    const { result, allowanceInvalidated } = mount()
    const request = result.current.refine(draft, 'one page')
    advanceAccountGeneration()
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    finish()
    expect(await request).toEqual(refined)
    expect(result.current.isCurrent()).toBe(false)
    expect(allowanceInvalidated()).toEqual([false, false])
  })

  it('recognizes an account identity change', () => {
    const { result } = mount()
    expect(result.current.isCurrent()).toBe(true)
    useAuthStore.getState().setAuth({ userId: 'account-b', name: 'Person', email: 'person@example.com' })
    expect(result.current.isCurrent()).toBe(false)
  })

  it('transitions only the owning message', () => {
    const other = { ...makeHabitSuggestionMessage(), id: 'other' }
    useChatStore.setState({ messages: [makeHabitSuggestionMessage(), other] })
    const { result } = mount()
    result.current.transition(message => ({ ...message, appliedHabitSuggestions: [draft.id] }))
    expect(useChatStore.getState().messages[0]?.appliedHabitSuggestions).toEqual([draft.id])
    expect(useChatStore.getState().messages[1]).toEqual(other)
  })
})
