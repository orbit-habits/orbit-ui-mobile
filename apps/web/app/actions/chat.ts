'use server'

import { getLocale } from 'next-intl/server'
import { buildChatClientContext } from '@orbit/shared/chat'
import { API, MAX_CLARIFICATION_VALUE_LENGTH } from '@orbit/shared/api'
import { dismissConversationOffersRequestSchema } from '@orbit/shared/types/astra-offer'
import type {
  AgentExecuteOperationResponse,
  AgentStepUpChallenge,
  PendingAgentOperationConfirmation,
  PendingOperationRevisionResult,
  RevisePendingOperationRequest,
} from '@orbit/shared'
import { blockAnswerSchema, gamificationReadBlockResponseSchema, habitMonthReadBlockResponseSchema, readBlockResponseSchema, type ChatClientContext } from '@orbit/shared/types/chat'
import { pendingOperationRevisionResultSchema, proactiveItemSchema, proactiveItemStatusSchema } from '@orbit/shared/types'
import { serverAuthFetch, serverAuthMutate } from '@/lib/server-fetch'
import { wrapServerAction, type ServerActionResult } from './action-result'

export type PendingOperationActionResult<T> = ServerActionResult<T>

export async function dismissChatOffers(conversationId: string, offerKeys: string[], intendedAccountId: string | null) {
  const request = dismissConversationOffersRequestSchema.parse({ conversationId, offerKeys })
  return wrapServerAction(() => serverAuthMutate(API.chat.dismissOffers, {
    method: 'POST', body: JSON.stringify(request),
  }, intendedAccountId))
}

// react-doctor-disable-next-line server-auth-actions -- serverAuthMutate enforces auth through wrapServerAction. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function closeChatBlock(blockId: string, intendedAccountId: string | null) {
  const id = blockAnswerSchema.shape.blockId.parse(blockId)
  return wrapServerAction(() => serverAuthMutate(API.chat.closeBlock(id), { method: 'POST' }, intendedAccountId))
}

// react-doctor-disable-next-line server-auth-actions -- FP: serverAuthMutate enforces auth (resolveServerSession throws 401 before any request); RD cannot trace the call nested in wrapServerAction. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function revisePendingOperation(
  id: string,
  request: RevisePendingOperationRequest,
  intendedAccountId: string | null,
  conversationId?: string,
): Promise<PendingOperationActionResult<PendingOperationRevisionResult>> {
  const clientContext = buildChatClientContext({ platform: 'web', locale: await getLocale(), conversationId })
  return wrapServerAction(() =>
    serverAuthMutate<PendingOperationRevisionResult>(API.ai.pendingOperationRevise(id), {
      method: 'POST',
      body: JSON.stringify({ ...request, clientContext }),
    }, intendedAccountId, pendingOperationRevisionResultSchema),
  )
}

// react-doctor-disable-next-line server-auth-actions -- serverAuthMutate enforces auth through wrapServerAction. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function refreshPendingOperation(
  id: string,
  intendedAccountId: string | null,
  conversationId?: string,
): Promise<PendingOperationActionResult<PendingOperationRevisionResult>> {
  const clientContext = buildChatClientContext({ platform: 'web', locale: await getLocale(), conversationId })
  const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) })
  return wrapServerAction(() =>
    serverAuthMutate<PendingOperationRevisionResult>(`${API.ai.pendingOperationRefresh(id)}?${query.toString()}`, {
      method: 'POST',
    }, intendedAccountId, pendingOperationRevisionResultSchema),
  )
}

// react-doctor-disable-next-line server-auth-actions -- FP: serverAuthMutate enforces auth (resolveServerSession throws 401 before any request); RD can't trace the call nested in the wrapServerAction closure. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function confirmPendingOperation(
  id: string,
  intendedAccountId: string | null,
  conversationId?: string,
): Promise<PendingOperationActionResult<PendingAgentOperationConfirmation>> {
  const clientContext = buildChatClientContext({ platform: 'web', locale: await getLocale(), conversationId })
  const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) })
  return wrapServerAction(() =>
    serverAuthMutate<PendingAgentOperationConfirmation>(`${API.ai.pendingOperationConfirm(id)}?${query.toString()}`, {
      method: 'POST',
    }, intendedAccountId),
  )
}

// react-doctor-disable-next-line server-auth-actions -- FP: serverAuthMutate enforces auth (resolveServerSession throws 401 before any request); RD can't trace the call nested in the wrapServerAction closure. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function issuePendingOperationStepUp(
  id: string,
  language: string,
  intendedAccountId: string | null,
): Promise<PendingOperationActionResult<AgentStepUpChallenge>> {
  return wrapServerAction(() =>
    serverAuthMutate<AgentStepUpChallenge>(API.ai.pendingOperationStepUp(id), {
      method: 'POST',
      body: JSON.stringify({ language }),
    }, intendedAccountId),
  )
}

