import { captureError } from '@/lib/sentry'
import { makeApprovalPlan, planOperationId } from '@orbit/shared/test-support/ai-plan-fixtures'
import { useChatStore } from '@/stores/chat-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { offerConversationId } from '@orbit/shared/test-support/ai-offer-fixtures'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { buildChatClientContext } from '@orbit/shared/chat'
import { ApiClientError } from '@orbit/shared/utils'
import { pendingOperationRevisionResultSchema } from '@orbit/shared/types'

import type { AgentExecuteOperationResponse } from '@orbit/shared/types'

import { usePendingOperationExecution } from '@/hooks/use-pending-operation-execution'

const clientContext = buildChatClientContext({ platform: 'mobile', locale: 'pt-BR' })
const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) }).toString()

const TestRenderer = require('react-test-renderer')
const React = require('react')

vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))

const mocks = vi.hoisted(() => ({
  apiClient: vi.fn(),
}))

vi.mock('@/lib/api-client', () => ({
  apiClient: mocks.apiClient,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'pt-BR' },
  }),
}))

type Hook = ReturnType<typeof usePendingOperationExecution>

function makeExecution(summary: string): AgentExecuteOperationResponse {
  return {
    operation: {
      operationId: 'op-1',
      sourceName: 'CreateHabit',
      riskClass: 'Low',
      confirmationRequirement: 'None',
      status: 'Succeeded',
      summary,
    },
  }
}

async function renderExecution(
  handleExecutedOperation: (response: AgentExecuteOperationResponse) => Promise<void>,
): Promise<{ current: Hook }> {
  const holder: { current: Hook | null } = { current: null }

  function Component() {
    holder.current = usePendingOperationExecution({ handleExecutedOperation })
    return null
  }

  await TestRenderer.act(async () => {
    TestRenderer.create(React.createElement(Component))
    await Promise.resolve()
  })

  if (!holder.current) throw new Error('hook did not render')
  return holder as { current: Hook }
}

