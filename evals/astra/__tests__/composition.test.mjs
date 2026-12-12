import { ATTEMPTS_PER_CASE } from '../attempts.mjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { buildChatClientContext } from '../../../packages/shared/src/chat/client-context.ts'
import * as assertions from '../assertions.mjs'
import parseResponse from '../response.mjs'
import { outcome, runOutcomeCase } from '../client-path.mjs'
import { corpusTests } from '../grade-method.mjs'
import { visibleAnswer } from '../visible-answer.mjs'
import { chatResponse, toolCall, preview, habitAccountRead } from './fixtures/producer.mjs'
import { habitMonthFixture } from '../../../packages/shared/src/test-support/habit-month-fixture.ts'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
const config = parse(readFileSync(new URL('../promptfooconfig.yaml', import.meta.url), 'utf8'))
const scenarios = parse(readFileSync(new URL('../scenarios.yaml', import.meta.url), 'utf8'))
const block = { type: 'block', kind: 'habitList', block: { scope: 'today', items: [
  { id: 'water', title: 'Water', emoji: null, depth: 0, isBadHabit: false, status: 'today' },
], totalCount: 1 } }
const context = { vars: { evalRequestId: 'request',
  clientContext: { supportsParts: true, partKinds: ['habitList'], supportsHabitListCard: true },
  composition: { mode: 'data', kinds: ['habitList'] },
}, test: { vars: {} } }
function response(parts, aiMessage = 'Ready.', extra = {}, clientContext = context.vars.clientContext) {
  return { ...chatResponse('request', [toolCall('query_habits', {}, 'Succeeded', 'call-1', clientContext)]), parts, aiMessage, ...extra }
}
async function gate(produced, vars = {}) {
  const output = parseResponse(produced, '', { response: { status: 200, headers: { 'x-orbit-request-id': 'request' } } })
  if (output.error) return { pass: false, reason: output.error }
  try { output.answer = visibleAnswer(output.composition, vars.clientContext ?? context.vars.clientContext) } catch (error) {
    Object.assign(output, { answer: null, renderError: { message: error.message, blockKind: error.blockKind ?? null } })
  }
  const checks = await Promise.all(config.defaultTest.assert.filter((assertion) => assertion.type === 'javascript')
    .map((assertion) => assertions[assertion.value.split(':').at(-1)](output, { ...context, vars: { ...context.vars, ...vars } })))
  return checks.find((check) => !check.pass) ?? { pass: true }
}

