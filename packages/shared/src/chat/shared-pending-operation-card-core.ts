import type {
  PendingOperationExecutionResult,
  PendingOperationStepUpPreparationResult,
} from '../hooks/pending-operation-card-core'
import type { PendingOperationCardState } from '../hooks/pending-operation-card-state-core'
import type {
  createUsePendingOperationRevision,
  RefreshPendingOperation,
  RevisePendingOperation,
} from '../hooks/pending-operation-revision-core'
import type { StateSetter } from '../hooks/state-adapter'
import type { PendingAgentOperation } from '../types/ai'
import type { PendingOperationCardLabels } from './pending-operation-card'
import { pendingOperationExecutionPatch, type PendingOperationMessageState } from './pending-operation-message-state'
import {
  renderPendingOperationCard,
  type PendingOperationCardRenderers as CoreRenderers,
  type PendingOperationVerificationProps,
} from './pending-operation-card-view'

type UsePendingOperationRevisionHook = ReturnType<typeof createUsePendingOperationRevision>

export type SharedPendingOperationCardRenderers<TNode> = Omit<CoreRenderers<TNode>, 'fragment'>

export interface SharedPendingOperationCardProps<TNode> {
  labels: (operation: PendingAgentOperation) => PendingOperationCardLabels
  onConfirmExecute: (id: string) => Promise<PendingOperationExecutionResult>
  onRevise?: RevisePendingOperation
  onRefresh?: RefreshPendingOperation
  onOpenTarget?: (entityId: string, actionType: string) => void
  onPrepareStepUp: (id: string) => Promise<PendingOperationStepUpPreparationResult>
  onVerifyStepUp: PendingOperationVerificationProps['onVerify']
  pendingOperation: PendingAgentOperation
  focusTitleOnMount?: boolean
  savedState?: PendingOperationMessageState
  onStateChange?: (patch: PendingOperationMessageState) => void
  render: SharedPendingOperationCardRenderers<TNode>
}

export type SharedPendingOperationCardAdapterProps<TNode = unknown> = Pick<
  SharedPendingOperationCardProps<TNode>,
  'onConfirmExecute' | 'onPrepareStepUp' | 'onVerifyStepUp' | 'onRevise' | 'onRefresh' | 'onOpenTarget' | 'pendingOperation' | 'focusTitleOnMount' | 'savedState' | 'onStateChange'
>

interface ParentChoiceFocus {
  request: number
  shouldFocus: () => boolean
  sourceId: string
  sourceFingerprint: string | null | undefined
  authorizationVersion: number
}

