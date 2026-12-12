import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { habitSuggestionDraftFixture as draft, makeHabitSuggestionMessage, makeHabitSuggestionPreview, makeHabitSuggestionBatchPreview } from '@orbit/shared/test-support/chat-fixtures'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useHabitSuggestionActions } from '@/hooks/use-habit-suggestion-actions'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useChatStore } from '@/stores/chat-store'

const requests: { method: string; path: string; body: unknown }[] = []
let answer: (path: string) => Response | Promise<Response>
const refined = { ...draft, title: 'Read a page' }
let tree: ReactTestRenderer & { unmount: () => void }

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(subscriptionKeys.status(), {})
  client.setQueryData(profileKeys.detail(), {})
  const allowanceInvalidated = () => [subscriptionKeys.status(), profileKeys.detail()].map(key => client.getQueryState(key)?.isInvalidated)
  let actions!: ReturnType<typeof useHabitSuggestionActions>
  function Harness() { actions = useHabitSuggestionActions('suggestions', 'pt-BR'); return null }
  await act(() => { tree = create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  return { actions, allowanceInvalidated }
}

beforeEach(async () => {
  requests.length = 0
  answer = path => Response.json(path === API.chat.refineHabitSuggestion ? refined : makeHabitSuggestionPreview())
  await setToken('access-token')
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const path = new URL(input, 'http://localhost').pathname
    requests.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null })
    return Promise.resolve(answer(path))
  })
  useChatStore.setState({ messages: [makeHabitSuggestionMessage()] })
})
afterEach(async () => { await act(() => tree.unmount()); vi.unstubAllGlobals(); await clearAllTokens() })

describe('mobile habit suggestion action adapter', () => {
  it('sends the refinement with boundary validation and refreshes allowance', async () => {
    const { actions, allowanceInvalidated } = await mount()
    expect(await actions.refine(draft, 'one page')).toEqual(refined)
    expect(requests).toEqual([{ method: 'POST', path: API.chat.refineHabitSuggestion, body: { draft, instruction: 'one page', language: 'pt-BR' } }])
    expect(allowanceInvalidated()).toEqual([true, true])
  })

  it.each([false, true])('returns a validated preview for all=%s', async all => {
    const response = all ? makeHabitSuggestionBatchPreview() : makeHabitSuggestionPreview()
    answer = () => Response.json(response)
    const { actions } = await mount()
    expect(await actions.preview([draft], all)).toEqual({ response })
    expect(requests).toEqual([{ method: 'POST', path: all ? API.chat.previewAllHabitSuggestions : API.chat.previewHabitSuggestion, body: all ? { drafts: [draft], language: 'pt-BR' } : { draft, language: 'pt-BR' } }])
  })

  it('returns the unavailable draft index for a batch conflict', async () => {
    answer = () => Response.json({ error: 'Unavailable', errorCode: 'HABIT_SUGGESTION_UNAVAILABLE', draftIndex: 1 }, { status: 400 })
    const { actions } = await mount()
    expect(await actions.preview([draft], true)).toEqual({ conflictIndex: 1 })
  })

  it.each([
    { error: 'Unavailable', errorCode: 'OTHER', draftIndex: 0 },
    { error: 'Unavailable', errorCode: 'HABIT_SUGGESTION_UNAVAILABLE', draftIndex: -1 },
    null,
  ])('rejects an unrecognized conflict payload %j', async payload => {
    answer = () => Response.json(payload, { status: 400 })
    const { actions } = await mount()
    await expect(actions.preview([draft], true)).rejects.toMatchObject({ status: 400 })
  })

  it('rejects a malformed preview instead of reporting success', async () => {
    answer = () => Response.json({ operation: {} })
    const { actions } = await mount()
    await expect(actions.preview([draft], false)).rejects.toThrow()
  })

  it.each(['refine', 'preview'] as const)('propagates an unexpected %s failure', async operation => {
    const failure = new Error('Offline')
    answer = () => Promise.reject(failure)
    const { actions, allowanceInvalidated } = await mount()
    const request = operation === 'refine' ? actions.refine(draft, 'one page') : actions.preview([draft], false)
    await expect(request).rejects.toBe(failure)
    expect(allowanceInvalidated()).toEqual([false, false])
  })

  it.each(['refine', 'preview'] as const)('rejects %s without a request once the account changes', async operation => {
    const { actions } = await mount()
    const request = operation === 'refine' ? actions.refine(draft, 'one page') : actions.preview([draft], false)
    advanceAccountGeneration()
    await expect(request).rejects.toThrow('Account changed')
    expect(requests).toEqual([])
  })

  it('does not refresh the next account after an in-flight refinement', async () => {
    let finish!: () => void
    answer = () => new Promise(resolve => { finish = () => resolve(Response.json(refined)) })
    const { actions, allowanceInvalidated } = await mount()
    expect(actions.isCurrent()).toBe(true)
    const request = actions.refine(draft, 'one page')
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
    advanceAccountGeneration()
    finish()
    expect(await request).toEqual(refined)
    expect(actions.isCurrent()).toBe(false)
    expect(allowanceInvalidated()).toEqual([false, false])
  })

  it('transitions only the owning message', async () => {
    const other = { ...makeHabitSuggestionMessage(), id: 'other' }
    useChatStore.setState({ messages: [makeHabitSuggestionMessage(), other] })
    const { actions } = await mount()
    actions.transition(message => ({ ...message, appliedHabitSuggestions: [draft.id] }))
    expect(useChatStore.getState().messages[0]?.appliedHabitSuggestions).toEqual([draft.id])
    expect(useChatStore.getState().messages[1]).toEqual(other)
  })
})