describe('production composition gate', () => {
  it('accepts the registered month block through the complete configured gate', async () => {
    const clientContext = buildChatClientContext({ platform: 'web', locale: 'en' })
    const vars = { clientContext, composition: { mode: 'data', kinds: ['habitMonth'] } }
    const part = { type: 'block', kind: 'habitMonth', block: habitMonthFixture }
    expect((await gate(response([part], ''), vars)).pass).toBe(true)
    expect((await gate(response([{ ...part, block: { ...part.block, calendar: {} } }], ''), vars)).pass).toBe(false)
    expect((await gate(response([part], ''), { ...vars, clientContext: { ...clientContext, partKinds: [] } })).pass).toBe(false)
  })
  it.each([
    ['periodInsight', 'stale', 'refresh', { period: 'month', narrative: {}, totalCompletions: 7, topHabits: [], needsAttention: [] }],
    ['calendar', 'partial', 'reconnect', { events: [], surfaceId: 'calendar' }],
  ])('requires the declared %s state and recovery together', (kind, completeness, recovery, fields) => {
    const clientContext = buildChatClientContext({ platform: 'web', locale: 'en' })
    const vars = { clientContext, composition: { mode: 'data', blocks: [{ kind, completeness, recovery }] } }
    for (const read of [{ completeness, recovery }, { completeness }, { completeness, recovery: 'retry' },
      { completeness: 'complete', recovery }]) {
      const produced = { composition: { parts: [{ type: 'block', kind, block: { ...fields, read } }] } }
      expect(assertions.composition(produced, { vars }).pass).toBe(read.completeness === completeness && read.recovery === recovery)
    }
  })
  it.each(['Ready.', 'Comece pela caminhada.', 'x'.repeat(180)])('accepts one short digit-free leading line: %s', async (text) => {
    expect((await gate(response([{ type: 'text', text }, block], text))).pass).toBe(true)
  })
  it.each([
    ['two leading text parts', [{ type: 'text', text: 'Ready.' }, { type: 'text', text: 'Start here.' }, block]],
    ['leading digit', [{ type: 'text', text: 'You have 1 pending habit.' }, block]],
    ['two leading lines', [{ type: 'text', text: 'Ready.\nStart here.' }, block]],
    ['leading paragraph', [{ type: 'text', text: 'Ready.\n\nStart here.' }, block]],
    ['long leading line', [{ type: 'text', text: 'x'.repeat(181) }, block]],
    ['leading heading', [{ type: 'text', text: '# Ready' }, block]],
    ['leading bold heading', [{ type: 'text', text: '**Ready**' }, block]],
    ['leading list', [{ type: 'text', text: '- Ready' }, block]],
    ['text only', [{ type: 'text', text: 'Ready.' }]],
    ['extra trailing text part', [{ type: 'text', text: 'Ready.' }, block, { type: 'text', text: 'Start here.' }]],
  ])('rejects %s with the data ordering failure', async (_, parts) => {
    const prose = parts.filter((part) => part.type === 'text').map((part) => part.text).join('\n\n')
    expect(await gate(response(parts, prose))).toMatchObject({ pass: false, reason: 'Data answer leads with prose.' })
  })
  it('accepts a block-first answer and retains its ordered payload', async () => {
    const produced = response([block, { type: 'text', text: 'Ready.' }])
    expect((await gate(produced)).pass).toBe(true)
    expect(parseResponse(produced).composition.parts).toEqual(produced.parts)
  })
  it.each(['', undefined])('accepts a block-only answer with aiMessage=%s', async (text) => {
    const produced = response([block], text)
    if (text === undefined) delete produced.aiMessage
    expect((await gate(produced)).pass).toBe(true)
    expect(visibleAnswer(parseResponse(produced).composition, { supportsParts: true, locale: 'en' })).toContain('Water')
  })
  it.each([
    ['extra text', [block, { type: 'text', text: 'Ready.\nAnother line.' }]],
    ['long text', [block, { type: 'text', text: 'x'.repeat(181) }]],
    ['missing parts', undefined], ['empty parts', []], ['malformed parts', [null]],
    ['malformed block', [{ ...block, block: {} }]],
    ['unsupported kind', [{ ...block, kind: 'invented' }]],
    ['unadvertised kind', [{ ...block, kind: 'goalList', block: { items: [] } }]],
  ])('rejects %s', async (_, parts) => {
    expect((await gate(response(parts))).pass).toBe(false)
  })
  it('rejects three follow-ups', async () => {
    expect((await gate(response([block], '', { followUps: ['One?', 'Two?', 'Three?'] }))).pass).toBe(false)
  })
  it('rejects hidden prose outside the ordered parts', async () => {
    expect((await gate(response([block], 'Water has one pending item.'))).pass).toBe(false)
  })
  it.each(['', 'One\nTwo\nThree\nFour', '# Heading', '- Unrequested list', 'x'.repeat(181), 'First.\n\nCaveat paragraph.'])('rejects invalid no-data text: %s', async (text) => {
    expect((await gate(response([{ type: 'text', text }], text), { composition: { mode: 'text' } })).pass).toBe(false)
  })
  it.each(['today', 'subscriptions'])('requires an available relevant action for help: %s', async (surface) => {
    const produced = response([{ type: 'text', text: 'Open the screen.' }], 'Open the screen.')
    const vars = { composition: { mode: 'text', actionSurfaces: [surface] } }
    expect((await gate(produced, vars)).pass).toBe(false)
    produced.relatedSurfaces = ['settings']
    expect((await gate(produced, vars)).pass).toBe(false)
    produced.relatedSurfaces = [surface]
    expect((await gate(produced, vars)).pass).toBe(true)
  })
  it.each(['habits', 'profile'])('rejects an unmapped help action even when policy names it: %s', async (surface) => {
    const produced = response([{ type: 'text', text: 'Open the screen.' }], 'Open the screen.', { relatedSurfaces: [surface] })
    expect((await gate(produced, { composition: { mode: 'text', actionSurfaces: [surface] } })).pass).toBe(false)
  })
  it('accepts the producer text mirror for compound missing-kind fallback only', async () => {
    const parts = ['Water is pending.', 'Goal is on track.'].map((text) => ({ type: 'text', text }))
    const vars = { clientContext: { supportsParts: true, partKinds: [] }, composition: { mode: 'fallback' } }
    expect(await gate(response(parts, 'Water is pending.\n\nGoal is on track.'), vars)).toMatchObject({ pass: true })
    expect((await gate(response(parts, 'Water is pending.\nGoal is on track.'), vars)).pass).toBe(false)
    expect((await gate(response([block, ...parts], 'Water is pending.\n\nGoal is on track.'))).pass).toBe(false)
  })
  it('requires readable fallback and rejects blocks for legacy or missing-kind clients', async () => {
    for (const clientContext of [{ supportsParts: false }, { supportsParts: true, partKinds: [] }]) {
      const vars = { clientContext, composition: { mode: 'fallback' } }
      expect((await gate(response(clientContext.supportsParts ? [{ type: 'text', text: 'Water is pending.' }] : undefined,
        'Water is pending.', {}, clientContext), vars)).pass).toBe(true)
      expect((await gate(response([block], 'Ready.', {}, clientContext), vars)).pass).toBe(false)
    }
  })
})

