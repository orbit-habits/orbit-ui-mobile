import { isDeepStrictEqual } from 'node:util'

const singleLine = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 200 && !/[\r\n]/.test(value)
const canonicalMessage = (message) => typeof message === 'string'
  ? message.replace(/"(?:[^"\\]|\\.)*"/g, (quoted) => JSON.stringify(JSON.parse(quoted))) : null

function expectedActions({ goal, step, language }, supportsContext) {
  const portuguese = language === 'pt-BR'
  const quotedGoal = JSON.stringify(goal)
  const quotedStep = JSON.stringify(step)
  return [
    { id: 'smaller', label: portuguese ? 'Menor ainda' : 'Smaller', message: portuguese
      ? `Quero um passo ainda menor para ${quotedGoal}. O passo anterior foi ${quotedStep}.`
      : `Give me an even smaller starting step for ${quotedGoal}. The previous step was ${quotedStep}.`,
    ...(supportsContext ? { previousStep: { goal, step, language } } : {}) },
    { id: 'saveTask', label: portuguese ? 'Salvar como tarefa' : 'Save as task', message: portuguese
      ? `Quero salvar ${quotedStep} como tarefa.` : `Save ${quotedStep} as a task.` },
    { id: 'saveChecklistItem', label: portuguese ? 'Salvar no checklist' : 'Save as checklist item', message: portuguese
      ? `Quero adicionar ${quotedStep} ao checklist de um hábito.` : `Add ${quotedStep} to a habit's checklist.` },
  ]
}

export function validStartingBlock(block, locale) {
  const suggestion = block?.suggestion
  if (!singleLine(suggestion?.goal) || !singleLine(suggestion?.step) || suggestion.language !== locale
    || !['en', 'pt-BR'].includes(locale) || !Array.isArray(block.actions) || block.actions.length !== 3) return false
  try {
    return isDeepStrictEqual(block.actions.map((action) => ({ ...action, message: canonicalMessage(action.message) })), expectedActions(suggestion, block.actions[0]?.previousStep !== undefined))
  } catch { return false }
}

// The answer of a client that shows no starting-step block: the readable step, once, as the message and as the only part.
export const validStartingText = (response, client) => !client.partKinds?.includes('oneSmallStep') && singleLine(response.aiMessage)
  && (response.parts == null || Array.isArray(response.parts) && response.parts.length === 1
    && response.parts[0].type === 'text' && response.parts[0].text === response.aiMessage)

export function startingStepAnswer(parts, locale) {
  return JSON.stringify({ parts: parts.map((part) => {
    if (part.type !== 'block' || part.kind !== 'oneSmallStep' || !validStartingBlock(part.block, locale)) {
      throw new Error('Malformed oneSmallStep answer.')
    }
    return { type: 'block', kind: part.kind, block: { step: part.block.suggestion.step,
      actions: part.block.actions.map(({ label }) => label) } }
  }) })
}