describe('usePendingOperationExecution step-up flow', () => {
  beforeEach(() => {
    mocks.apiClient.mockReset()
  })

  it('returns a reported friendly error for a rejected actions import', async () => {
    const error = new Error('Loading module failed')
    vi.doMock('@/hooks/chat-pending-operation-actions', () => ({ get then() { throw error } }))
    onTestFinished(() => vi.doUnmock('@/hooks/chat-pending-operation-actions'))
    const hook = await renderExecution(vi.fn(async () => {}))
    let outcome: unknown
    await TestRenderer.act(async () => {
      outcome = await hook.current.confirmAndExecutePendingOperation(planOperationId)
      await vi.dynamicImportSettled()
    })
    expect(captureError).toHaveBeenCalledExactlyOnceWith(error)
    expect(outcome).toEqual({ ok: false, error: 'chat.sendError', stale: false })
    expect(hook.current.isPendingOperationBusy).toBe(false)
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it.each([
    ['revision', 1], ['refresh', 1], ['confirmation', 1], ['execution', 2],
    ['step-up confirmation', 1], ['challenge', 2], ['verification', 1], ['verified execution', 2],
  ] as const)('stops after the account changes during %s', async (stage, roundTrips) => {
    const onExecuted = vi.fn(async () => {})
    const revision = pendingOperationRevisionResultSchema.parse({ isSuccess: true, error: null, pendingOperationId: planOperationId, preview: null, cancelled: true })
    const confirmation = { pendingOperationId: planOperationId, confirmationToken: 'token', expiresAtUtc: '2099-01-01T00:00:00Z' }
    const response = stage === 'revision' || stage === 'refresh' ? revision
      : stage === 'challenge' ? { challengeId: 'challenge' } : stage === 'execution' || stage === 'verified execution' ? makeExecution('Saved') : confirmation
    if (roundTrips === 2) mocks.apiClient.mockResolvedValueOnce(confirmation)
    mocks.apiClient.mockImplementationOnce(() => { advanceAccountGeneration(); return Promise.resolve(response) })
    const hook = await renderExecution(onExecuted)
    let outcome: unknown
    await TestRenderer.act(async () => {
      if (stage === 'revision') outcome = await hook.current.revisePendingOperationForBubble(planOperationId, { previewFingerprint: 'current', items: [] })
      else if (stage === 'refresh') outcome = await hook.current.refreshPendingOperationForBubble(planOperationId)
      else if (stage === 'step-up confirmation' || stage === 'challenge') outcome = await hook.current.prepareStepUpForBubble(planOperationId)
      else if (stage === 'verification' || stage === 'verified execution') outcome = await hook.current.verifyStepUpForBubble(planOperationId, 'challenge', '123456', 'token')
      else outcome = await hook.current.confirmAndExecutePendingOperation(planOperationId)
    })
    expect(outcome).toMatchObject({ ok: false, error: 'errors.api.accountChanged' })
    expect(mocks.apiClient).toHaveBeenCalledTimes(roundTrips)
    expect(onExecuted).not.toHaveBeenCalled()
  })

  it('retains the initiating account while the operation implementation loads', async () => {
    const hook = await renderExecution(vi.fn(async () => {}))
    let pending!: ReturnType<typeof hook.current.confirmAndExecutePendingOperation>
    await TestRenderer.act(async () => {
      pending = hook.current.confirmAndExecutePendingOperation(planOperationId)
      advanceAccountGeneration()
      await vi.dynamicImportSettled()
    })
    await expect(pending).resolves.toEqual({ ok: false, error: 'errors.api.accountChanged' })
    expect(mocks.apiClient).not.toHaveBeenCalled()
  })

  it.each([true, false])('keeps approval running until execution fails, with saved plan %s', async recorded => {
    useChatStore.setState({ messages: [{ id: 'original', role: 'ai', content: '', timestamp: new Date(), plan: makeApprovalPlan() }] })
    let finish!: (value: unknown) => void
    mocks.apiClient.mockResolvedValueOnce({ pendingOperationId: planOperationId, confirmationToken: 'token', expiresAtUtc: '2099-01-01T00:00:00Z', ...(recorded ? { plan: makeApprovalPlan('running') } : {}) }).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const hook = await renderExecution(vi.fn(async () => {}))
    let pending!: Promise<unknown>
    await TestRenderer.act(async () => {
      pending = hook.current.confirmAndExecutePendingOperation(planOperationId)
      await vi.dynamicImportSettled()
    })
    expect(useChatStore.getState().messages[0]?.plan?.steps[1]?.status).toBe('running')
    await TestRenderer.act(async () => { finish({ ...makeExecution('Failed'), operation: { ...makeExecution('Failed').operation, status: 'Failed' }, ...(recorded ? { plan: makeApprovalPlan('failed') } : {}) }); await pending })
    expect(useChatStore.getState().messages[0]?.plan?.steps[1]?.status).toBe('failed')
    useChatStore.setState({ messages: [] })
  })

  it.each([true, false])('marks rejected approval skipped, with saved plan %s', async recorded => {
    useChatStore.setState({ messages: [{ id: 'original', role: 'ai', content: '', timestamp: new Date(), plan: makeApprovalPlan() }] })
    mocks.apiClient.mockResolvedValueOnce({ isSuccess: true, error: null, pendingOperationId: planOperationId, preview: null, cancelled: true, ...(recorded ? { plan: makeApprovalPlan('skipped') } : {}) })
    const hook = await renderExecution(vi.fn(async () => {}))
    await TestRenderer.act(async () => { await hook.current.revisePendingOperationForBubble(planOperationId, { previewFingerprint: 'current', items: [] }) })
    expect(useChatStore.getState().messages[0]?.plan?.steps.map(step => step.status)).toEqual(['done', 'skipped'])
    useChatStore.setState({ messages: [] })
  })

  it.each([404, 409])('treats a %s placement revision or refresh as stale', async (status) => {
    mocks.apiClient.mockRejectedValue(new ApiClientError(status, 'pending_operation_not_found'))
    const hook = await renderExecution(vi.fn())
    const request = { previewFingerprint: 'current', items: [{ itemId: '0', placement: 'new_parent' as const }] }
    await TestRenderer.act(async () => {
      await expect(hook.current.revisePendingOperationForBubble('pending-1', request)).resolves.toMatchObject({ ok: false, stale: true })
    })
    await TestRenderer.act(async () => {
      await expect(hook.current.refreshPendingOperationForBubble('pending-1')).resolves.toMatchObject({ ok: false, stale: true })
    })
    expect(mocks.apiClient).toHaveBeenCalledTimes(2)
  })

  it('keeps an offline placement revision retryable', async () => {
    mocks.apiClient.mockRejectedValue(new Error('Offline'))
    const hook = await renderExecution(vi.fn())
    await TestRenderer.act(async () => {
      await expect(hook.current.revisePendingOperationForBubble('pending-1', {
        previewFingerprint: 'current', items: [{ itemId: '0', placement: 'new_parent' }],
      })).resolves.toMatchObject({ ok: false, stale: false })
    })
  })

  it('posts a revision without confirming or executing', async () => {
    const response = { isSuccess: true, error: null, pendingOperationId: 'pending-1',
      cancelled: false, preview: { changes: [], changeTargetCount: 1, items: [], previewFingerprint: 'next' } }
    mocks.apiClient.mockResolvedValue(response)
    const appendExecutionMessage = vi.fn(async () => {})
    const hook = await renderExecution(appendExecutionMessage)
    const request = { previewFingerprint: 'current', items: [{ itemId: 'habit-1', edits: { emoji: 'B' } }] }
    const result = await hook.current.revisePendingOperationForBubble('pending-1', request)
    expect(mocks.apiClient).toHaveBeenCalledWith(API.ai.pendingOperationRevise('pending-1'), {
      method: 'POST', body: JSON.stringify({ ...request, clientContext }),
    }, pendingOperationRevisionResultSchema)
    expect(result).toEqual({ ok: true, result: response })
    expect(mocks.apiClient).toHaveBeenCalledOnce()
    expect(appendExecutionMessage).not.toHaveBeenCalled()
  })

  it('refreshes a preview without confirming or executing', async () => {
    const response = { isSuccess: true, error: null, pendingOperationId: 'pending-1',
      cancelled: false, preview: { changes: [], changeTargetCount: 1, items: [], previewFingerprint: 'next' } }
    mocks.apiClient.mockResolvedValue(response)
    const appendExecutionMessage = vi.fn(async () => {})
    const hook = await renderExecution(appendExecutionMessage)
    const result = await hook.current.refreshPendingOperationForBubble('pending-1')
    expect(mocks.apiClient).toHaveBeenCalledWith(`${API.ai.pendingOperationRefresh('pending-1')}?${query}`, { method: 'POST' }, pendingOperationRevisionResultSchema)
    expect(mocks.apiClient).toHaveBeenCalledOnce()
    expect(result).toEqual({ ok: true, result: response })
    expect(appendExecutionMessage).not.toHaveBeenCalled()
  })

  it('confirms then issues a step-up challenge, surfacing the device language', async () => {
    mocks.apiClient
      .mockResolvedValueOnce({ confirmationToken: 'token-9' })
      .mockResolvedValueOnce({ challengeId: 'challenge-9', deliveryTarget: 'a@b.test' })
    const appendExecutionMessage = vi.fn(async () => {})
    const hook = await renderExecution(appendExecutionMessage)

    let result: Awaited<ReturnType<Hook['prepareStepUpForBubble']>> | null = null
    await TestRenderer.act(async () => {
      result = await hook.current.prepareStepUpForBubble('pending-9')
    })

    expect(mocks.apiClient).toHaveBeenNthCalledWith(
      1,
      `${API.ai.pendingOperationConfirm('pending-9')}?${query}`,
      expect.objectContaining({ method: 'POST' }),
    )
    expect(mocks.apiClient).toHaveBeenNthCalledWith(
      2,
      API.ai.pendingOperationStepUp('pending-9'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ language: 'pt-BR' }),
      }),
    )
    expect(result).toEqual({
      ok: true,
      challengeId: 'challenge-9',
      confirmationToken: 'token-9',
    })
  })

  it('returns an error from prepare when the confirm call fails', async () => {
    mocks.apiClient.mockRejectedValueOnce(new Error('confirm boom'))
    const hook = await renderExecution(vi.fn(async () => {}))

    let result: Awaited<ReturnType<Hook['prepareStepUpForBubble']>> | null = null
    await TestRenderer.act(async () => {
      result = await hook.current.prepareStepUpForBubble('pending-9')
    })

    expect(result).toMatchObject({ ok: false })
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
  })

  it('verifies the code then executes, appending the resulting agent message', async () => {
    mocks.apiClient
      .mockResolvedValueOnce({ id: 'verification-1' })
      .mockResolvedValueOnce(makeExecution('Habit created'))
    const appendExecutionMessage = vi.fn(async () => {})
    const hook = await renderExecution(appendExecutionMessage)

    let result: Awaited<ReturnType<Hook['verifyStepUpForBubble']>> | null = null
    await TestRenderer.act(async () => {
      result = await hook.current.verifyStepUpForBubble(
        'pending-9',
        'challenge-9',
        '123456',
        'token-9',
      )
    })

    expect(mocks.apiClient).toHaveBeenNthCalledWith(
      1,
      API.ai.pendingOperationVerifyStepUp('pending-9'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ challengeId: 'challenge-9', code: '123456' }),
      }),
    )
    expect(mocks.apiClient).toHaveBeenNthCalledWith(
      2,
      API.ai.pendingOperationExecute('pending-9'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ confirmationToken: 'token-9', clientContext }),
      }),
    )
    expect(appendExecutionMessage).toHaveBeenCalledWith(makeExecution('Habit created'))
    expect(result).toMatchObject({ ok: true })
  })

  it('does not execute when verification fails', async () => {
    mocks.apiClient.mockRejectedValueOnce(new Error('bad code'))
    const appendExecutionMessage = vi.fn(async () => {})
    const hook = await renderExecution(appendExecutionMessage)

    let result: Awaited<ReturnType<Hook['verifyStepUpForBubble']>> | null = null
    await TestRenderer.act(async () => {
      result = await hook.current.verifyStepUpForBubble(
        'pending-9',
        'challenge-9',
        '000000',
        'token-9',
      )
    })

    expect(result).toMatchObject({ ok: false })
    expect(mocks.apiClient).toHaveBeenCalledTimes(1)
    expect(appendExecutionMessage).not.toHaveBeenCalled()
  })
})


it('retains the negotiated conversation while removing an offered group', async () => {
  useChatStore.setState({ conversationId: offerConversationId })
  mocks.apiClient.mockReset().mockResolvedValue({ isSuccess: true, error: null, pendingOperationId: 'pending-1', cancelled: false, preview: { changes: [], items: [], changeTargetCount: 1, previewFingerprint: 'next' } })
  const executed = vi.fn()
  const hook = await renderExecution(executed)
  const request = { previewFingerprint: 'current', items: [{ itemId: '0', removeSuggestedFields: ['reminder_enabled', 'repeat_reminder'] }] }
  try {
    await TestRenderer.act(async () => { await hook.current.revisePendingOperationForBubble('pending-1', request) })
    expect(mocks.apiClient).toHaveBeenCalledExactlyOnceWith(API.ai.pendingOperationRevise('pending-1'), { method: 'POST', body: JSON.stringify({ ...request, clientContext: buildChatClientContext({ platform: 'mobile', locale: 'pt-BR', conversationId: offerConversationId }) }) }, pendingOperationRevisionResultSchema)
    expect(executed).not.toHaveBeenCalled()
  } finally { useChatStore.setState({ conversationId: null }) }
})