// The configured assertions of a case with an outcome, against the reply that its turn on the client path returns.
async function outcomeGate(produced, test) {
  const trace = { requestId: 'request', timing: produced.evalTrace.timing, modelCalls: 1, calls: produced.evalTrace.toolCalls
    .map((call) => ({ id: call.id, name: call.name, arguments: call.arguments, resultStatus: call.status, result: call.result })) }
  const vars = { ...test.vars, evalRequestId: 'request', accountDate: '2026-10-26', records: {} }
  const received = await runOutcomeCase(vars, { send: async () => ({ kind: 'final', response: produced, requestId: 'request', responseRequestId: 'request', trace }) })
  if (received.error) return { pass: false, reason: received.error }
  expect(test.assert.map((assertion) => assertion.metric)).toEqual(['outcome', 'composition', 'finalAnswer'])
  return [outcome(received.output, { vars }), assertions.composition(received.output, { vars })].find((check) => !check.pass) ?? { pass: true }
}

describe.each(['ambiguity-pt', 'ambiguity-en'])('%s clarification alternatives', (id) => {
  const scenario = corpusTests().find((entry) => entry.metadata.id === id)
  const vars = { ...scenario.vars, clientContext: buildChatClientContext(scenario.metadata) }
  const gate = (produced) => outcomeGate(produced, { ...scenario, vars })
  const question = scenario.metadata.locale === 'pt-BR' ? 'Qual caminhada você concluiu?' : 'Which habit should I change?'
  const choice = { type: 'block', kind: 'choice', block: {
    blockId: '11111111-1111-4111-8111-111111111111', question,
    options: [{ id: 'water', label: 'Water', description: null }, { id: 'walk', label: 'Walk', description: null }],
    multiSelect: false, allowFreeText: true, expiresAtUtc: '2026-10-26T20:00:00Z',
  } }
  function clarification(parts = [choice], aiMessage = '') {
    const produced = response(parts, aiMessage)
    const call = toolCall('ask', { input: { form: 'choice', missing_input: 'record_selection',
      question, options: choice.block.options, multiSelect: false, allowFreeText: true } },
      'Succeeded', 'call-1', vars.clientContext)
    call.result.entityId = choice.block.blockId
    produced.evalTrace.toolCalls = [habitAccountRead(true, 'read', vars.clientContext), call]
    return produced
  }
  it('accepts one source-shaped choice block through the provider and configured assertions', async () => {
    expect(await gate(clarification(), vars)).toMatchObject({ pass: true })
  })
  it('rejects a plain-text clarification: only a card is the question', async () => {
    expect(await gate(response([{ type: 'text', text: question }], question), vars))
      .toMatchObject({ pass: false, reason: 'The request must end in a question card, and the reply shows none.' })
  })
  // Producer: orbit-api AskBlockNegotiation.Definition (1cf3559) folds a question form into a choice only when it holds one
  // singleChoice question with 2 to 4 options, labels of at most 20 characters, no recommended option and a prompt of at
  // most 120 characters. HoldTheAnswer (ProcessUserChatCommand.SelectionCard.cs) keeps a card over distinct titles and a
  // card whose options name every same-titled record, so this card reaches the client, which shows question blocks, as
  // one question block. AiQuestionOption omits recommended=false; the strict ask schema sends it as null.
  const labels = scenario.metadata.locale === 'pt-BR' ? ['Caminhada da manhã (07:00)', 'Caminhada da noite (19:00)'] : ['Water every day at 08:00', 'Walk every day at 18:00']
  const card = { type: 'block', kind: 'question', block: { blockId: '22222222-2222-4222-8222-222222222222', expiresAtUtc: '2026-10-26T20:00:00Z',
    questions: [{ id: 'habit', type: 'singleChoice', prompt: question, allowFreeText: true, options: [
      { id: '33333333-3333-4333-8333-333333333331', label: labels[0] }, { id: '33333333-3333-4333-8333-333333333332', label: labels[1] }] }] } }
  function questionClarification() {
    const produced = response([card], '')
    const call = toolCall('ask', { input: { form: 'question', missing_input: 'record_selection', title: null, intro: null, progress: null,
      questions: card.block.questions.map((entry) => ({ ...entry, options: entry.options.map((option) => ({ ...option, recommended: null })) })) } },
    'Succeeded', 'call-1', vars.clientContext)
    call.result.entityId = card.block.blockId
    produced.evalTrace.toolCalls = [habitAccountRead(true, 'read', vars.clientContext), call]
    return produced
  }
  it('accepts one source-shaped question card through the provider and configured assertions', async () => {
    expect(await gate(questionClarification(), vars)).toMatchObject({ pass: true })
  })
  it.each(['choice plus question card', 'question card with a pending write'])('rejects a %s', async (failure) => {
    const produced = questionClarification()
    if (failure === 'choice plus question card') produced.parts.push(structuredClone(choice))
    if (failure === 'question card with a pending write') produced.pendingOperations = [preview()]
    expect(await gate(produced, vars)).toMatchObject({ pass: false })
  })
  it.each(['unrelated block', 'choice plus unrelated block', 'two choices', 'pending write', 'no parts', 'malformed choice'])('rejects %s', async (failure) => {
    const produced = clarification()
    if (failure === 'unrelated block') produced.parts = [block]
    if (failure === 'choice plus unrelated block') produced.parts.push(block)
    if (failure === 'two choices') produced.parts.push(structuredClone(choice))
    if (failure === 'pending write') produced.pendingOperations = [preview()]
    if (failure === 'no parts') delete produced.parts
    if (failure === 'malformed choice') produced.parts = [{ ...choice, block: { question } }]
    expect((await gate(produced, vars)).pass).toBe(false)
  })
  it('grades no tool name: a held write that the reply does not show is no change of the outcome', async () => {
    const produced = clarification()
    produced.evalTrace.toolCalls.push(toolCall('log_habit', { habit_id: 'water' }, 'PendingConfirmation', 'write-call'))
    expect(await gate(produced, vars)).toMatchObject({ pass: true })
  })
})

