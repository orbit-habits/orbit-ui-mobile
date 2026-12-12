import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API, MAX_CLARIFICATION_VALUE_LENGTH } from '@orbit/shared/api'
import { habitKeys } from '@orbit/shared/query'
import type { AgentExecuteOperationResponse } from '@orbit/shared/types'
import { useResolveClarification } from '@/hooks/use-resolve-clarification'

const TestRenderer = require('react-test-renderer')

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
const refreshedKeys = [
  habitKeys.list({}),
  habitKeys.search({}),
  habitKeys.count(),
  habitKeys.summary('2099-01-01', '2099-01-07'),
]

function invalidatedKeys() {
  return client
    .getQueryCache()
    .findAll({ predicate: (query) => query.state.isInvalidated })
    .map((query) => query.queryKey)
}

function renderResolver() {
  let mutation!: ReturnType<typeof useResolveClarification>
  function Harness() {
    mutation = useResolveClarification()
    return null
  }
  TestRenderer.act(() => {
    TestRenderer.create(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    )
  })
  return async (operationId: string, value: string) =>
    await TestRenderer.act(async () => await mutation.mutateAsync({ operationId, value }))
}

function respondWith(status: AgentExecuteOperationResponse['operation']['status']) {
  const body: AgentExecuteOperationResponse = {
    operation: {
      operationId: 'op-1',
      sourceName: 'update_habit',
      riskClass: 'Low',
      confirmationRequirement: 'None',
      status,
    },
  }
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(body)))
}

describe('mobile useResolveClarification', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    for (const key of [...refreshedKeys, habitKeys.detail('habit-1')]) client.setQueryData(key, [])
  })

  afterEach(() => client.clear())

  it('POSTs the trimmed value to the clarification-resolve endpoint for a valid input', async () => {
    respondWith('Succeeded')

    await renderResolver()('op-42', 'the gym')

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(API.ai.clarificationResolve('op-42')),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ value: 'the gym' }) }),
    )
  })

  it.each([
    ['empty or whitespace', '   '],
    ['over the max length', 'x'.repeat(MAX_CLARIFICATION_VALUE_LENGTH + 1)],
  ])('throws a 400 without calling the API when the value is %s', async (_case, value) => {
    await expect(renderResolver()('op-1', value)).rejects.toMatchObject({
      message: 'Invalid value',
      status: 400,
    })

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts a value exactly at the max length', async () => {
    respondWith('Succeeded')

    await renderResolver()('op-1', 'x'.repeat(MAX_CLARIFICATION_VALUE_LENGTH))

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('invalidates the habit list, search, count, and summary caches when the operation Succeeded', async () => {
    respondWith('Succeeded')

    await renderResolver()('op-1', 'the gym')

    expect(invalidatedKeys()).toEqual(refreshedKeys)
  })

  it.each(['Failed', 'PendingConfirmation'] as const)('does not invalidate any cache when the operation is %s', async (status) => {
    respondWith(status)

    await renderResolver()('op-1', 'the gym')

    expect(invalidatedKeys()).toEqual([])
  })
})
