import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { ApiClientError } from '@orbit/shared/utils'
import { habitSuggestionDraftFixture as draft, makeHabitSuggestionMessage, makeHabitSuggestionPreview, makeHabitSuggestionBatchPreview } from '@orbit/shared/test-support/chat-fixtures'
import { stubApiFetch, type ApiRequest } from '@/__tests__/support/api-fetch'
import { useHabitSuggestionActions } from '@/hooks/use-habit-suggestion-actions'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useChatStore } from '@/stores/chat-store'

let tree: ReactTestRenderer & { unmount: () => void }
let requests: ApiRequest[]
let answer: (request: ApiRequest) => Response | Promise<Response | undefined> | undefined
const refined = { ...draft, title: 'Read a page' }

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(subscriptionKeys.status(), {})
  client.setQueryData(profileKeys.detail(), {})
  client.setQueryData(habitKeys.lists(), [])
  const allowanceInvalidated = () => [subscriptionKeys.status(), profileKeys.detail(), habitKeys.lists()].map(key => client.getQueryState(key)?.isInvalidated)
  let actions!: ReturnType<typeof useHabitSuggestionActions>
  function Harness() { actions = useHabitSuggestionActions('suggestions', 'pt-BR'); return null }
  await act(() => { tree = create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  return { actions, allowanceInvalidated }
}

beforeEach(() => {
  useChatStore.setState({ messages: [makeHabitSuggestionMessage()] })
  answer = ({ path }) => Response.json(path === API.chat.refineHabitSuggestion ? refined : makeHabitSuggestionPreview())
  requests = stubApiFetch(request => answer(request))
})
afterEach(async () => {
  await act(() => tree.unmount())
  vi.unstubAllGlobals()
})

describe('mobile habit suggestion action adapter', () => {
  it('sends the refinement with boundary validation and refreshes allowance', async () => {
    const { actions, allowanceInvalidated } = await mount()
    expect(await actions.refine(draft, 'one page')).toEqual(refined)
    expect(requests).toEqual([{ method: 'POST', path: API.chat.refineHabitSuggestion, body: { draft, instruction: 'one page', language: 'pt-BR' } }])
    expect(allowanceInvalidated()).toEqual([true, true, false])
  })

  it('rejects a refinement that fails the draft schema and leaves the allowance alone', async () => {
    answer = () => Response.json({ ...refined, id: 'not-a-uuid' })
    const { actions, allowanceInvalidated } = await mount()
    await expect(actions.refine(draft, 'one page')).rejects.toMatchObject({ status: 502, message: expect.stringContaining(API.chat.refineHabitSuggestion) })
    expect(allowanceInvalidated()).toEqual([false, false, false])
  })

  it.each([false, true])('returns a validated preview for all=%s', async all => {
    const response = all ? makeHabitSuggestionBatchPreview() : makeHabitSuggestionPreview()
    answer = () => Response.json(response)
    const { actions } = await mount()
    expect(await actions.preview([draft], all)).toEqual({ response })
    expect(requests).toEqual([{
      method: 'POST', path: all ? API.chat.previewAllHabitSuggestions : API.chat.previewHabitSuggestion,
      body: all ? { drafts: [draft], language: 'pt-BR' } : { draft, language: 'pt-BR' },
    }])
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
    expect(allowanceInvalidated()).toEqual([false, false, false])
  })

  it.each(['refine', 'preview'] as const)('sends no %s request when the account changed before the call', async operation => {
    const { actions } = await mount()
    advanceAccountGeneration()
    const request = operation === 'refine' ? actions.refine(draft, 'one page') : actions.preview([draft], false)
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
    expect(allowanceInvalidated()).toEqual([false, false, false])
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