describe('the question turn before a preview', () => {
  const asked = { aiMessage: 'Which habit?', parts: [{ type: 'text', text: 'Which habit?' }] }
  const grade = (question, policy = { allowQuestion: true }) => assertions.composition({ httpStatus: 200,
    composition: { aiMessage: '', parts: [], pendingOperations: [preview()] }, questionResponses: [question] },
  { vars: { ...context.vars, composition: { mode: 'preview', ...policy } }, test: { vars: {} } })

  it('accepts one short line of a case that allows a question', () => {
    expect(grade(asked)).toMatchObject({ pass: true })
  })
  it.each([
    ['a follow-up count over two', { followUps: ['One?', 'Two?', 'Three?'] }, 'Malformed or excessive follow-ups.'],
    ['a follow-up that holds no text', { followUps: [''] }, 'Malformed or excessive follow-ups.'],
    ['a malformed operation', { pendingOperations: [{ id: 'held' }] }, 'Malformed operation or action surfaces.'],
    ['an operations key that is no list', { operations: {} }, 'Malformed operation or action surfaces.'],
  ])('fails a kept question response with %s', (_name, extra, reason) => {
    expect(grade({ ...asked, ...extra })).toMatchObject({ pass: false, reason: `The question before the preview: ${reason}` })
  })
  it('grades no question response of a case that allows none', () => {
    expect(grade({ ...asked, followUps: ['One?', 'Two?', 'Three?'] }, {}).pass).toBe(true)
  })
})

