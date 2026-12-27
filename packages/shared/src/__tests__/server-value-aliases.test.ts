import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { accountRowLabelKey } from '../chat/account-rows-core'
import { blockAnswerErrorKey } from '../chat/block-answer'
import { CURRENT_VALUE_OF, INVALID_BLOCK_ANSWER_PREFIXES } from '../chat/server-value-aliases'
import { agentExecuteOperationResponseSchema } from '../types/ai'
import { accountRowsCardSchema, actionResultSchema } from '../types/chat'
import { getAgentCapabilityLabelKey, getAgentOperationLabelKey } from '../utils/agent-pending-operation'

const previous = (current: string) => Object.entries(CURRENT_VALUE_OF).find(([, value]) => value === current)![0]

function textOf(catalog: object, key: string): unknown {
  return key.split('.').reduce<unknown>((node, segment) => node && typeof node === 'object' ? Reflect.get(node, segment) : undefined, catalog)
}

function executeResponse(operation: { sourceName: string; capabilityId: string; actionKey: string }) {
  return agentExecuteOperationResponseSchema.parse({
    operation: { operationId: 'operation', sourceName: operation.sourceName, riskClass: 'Low', confirmationRequirement: 'None', status: 'Succeeded' },
    pendingOperation: {
      id: 'pending', capabilityId: operation.capabilityId, displayName: 'Server name', summary: 'Server summary', riskClass: 'Low',
      confirmationRequirement: 'None', expiresAtUtc: '2099-01-01T00:00:00Z', actionKey: operation.actionKey,
    },
  })
}

describe('a value that the API still sends under its previous name', () => {
  it.each(Object.entries(CURRENT_VALUE_OF))('reads %s as %s', (old, current) => {
    expect(actionResultSchema.parse({ type: 'SetProactiveAi', status: 'Success', messageKey: old }).messageKey).toBe(current)
  })

  it('names the proactive setting change of a pending operation with the same text under both names', () => {
    for (const name of ['set_proactive_ai', 'SetProactiveAi']) {
      const now = executeResponse({ sourceName: name, capabilityId: 'profile.proactive-ai.write', actionKey: 'setProactiveAi' })
      const before = executeResponse({ sourceName: previous(name), capabilityId: previous('profile.proactive-ai.write'), actionKey: previous('setProactiveAi') })
      expect(before).toEqual(now)
      expect(getAgentOperationLabelKey(before.operation.sourceName)).toBe('chat.operation.source.setProactiveAi')
      expect(getAgentCapabilityLabelKey(before.pendingOperation!.capabilityId)).toBe('chat.pendingOp.capability.profile-proactive-ai-write')
      expect(before.pendingOperation!.actionKey).toBe('setProactiveAi')
    }
  })

  it('labels the AI allowance row of the account card under both names', () => {
    const card = (key: string) => accountRowsCardSchema.parse({ kind: 'plan', rows: [{ key, value: '3/100', valueType: 'count' }], surfaceId: 'profile' })
    expect(card(previous('aiAllowance'))).toEqual(card('aiAllowance'))
    expect(accountRowLabelKey(card(previous('aiAllowance')).rows[0]!.key)).toBe('chat.account.row.aiAllowance')
  })

  it.each(Object.values(CURRENT_VALUE_OF).filter((value) => value.startsWith('chat.')))('has the text of %s in both languages', (key) => {
    expect(typeof textOf(en, key)).toBe('string')
    expect(typeof textOf(ptBR, key)).toBe('string')
  })

  it.each(INVALID_BLOCK_ANSWER_PREFIXES)('tells a refused block answer with the code %sSELECTION from an outage', (prefix) => {
    expect(blockAnswerErrorKey(400, `${prefix}SELECTION`)).toBe('invalid')
  })
})