export function createSharedPendingOperationCard<TNode, TElement extends TNode = TNode>({
  createElement,
  Fragment,
  useState,
  useRef,
  useLayoutEffect,
  ConversationChange,
  usePendingOperationCardState,
  usePendingOperationRevision,
  beforeAct,
}: {
  createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: (TNode | null | undefined)[]) => TElement
  Fragment: unknown
  useState: <State = undefined>() => [State | undefined, StateSetter<State | undefined>]
  useRef: <Value>(initial: Value) => { current: Value }
  useLayoutEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  ConversationChange: (props: { changeKey: string; children?: TNode }) => TElement
  usePendingOperationCardState: (options: {
    pendingOperationId: string
    previewFingerprint?: string | null
    authorizationVersion?: number
    settledState?: PendingOperationMessageState
    onConfirmExecute: (id: string) => Promise<PendingOperationExecutionResult>
    onPrepareStepUp: (id: string) => Promise<PendingOperationStepUpPreparationResult>
  }) => PendingOperationCardState
  usePendingOperationRevision: UsePendingOperationRevisionHook
  beforeAct?: () => void
}) {
  return function SharedPendingOperationCard({
    labels,
    onConfirmExecute,
    onRevise,
    onRefresh,
    onOpenTarget,
    onPrepareStepUp,
    onVerifyStepUp,
    pendingOperation,
    focusTitleOnMount,
    savedState,
    onStateChange,
    render,
  }: Readonly<SharedPendingOperationCardProps<TNode>>): TElement {
    const revision = usePendingOperationRevision(savedState?.operation ?? pendingOperation, onRevise, onRefresh, onStateChange, savedState)
    const card = usePendingOperationCardState({
      pendingOperationId: pendingOperation.id,
      previewFingerprint: revision.operation.previewFingerprint,
      authorizationVersion: revision.authorizationVersion,
      settledState: savedState,
      onConfirmExecute: async (id) => {
        const result = await onConfirmExecute(id)
        if (result.stale) { revision.markStale(); onStateChange?.({ stale: true }) }
        if (!result.stale) onStateChange?.(pendingOperationExecutionPatch(result))
        return result
      },
      onPrepareStepUp: async (id) => {
        const result = await onPrepareStepUp(id)
        if (!result.ok && result.stale) { revision.markStale(); onStateChange?.({ stale: true }) }
        if (!result.ok && !result.stale) onStateChange?.({ status: 'failed', canRetry: true })
        return result
      },
    })
    const [parentChoiceFocus, setParentChoiceFocus] = useState<ParentChoiceFocus>()
    const chooseParent = async (itemId: string, value: Parameters<typeof revision.chooseParent>[1], ownsFocus?: () => boolean) => {
      const accepted = await revision.chooseParent(itemId, value)
      if (accepted && ownsFocus?.()) {
        setParentChoiceFocus((current) => ({
          request: (current?.request ?? 0) + 1,
          shouldFocus: ownsFocus,
          sourceId: pendingOperation.id,
          sourceFingerprint: pendingOperation.previewFingerprint,
          authorizationVersion: revision.authorizationVersion + 1,
        }))
      }
      return accepted
    }
    const approvalBlocked = revision.stale || revision.busy || revision.hasTitleDrafts || revision.hasRequiredChoices
    const approvalBlockedRef = useRef(approvalBlocked)
    useLayoutEffect(() => { approvalBlockedRef.current = approvalBlocked }, [approvalBlocked])

    const matchesFocusSource = parentChoiceFocus?.sourceId === pendingOperation.id
      && parentChoiceFocus.sourceFingerprint === pendingOperation.previewFingerprint
      && parentChoiceFocus.authorizationVersion === revision.authorizationVersion

    return createElement(
      ConversationChange,
      { changeKey: `${revision.operation.previewFingerprint}:${card.status}:${card.dismissed || revision.rejected}` },
      renderPendingOperationCard({
        card: {
          ...card,
          recordedOutcome: savedState?.recordedOutcome,
          revision: {
            ...revision,
            chooseParent,
            ...(beforeAct ? { rejectAll: () => { beforeAct(); return revision.rejectAll() } } : {}),
          },
          onOpenTarget,
          focusTitleOnMount,
          parentChoiceFocus: matchesFocusSource ? parentChoiceFocus : undefined,
          completeStepUp: (result) => { card.completeStepUp(result); onStateChange?.(pendingOperationExecutionPatch(result)) },
          dismiss: () => { beforeAct?.(); card.dismiss(); onStateChange?.({ dismissed: true }) },
          confirmOpen: card.confirmOpen && !revision.stale,
          preparedStepUp: revision.stale ? undefined : card.preparedStepUp,
          closingStepUp: revision.stale ? card.preparedStepUp ?? card.closingStepUp : card.closingStepUp,
          clearClosingStepUp: () => {
            if (revision.stale && card.preparedStepUp) card.closeStepUp()
            else card.clearClosingStepUp()
          },
          execute: async () => { if (!approvalBlockedRef.current) { beforeAct?.(); await card.execute() } },
          startStepUp: async () => { if (!approvalBlockedRef.current) { beforeAct?.(); await card.startStepUp() } },
          setConfirmOpen: (open) => {
            if (!open || !approvalBlockedRef.current) {
              if (open) beforeAct?.()
              card.setConfirmOpen(open)
            }
          },
        },
        labels: labels(revision.operation),
        onVerifyStepUp: async (...args) => {
          if (approvalBlockedRef.current || !card.preparedStepUp || !card.isCurrent()) return { ok: false }
          const result = await onVerifyStepUp(...args)
          if (result.stale) { revision.markStale(); onStateChange?.({ stale: true }) }
          return result
        },
        pendingOperation: revision.operation,
        render: {
          ...render,
          fragment: (...children: (TNode | null | undefined)[]) => createElement(Fragment, null, ...children),
        },
      }),
    )
  }
}
