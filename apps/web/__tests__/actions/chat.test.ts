import { createApiClientError } from '@orbit/shared/utils'
import { API } from '@orbit/shared/api'
import { buildChatClientContext } from '@orbit/shared/chat'
import { gamificationReadBlockResponseSchema, habitMonthReadBlockResponseSchema } from '@orbit/shared/types/chat'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { pendingOperationRevisionResultSchema } from '@orbit/shared/types'

const clientContext = buildChatClientContext({ platform: 'web', locale: 'pt-BR' })
const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) }).toString()

const mockServerAuthMutate = vi.fn()
const mockServerAuthFetch = vi.fn()
vi.mock('next-intl/server', () => ({ getLocale: async () => 'pt-BR' }))
vi.mock('@/lib/server-fetch', () => ({
  serverAuthMutate: mockServerAuthMutate,
  serverAuthFetch: mockServerAuthFetch,
}))

const {
  dismissChatOffers,
  closeChatBlock,
  getCurrentProactiveItem,
  refreshHabitMonth,
  refreshGamification,
  confirmPendingOperation,
  revisePendingOperation,
  refreshPendingOperation,
  issuePendingOperationStepUp,
  verifyPendingOperationStepUp,
  executePendingOperation,
} = await import('@/app/actions/chat')

describe('chat server actions', () => {
  beforeEach(() => {
    mockServerAuthMutate.mockReset()
  })

  it('returns a failed dismissal when the server refuses the write', async () => {
    const conversationId = '11111111-1111-4111-8111-111111111111'
    mockServerAuthMutate.mockRejectedValueOnce(createApiClientError(429, { errorCode: 'RATE_LIMITED', error: 'Too many requests' }, 'Rate limited'))
    await expect(dismissChatOffers(conversationId, ['offer'], 'account')).resolves.toMatchObject({ ok: false, status: 429, code: 'RATE_LIMITED' })
    expect(mockServerAuthMutate).toHaveBeenCalledWith(API.chat.dismissOffers, {
      method: 'POST', body: JSON.stringify({ conversationId, offerKeys: ['offer'] }),
    }, 'account')
  })

  it('closes one block through the close endpoint and returns a refusal with its status', async () => {
    const blockId = '22222222-2222-4222-8222-222222222222'
    mockServerAuthMutate.mockResolvedValueOnce(null)
    await expect(closeChatBlock(blockId, 'account')).resolves.toMatchObject({ ok: true })
    expect(mockServerAuthMutate).toHaveBeenCalledWith(API.chat.closeBlock(blockId), { method: 'POST' }, 'account')
    mockServerAuthMutate.mockRejectedValueOnce(createApiClientError(409, { error: 'Answered' }, 'Answered'))
    await expect(closeChatBlock(blockId, 'account')).resolves.toMatchObject({ ok: false, status: 409 })
    await expect(closeChatBlock('not-a-block', 'account')).rejects.toThrow()
    expect(mockServerAuthMutate).toHaveBeenCalledTimes(2)
  })

  it('negotiates proactive parts using the shared chat capabilities', async () => {
    await getCurrentProactiveItem()
    const [path] = mockServerAuthFetch.mock.calls[0]!
    const url = new URL(path, 'https://example.test')
    expect(url.pathname).toBe('/api/ai/proactive/current')
    expect(JSON.parse(url.searchParams.get('clientContext')!)).toMatchObject({
      platform: 'web', locale: 'pt-BR', supportsParts: true,
      partKinds: expect.arrayContaining(['habitList', 'goalList', 'calendar', 'daySummary', 'periodInsight']),
      supportsDatedHabitListCard: true,
    })
  })

  describe('pending-operation actions', () => {
    it('confirms a pending operation through the ai endpoint', async () => {
      mockServerAuthMutate.mockResolvedValue({
        pendingOperationId: 'pending-1',
        confirmationToken: 'confirm-token',
        expiresAtUtc: '2025-01-15T10:05:00Z',
      })

      const result = await confirmPendingOperation('pending-1', null)

      expect(result).toEqual({
        ok: true,
        data: {
          pendingOperationId: 'pending-1',
          confirmationToken: 'confirm-token',
          expiresAtUtc: '2025-01-15T10:05:00Z',
        },
      })
      expect(mockServerAuthMutate).toHaveBeenCalledWith(
        `/api/ai/pending-operations/pending-1/confirm?${query}`,
        { method: 'POST' },
        null,
      )
    })

    it('carries placement support when revising and refreshing a held preview', async () => {
      const request = { previewFingerprint: 'current', items: [{ itemId: '0', placement: 'checklist_item' as const }, { itemId: '1' }] }
      await revisePendingOperation('pending-1', request, null)
      expect(mockServerAuthMutate).toHaveBeenLastCalledWith('/api/ai/pending-operations/pending-1/revise',
        { method: 'POST', body: JSON.stringify({ ...request, clientContext }) }, null, pendingOperationRevisionResultSchema)
      await refreshPendingOperation('pending-1', null)
      expect(mockServerAuthMutate).toHaveBeenLastCalledWith(`/api/ai/pending-operations/pending-1/preview/refresh?${query}`,
        { method: 'POST' }, null, pendingOperationRevisionResultSchema)
    })

    it('requests a step-up challenge', async () => {
      mockServerAuthMutate.mockResolvedValue({
        challengeId: 'challenge-1',
        pendingOperationId: 'pending-1',
        expiresAtUtc: '2025-01-15T10:05:00Z',
      })

      const result = await issuePendingOperationStepUp('pending-1', 'en', null)

      expect(result.ok).toBe(true)
      expect(mockServerAuthMutate).toHaveBeenCalledWith(
        '/api/ai/pending-operations/pending-1/step-up',
        { method: 'POST', body: JSON.stringify({ language: 'en' }) },
        null,
      )
    })

    it('verifies a step-up challenge', async () => {
      mockServerAuthMutate.mockResolvedValue({ id: 'challenge-1' })

      const result = await verifyPendingOperationStepUp('pending-1', 'challenge-1', '123456', null)

      expect(result.ok).toBe(true)
      expect(mockServerAuthMutate).toHaveBeenCalledWith(
        '/api/ai/pending-operations/pending-1/step-up/verify',
        { method: 'POST', body: JSON.stringify({ challengeId: 'challenge-1', code: '123456' }) },
        null,
      )
    })

    it('forwards the backend error code when a pending-operation call fails', async () => {
      mockServerAuthMutate.mockRejectedValue(
        Object.assign(new Error('Step-up required'), { status: 403, code: 'STEP_UP_REQUIRED' }),
      )

      const result = await confirmPendingOperation('pending-1', null)

      expect(result).toEqual({
        ok: false,
        error: 'Step-up required',
        status: 403,
        code: 'STEP_UP_REQUIRED',
        sessionRefreshFailed: false,
      })
    })

    it('rejects an unauthenticated call with 401 (serverAuthMutate throws before any request)', async () => {
      mockServerAuthMutate.mockRejectedValue(
        Object.assign(new Error('Unauthorized'), { status: 401, code: 'UNAUTHORIZED' }),
      )

      await expect(confirmPendingOperation('pending-1', null)).resolves.toMatchObject({
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
      })
      await expect(executePendingOperation('pending-1', 'confirm-token', null)).resolves.toMatchObject({
        ok: false,
        status: 401,
      })
    })

    it('executes a confirmed pending operation', async () => {
      mockServerAuthMutate.mockResolvedValue({
        operation: {
          operationId: 'habit.delete',
          sourceName: 'Delete habit',
          riskClass: 'Destructive',
          confirmationRequirement: 'FreshConfirmation',
          status: 'Succeeded',
        },
      })

      const result = await executePendingOperation('pending-1', 'confirm-token', null)

      expect(result.ok).toBe(true)
      expect(mockServerAuthMutate).toHaveBeenCalledWith(
        '/api/ai/pending-operations/pending-1/execute',
        { method: 'POST', body: JSON.stringify({ confirmationToken: 'confirm-token', clientContext }) },
        null,
      )
    })
  })
})


it('uses the authenticated habit-month refresh endpoint with its dedicated schema', async () => {
  const clientContext = buildChatClientContext({ platform: 'web', locale: 'en' })
  mockServerAuthMutate.mockResolvedValue({})
  const response = await refreshHabitMonth('signed-month', clientContext, 'account-one')
  expect(response.ok).toBe(true)
  expect(mockServerAuthMutate).toHaveBeenLastCalledWith('/api/chat/habit-month/refresh', {
    method: 'POST', body: JSON.stringify({ token: 'signed-month', clientContext }),
  }, 'account-one', habitMonthReadBlockResponseSchema)
})

it('uses the authenticated gamification refresh endpoint without paging or a replacement query', async () => {
  mockServerAuthMutate.mockResolvedValue({})
  const response = await refreshGamification('signed-query', clientContext, 'account-one')
  expect(response.ok).toBe(true)
  expect(mockServerAuthMutate).toHaveBeenLastCalledWith('/api/chat/gamification/refresh', {
    method: 'POST', body: JSON.stringify({ token: 'signed-query', clientContext }),
  }, 'account-one', gamificationReadBlockResponseSchema)
})