// react-doctor-disable-next-line server-auth-actions -- FP: serverAuthMutate enforces auth (resolveServerSession throws 401 before any request); RD can't trace the call nested in the wrapServerAction closure. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function verifyPendingOperationStepUp(
  id: string,
  challengeId: string,
  code: string,
  intendedAccountId: string | null,
): Promise<PendingOperationActionResult<{ id: string } | null>> {
  return wrapServerAction(() =>
    serverAuthMutate<{ id: string } | null>(API.ai.pendingOperationVerifyStepUp(id), {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }, intendedAccountId),
  )
}

// react-doctor-disable-next-line server-auth-actions -- FP: serverAuthMutate enforces auth (resolveServerSession throws 401 before any request); RD can't trace the call nested in the wrapServerAction closure. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function executePendingOperation(
  id: string,
  confirmationToken: string,
  intendedAccountId: string | null,
  conversationId?: string,
): Promise<PendingOperationActionResult<AgentExecuteOperationResponse>> {
  const clientContext = buildChatClientContext({ platform: 'web', locale: await getLocale(), conversationId })
  return wrapServerAction(() =>
    serverAuthMutate<AgentExecuteOperationResponse>(API.ai.pendingOperationExecute(id), {
      method: 'POST',
      body: JSON.stringify({ confirmationToken, clientContext }),
    }, intendedAccountId),
  )
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// react-doctor-disable-next-line server-auth-actions -- FP: serverAuthMutate enforces auth (resolveServerSession throws 401 before any request); RD can't trace the call nested in the wrapServerAction closure. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export async function resolveClarification(
  operationId: string,
  value: string,
  intendedAccountId: string | null,
): Promise<PendingOperationActionResult<AgentExecuteOperationResponse>> {
  if (!UUID_RE.test(operationId)) {
    return {
      ok: false,
      error: 'Invalid operationId',
      status: 400,
      sessionRefreshFailed: false,
    }
  }
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > MAX_CLARIFICATION_VALUE_LENGTH) {
    return {
      ok: false,
      error: 'Invalid value',
      status: 400,
      sessionRefreshFailed: false,
    }
  }

  return wrapServerAction(() =>
    serverAuthMutate<AgentExecuteOperationResponse>(API.ai.clarificationResolve(operationId), {
      method: 'POST',
      body: JSON.stringify({ value }),
    }, intendedAccountId),
  )
}

export async function getCurrentProactiveItem() {
  const clientContext = buildChatClientContext({ platform: 'web', locale: await getLocale() })
  const query = new URLSearchParams({ clientContext: JSON.stringify(clientContext) })
  return serverAuthFetch(`${API.proactive.current}?${query.toString()}`, undefined, proactiveItemSchema.nullable())
}

export async function getProactiveItemStatus(id: string) {
  return serverAuthFetch(API.proactive.status(proactiveItemSchema.shape.id.parse(id)), undefined, proactiveItemStatusSchema)
}

export async function reportProactiveOpened(id: string, intendedAccountId: string | null) {
  return serverAuthMutate(API.proactive.opened(proactiveItemSchema.shape.id.parse(id)), { method: 'POST', skipAuthRecovery: true }, intendedAccountId)
}

export async function reportProactiveActed(id: string, intendedAccountId: string | null) {
  return serverAuthMutate(API.proactive.acted(proactiveItemSchema.shape.id.parse(id)), { method: 'POST', skipAuthRecovery: true }, intendedAccountId)
}

export async function refreshReadBlock(token: string, clientContext: ChatClientContext, page: boolean, intendedAccountId: string | null) {
  return wrapServerAction(() => serverAuthMutate(API.chat.refreshRead, {
    method: 'POST',
    body: JSON.stringify({ token, clientContext, page }),
  }, intendedAccountId, readBlockResponseSchema))
}

export async function refreshHabitMonth(token: string, clientContext: ChatClientContext, intendedAccountId: string | null) {
  return wrapServerAction(() => serverAuthMutate(API.chat.refreshHabitMonth, {
    method: 'POST',
    body: JSON.stringify({ token, clientContext }),
  }, intendedAccountId, habitMonthReadBlockResponseSchema))
}

export async function refreshGamification(token: string, clientContext: ChatClientContext, intendedAccountId: string | null) {
  return wrapServerAction(() => serverAuthMutate(API.chat.refreshGamification, {
    method: 'POST',
    body: JSON.stringify({ token, clientContext }),
  }, intendedAccountId, gamificationReadBlockResponseSchema))
}