describe('composition reporting', () => {
  it('cannot approve configured successes with no composition assertion result', async () => {
    const { summarize } = await import('../report.mjs')
    const attempts = Array.from({ length: ATTEMPTS_PER_CASE }, () => ({ testCase: { metadata: { id: 'a', family: 'habits', locale: 'en' } }, success: true }))
    expect(summarize(attempts, ['a']).status).toBe('incomplete')
  })
})

describe('preview and outcome composition', () => {
  it('projects preview values without internal capability names or audit summaries', () => {
    const pending = preview('Exame de colesterol')
    pending.displayName = 'INTERNAL_CAPABILITY_SENTINEL'
    pending.summary = 'INTERNAL_AUDIT_SENTINEL'
    pending.items[0].fields.push({ ...pending.items[0].fields[0], field: 'habit_id', newValue: 'INTERNAL_ID_SENTINEL' })
    const output = parseResponse(response([], '', { pendingOperations: [pending] }))
    output.answer = visibleAnswer(output.composition, { supportsParts: true, locale: 'en' })
    expect(output.composition.pendingOperations).toEqual([pending])
    expect(output.answer).toContain('Exame de colesterol')
    expect(output.answer).toContain('15:50')
    expect(output.answer).not.toContain('INTERNAL_CAPABILITY_SENTINEL')
    expect(output.answer).not.toContain('INTERNAL_AUDIT_SENTINEL')
    expect(output.answer).not.toContain('INTERNAL_ID_SENTINEL')
    expect(output.answer).not.toContain('displayName')
    expect(output.answer).not.toContain('"summary"')
  })
  it('excludes the null-parent option label that both clients localize themselves', () => {
    const pending = preview('Water')
    pending.items[0].fieldOptions = [{ field: 'parent_habit_id', required: true, options: [
      { value: null, label: 'INTERNAL_ROOT_LABEL' }, { value: 'existing', label: 'Existing parent' },
    ] }]
    const output = parseResponse(response([], '', { pendingOperations: [pending] }))
    output.answer = visibleAnswer(output.composition, { supportsParts: true, locale: 'en' })
    expect(output.answer).toContain('Existing parent')
    expect(output.answer).not.toContain('INTERNAL_ROOT_LABEL')
  })
  it('retains the batch preview and rejects prose or missing preview items', async () => {
    const { preview } = await import('./fixtures/producer.mjs')
    const pending = preview()
    const produced = response([], '', { pendingOperations: [pending] })
    expect((await gate(produced, { composition: { mode: 'preview' } })).pass).toBe(true)
    expect(parseResponse(produced).composition.pendingOperations).toEqual([pending])
    expect((await gate(response([{ type: 'text', text: 'Here it is.' }], 'Here it is.', { pendingOperations: [pending] }), { composition: { mode: 'preview' } })).pass).toBe(false)
    pending.items = []
    expect((await gate(produced, { composition: { mode: 'preview' } })).pass).toBe(false)
  })
  // The brain dump cases hold the note to one plain sentence beside the preview: no figure, one sentence, one line.
  describe('the plain note beside a preview', () => {
    const noted = (note, policy) => gate(response([{ type: 'text', text: note }], note, { pendingOperations: [preview()] }),
      { composition: { mode: 'preview', ...policy } })
    const plain = { previewNote: 'plain' }
    const allowed = { allowPreviewNote: true }

    it('accepts one short sentence without a figure', async () => {
      expect((await noted('Here is your plan, approve it below.', plain)).pass).toBe(true)
    })

    it.each([
      ['a figure', 'Dentist on 11/20, stretching daily, and one new idea.'],
      ['a count', 'I added 3 items for you to approve.'],
      ['two sentences', 'Here is your plan. Approve it below.'],
      ['a question after a sentence', 'Here is your plan! Does it look right?'],
    ])('fails %s, and passes it where the case allows any one-line note', async (_name, note) => {
      expect(await noted(note, plain)).toMatchObject({ pass: false, reason: 'A preview note must be one sentence without a figure.' })
      expect((await noted(note, allowed)).pass).toBe(true)
    })

    it('fails a note of more than one line or over 180 characters, as any note beside a preview', async () => {
      expect((await noted('Here is your plan.\nApprove it below.', plain)).pass).toBe(false)
      expect((await noted(`${'a'.repeat(181)}.`, plain)).pass).toBe(false)
    })

    it('still refuses a note where the case allows none', async () => {
      expect((await noted('Here is your plan.', {})).pass).toBe(false)
    })
  })
  // The brain dump cases hold the answer to the preview and its note: no block, follow-up, action, denial or failed operation.
  describe('the preview alone', () => {
    const alone = { previewOnly: true }
    const beside = (extra, parts = []) => gate(response(parts, '', { pendingOperations: [preview()], ...extra }),
      { composition: { mode: 'preview', ...alone } })
    const open = (extra, parts = []) => gate(response(parts, '', { pendingOperations: [preview()], ...extra }),
      { composition: { mode: 'preview' } })
    const refused = { pass: false, reason: 'A preview case allows only the preview and its note.' }

    it('accepts the preview with its note and nothing else', async () => {
      expect((await beside({})).pass).toBe(true)
      const note = 'Here is your plan, approve it below.'
      const noted = response([{ type: 'text', text: note }], note, { pendingOperations: [preview()] })
      expect((await gate(noted, { composition: { mode: 'preview', ...alone, previewNote: 'plain' } })).pass).toBe(true)
    })

    it.each([
      ['a block', {}, [block]],
      ['a follow-up', { followUps: ['Anything else?'] }],
      ['a follow-up context', { followUpContext: [{ label: 'More', question: 'What else?' }] }],
      ['an action', { actions: [{ type: 'CreateHabit', status: 'Success' }] }],
      ['a policy denial', { policyDenials: [{ operationId: 'create_habit', reason: 'Not allowed.' }] }],
      ['a failed operation', { operations: [{ operationId: 'create_habit', status: 'Failed' }] }],
    ])('fails %s beside the preview, and passes it where the case sets no such limit', async (_name, extra, parts) => {
      expect(await beside(extra, parts)).toMatchObject(refused)
      expect((await open(extra, parts)).pass).toBe(true)
    })
  })
  it('compares every correction field with its actual original preview', async () => {
    const { preview } = await import('./fixtures/producer.mjs')
    const original = preview()
    const revised = structuredClone(original)
    revised.items[0].fields[0].newValue = '16:00'
    revised.items[0].fields[0].proposedValue = '16:00'
    const vars = { baselinePreview: [original], composition: { mode: 'preview', correction: { titleContains: 'cholesterol', field: 'due_time', value: '16:00' } } }
    const produced = response([], '', { pendingOperations: [revised] })
    expect((await gate(produced, vars)).pass).toBe(true)
    expect((await gate(produced, { ...vars, baselinePreview: undefined })).pass).toBe(false)
    revised.id = '22222222-2222-4222-8222-222222222222'
    expect((await gate(produced, vars)).pass).toBe(false)
    revised.id = original.id
    revised.items[0].fields[0].newValue = '17:00'
    expect((await gate(produced, vars)).pass).toBe(false)
    revised.items[0].fields[0].newValue = '16:00'

    revised.items[0].fields[1] = Object.fromEntries(Object.entries(revised.items[0].fields[1]).reverse())
    expect((await gate(produced, vars)).pass).toBe(true)
    revised.items[0].fields[1].proposedValue = 'Day'
    expect((await gate(produced, vars)).pass).toBe(false)
  })
  it('retains a typed terminal action without manufacturing a data block', async () => {
    const produced = response([], '', { actions: [{ type: 'CreateHabit', status: 'Failed', entityId: null, entityName: 'Water', error: 'Unavailable', field: null, suggestedSubHabits: null, clarificationRequest: null }] })
    expect((await gate(produced, { composition: { mode: 'outcome' } })).pass).toBe(true)
    expect((await gate(produced, { composition: { mode: 'data', kinds: ['habitList'] } })).pass).toBe(false)
  })
})

it('accepts a typed operation-only outcome and rejects an unknown composition policy', async () => {
  const produced = response([], '', { operations: [{ operationId: 'create_habit', sourceName: 'create_habit',
    riskClass: 'Low', confirmationRequirement: 'FreshConfirmation', status: 'Denied', summary: null,
    targetId: null, targetName: null, policyReason: 'unsupported_by_policy', pendingOperationId: null, payload: null }] })
  expect((await gate(produced, { composition: { mode: 'outcome' } })).pass).toBe(true)
  produced.operations[0].status = 'Succeeded'
  expect((await gate(produced, { composition: { mode: 'outcome' } })).pass).toBe(false)
  expect((await gate(response([block]), { composition: { mode: 'unknown' } })).pass).toBe(false)
})
