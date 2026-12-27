import { describe, expect, it, vi } from 'vitest'
import type {
  PendingOperationExecutionResult,
  PendingOperationStepUpPreparationResult,
} from '../hooks/pending-operation-card-core'
import type { createPendingOperationCardStateHooks } from '../hooks/pending-operation-card-state-core'
import type { AgentExecuteOperationResponse } from '../types/ai'

type Hooks = ReturnType<typeof createPendingOperationCardStateHooks>
type CardState = ReturnType<Hooks['usePendingOperationCardState']>
type VerificationState = ReturnType<Hooks['usePendingOperationStepUpVerification']>

const succeededResponse = {
  operation: {
    operationId: 'operation-1',
    sourceName: 'DeleteHabit',
    riskClass: 'High',
    confirmationRequirement: 'StepUp',
    status: 'Succeeded',
  },
} satisfies AgentExecuteOperationResponse

export function describePendingOperationCardStateSuite<TElement, TRenderer>({
  createElement,
  act,
  create,
  dispose,
  usePendingOperationCardState,
  usePendingOperationStepUpVerification,
}: {
  createElement: (type: () => null) => TElement
  act: {
    (callback: () => Promise<void>): unknown
    (callback: () => void): unknown
  }
  create: (element: TElement) => TRenderer
  dispose: (renderer: TRenderer) => void
  usePendingOperationCardState: Hooks['usePendingOperationCardState']
  usePendingOperationStepUpVerification: Hooks['usePendingOperationStepUpVerification']
}): void {
  async function renderCardState(
    onConfirmExecute: (id: string) => Promise<PendingOperationExecutionResult>,
    onPrepareStepUp: (id: string) => Promise<PendingOperationStepUpPreparationResult>,
  ) {
    let current: CardState | undefined
    let renderer!: TRenderer
    function Harness() {
      current = usePendingOperationCardState({
        pendingOperationId: 'pending-1',
        onConfirmExecute,
        onPrepareStepUp,
      })
      return null
    }
    await act(() => {
      renderer = create(createElement(Harness))
    })
    return {
      current: () => {
        if (!current) throw new Error('Expected pending operation state to initialize')
        return current
      },
      dispose: () => dispose(renderer),
    }
  }

  async function renderVerificationState(
    onVerify: Parameters<Hooks['usePendingOperationStepUpVerification']>[0]['onVerify'],
    onCompleted: Parameters<Hooks['usePendingOperationStepUpVerification']>[0]['onCompleted'],
  ) {
    let current: VerificationState | undefined
    let renderer!: TRenderer
    function Harness() {
      current = usePendingOperationStepUpVerification({
        genericError: 'Try again',
        onCompleted,
        onVerify,
        pendingOperationId: 'pending-1',
        prepared: {
          challengeId: 'challenge-1',
          confirmationToken: 'confirmation-1',
        },
      })
      return null
    }
    await act(() => {
      renderer = create(createElement(Harness))
    })
    return {
      current: () => {
        if (!current) throw new Error('Expected verification state to initialize')
        return current
      },
      dispose: () => dispose(renderer),
    }
  }

  describe('pending operation card state', () => {
    it('executes the requested operation and exposes its terminal state', async () => {
      const onConfirmExecute = vi.fn().mockResolvedValue({
        ok: true,
        response: succeededResponse,
      })
      const state = await renderCardState(onConfirmExecute, vi.fn())
      await act(() => state.current().execute())
      expect(onConfirmExecute).toHaveBeenCalledWith('pending-1')
      expect(state.current()).toMatchObject({ busy: false, status: 'done' })
      state.dispose()
    })

    it('restores the resting state when execution rejects', async () => {
      const state = await renderCardState(
        vi.fn().mockRejectedValue(new Error('network failed')),
        vi.fn(),
      )
      await expect(Promise.resolve(act(() => state.current().execute()))).rejects.toThrow('network failed')
      expect(state.current().busy).toBe(false)
      state.dispose()
    })

    it('prepares, closes, completes, and dismisses a step up operation', async () => {
      const onPrepareStepUp = vi.fn().mockResolvedValue({
        ok: true,
        challengeId: 'challenge-1',
        confirmationToken: 'confirmation-1',
      })
      const state = await renderCardState(vi.fn(), onPrepareStepUp)

      await act(() => state.current().startStepUp())
      expect(onPrepareStepUp).toHaveBeenCalledWith('pending-1')
      expect(state.current().preparedStepUp).toEqual({
        challengeId: 'challenge-1',
        confirmationToken: 'confirmation-1',
      })

      await act(() => state.current().closeStepUp())
      await act(() => state.current().setConfirmOpen(true))
      await act(() => state.current().dismiss())
      expect(state.current()).toMatchObject({
        confirmOpen: true,
        dismissed: true,
        preparedStepUp: undefined,
      })

      await act(() => state.current().completeStepUp({ ok: true, response: succeededResponse }))
      expect(state.current()).toMatchObject({ preparedStepUp: undefined, status: 'done' })
      state.dispose()
    })

    it('marks failed preparation and restores busy after preparation rejects', async () => {
      const failedState = await renderCardState(
        vi.fn(),
        vi.fn().mockResolvedValue({ ok: false, error: 'Denied' }),
      )
      await act(() => failedState.current().startStepUp())
      expect(failedState.current()).toMatchObject({ busy: false, status: 'failed' })
      failedState.dispose()

      const rejectedState = await renderCardState(
        vi.fn(),
        vi.fn().mockRejectedValue(new Error('network failed')),
      )
      await expect(Promise.resolve(act(() => rejectedState.current().startStepUp()))).rejects.toThrow('network failed')
      expect(rejectedState.current().busy).toBe(false)
      rejectedState.dispose()
    })
  })

  describe('pending operation step up verification', () => {
    it('submits the current code and completes a successful operation', async () => {
      const onVerify = vi.fn().mockResolvedValue({ ok: true, response: succeededResponse })
      const onCompleted = vi.fn()
      const state = await renderVerificationState(onVerify, onCompleted)

      await act(() => state.current().setCode('123456'))
      await act(() => state.current().verify())

      expect(onVerify).toHaveBeenCalledWith('pending-1', 'challenge-1', '123456', 'confirmation-1')
      expect(onCompleted).toHaveBeenCalledWith({ ok: true, response: succeededResponse })
      expect(state.current()).toMatchObject({ error: undefined, verifying: false })
      state.dispose()
    })

    it('shows the returned error or the generic error without completing', async () => {
      const explicitErrorState = await renderVerificationState(
        vi.fn().mockResolvedValue({ ok: false, error: 'Wrong code' }),
        vi.fn(),
      )
      await act(() => explicitErrorState.current().verify())
      expect(explicitErrorState.current().error).toBe('Wrong code')
      explicitErrorState.dispose()

      const genericErrorState = await renderVerificationState(
        vi.fn().mockResolvedValue({ ok: false }),
        vi.fn(),
      )
      await act(() => genericErrorState.current().verify())
      expect(genericErrorState.current().error).toBe('Try again')
      genericErrorState.dispose()
    })

    it('restores the resting state when verification rejects', async () => {
      const state = await renderVerificationState(
        vi.fn().mockRejectedValue(new Error('network failed')),
        vi.fn(),
      )
      await expect(Promise.resolve(act(() => state.current().verify()))).rejects.toThrow('network failed')
      expect(state.current().verifying).toBe(false)
      state.dispose()
    })
  })
}
