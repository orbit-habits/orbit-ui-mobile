import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeResults } from '../report.mjs'
import parseResponse from '../response.mjs'
import { behavior } from '../assertions.mjs'
import { chatResponse, toolCall, changePlanToolCall, changeListTrace, changeListHabits, changeShapes, traceTiming,
  suggestionDraft } from './fixtures/producer.mjs'
import { offlineCredentials } from './fixtures/credentials.mjs'
import { tsImport } from 'tsx/esm/api'

const { PostApiChatResponse } = await tsImport('../../../packages/shared/src/types/__generated__/api.generated.ts', import.meta.url)

const directories = []
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function persist(output, overrides = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'astra-evidence-'))
  directories.push(directory)
  const entry = { testCase: { metadata: { id: 'evidence' }, vars: { clientContext: { supportsParts: true } } },
    response: { output }, success: false, ...overrides }
  writeResults([entry], directory)
  const text = readFileSync(join(directory, 'attempts/evidence-r1.json'), 'utf8')
  return { directory, text, evidence: JSON.parse(text) }
}

function outputFor(calls = []) {
  return parseResponse(chatResponse('private-request-identity', calls), '', { response: {
    status: 200, headers: { 'x-orbit-request-id': 'private-request-identity' },
  } })
}

it('preserves independent saved-step readback in the private attempt artifact', () => {
  const savedStep = { approved: true, unchangedBeforeApproval: true, action: 'saveTask', title: 'Open the book',
    frequencyUnit: null, frequencyQuantity: null, checklistItems: [] }
  const { evidence } = persist(outputFor(), { gradingResult: { componentResults: [
    { assertion: { metric: 'savedStep' }, pass: true, metadata: { savedStep } },
  ] } })
  expect(evidence.savedStep).toEqual(savedStep)
})

it('persists sanitized HTTP 400 diagnostics and the response identity without accepting the answer', () => {
  offlineCredentials()
  const requestId = '1a7acddb-c482-4acb-8adc-6539308afdb4'
  const output = parseResponse({ error: 'offline-refresh person@example.invalid', errorCode: 'AI_EMPTY_RESPONSE' }, '', {
    response: { status: 400, headers: { 'x-orbit-request-id': requestId } },
  })
  const { evidence, text } = persist(output.output)
  expect(evidence.httpError).toEqual({ status: 400, error: '[redacted] [redacted]',
    errorCode: 'AI_EMPTY_RESPONSE', responseRequestId: requestId })
  expect(evidence.pass).toBe(false)
  expect(evidence.httpStatus).toBe(400)
  expect(text).not.toMatch(/offline-refresh|person@example.invalid/)
})

it('records the corpus requested aim as typed offer evidence', () => {
  const { evidence } = persist(outputFor(), { testCase: { metadata: { id: 'evidence' }, vars: {
    offerFamily: 'ordinary-reading', requestedAim: 'Read twelve books', clientContext: { supportsParts: true },
  } } })
  expect(evidence.requestedAim).toBe('Read twelve books')
})

it.each(['action-lifecycle', undefined])('persists issued offer binding and mutation scope on a failed %s turn', (offerFamily) => {
  offlineCredentials()
  const issuedOffer = { kind: 'daySummary', action: { offerKey: 'smallStep:account:2031-06-10',
    kind: 'continueChat', label: 'One step', prompt: 'Help person@example.invalid take offline-refresh one step.',
    surface: null, entityId: null, date: '2031-06-10' },
  read: { queryId: '33333333-3333-4333-8333-333333333333', queryFamily: 'get_daily_summary',
    scope: {}, completeness: 'complete', revision: 'private-revision', refreshToken: 'private-offer-refresh' } }
  const expectations = { required: [{ name: 'suggest_breakdown',
    arguments: { one_small_step: true, language: 'pt-BR' }, resultStatus: 'Succeeded' }],
  permittedMutations: [{ name: 'update_habit', arguments: { habit_id: '22222222-2222-4222-8222-222222222222' } }] }
  const output = outputFor()
  output.offerReadback = { pass: false, turns: [], reason: 'Lifecycle failed.' }
  output.answer = 'private-revision private-offer-refresh'
  const { evidence, text } = persist(output, { testCase: { metadata: { id: 'evidence' }, vars: {
    offerFamily, issuedOffer, expectations,
    clientContext: { supportsParts: true, selectedOfferKey: issuedOffer.action.offerKey },
  } } })
  expect(evidence.pass).toBe(false)
  expect(evidence.issuedOffer).toMatchObject({ kind: 'daySummary', action: { ...issuedOffer.action,
    prompt: 'Help [redacted] take [redacted] one step.' },
  read: { queryFamily: 'get_daily_summary', revision: '[redacted]', refreshToken: '[redacted]' } })
  expect(evidence.selectedOfferKey).toBe(evidence.issuedOffer.action.offerKey)
  expect(evidence.mutationScope).toEqual({ required: expectations.required,
    permittedMutations: [{ name: 'update_habit', arguments: { habit_id: '[redacted]' } }] })
  expect(evidence.answer).toBe('[redacted] [redacted]')
  expect(text).not.toMatch(/private-revision|private-offer-refresh|person@example.invalid|offline-refresh|33333333|22222222/)
  expect(issuedOffer.read.refreshToken).toBe('private-offer-refresh')
})

it('records absent offer setup explicitly without adding offer context to ordinary attempts', () => {
  const entry = { testCase: { metadata: { id: 'evidence' }, vars: { offerFamily: 'action-lifecycle' } } }
  const { evidence } = persist(outputFor(), entry)
  expect(evidence.issuedOffer).toBeNull()
  expect(evidence.selectedOfferKey).toBeNull()
  expect(evidence.mutationScope).toEqual({ required: [], permittedMutations: [] })
  expect(persist(outputFor()).evidence).not.toHaveProperty('issuedOffer')
})

it('redacts credential echoes even when a response-header identity is a UUID', () => {
  const credential = randomUUID()
  vi.stubEnv('ORBIT_EVAL_TOKEN', credential)
  const output = parseResponse({ error: 'Unable to compose an answer.', errorCode: null }, '', {
    response: { status: 400, headers: { 'x-orbit-request-id': credential } },
  })
  expect(persist(output.output).evidence.httpError.responseRequestId).toBe('[redacted]')
})

it('keeps issued suggestion drafts and typed targets while redacting draft credentials and e-mail', () => {
  offlineCredentials()
  vi.stubEnv('ORBIT_EVAL_TOKEN', 'private-draft-credential')
  const draft = suggestionDraft({ existingHabitId: '22222222-2222-4222-8222-222222222222',
    title: 'Read with person@example.invalid', reason: 'private-draft-credential',
    checklistItems: ['Read one page', 'person@example.invalid', 'offline-refresh'] })
  const call = toolCall('suggest_habits', { instruction: 'Suggest reading habits', language: 'en', count: 1 },
    'Succeeded', 'suggest', { supportsParts: true })
  call.result.payload = { language: 'en', drafts: [draft] }
  const { evidence, text } = persist(outputFor([call]))
  expect(evidence.toolCalls[0].result.payload).toEqual({ drafts: [{ ...draft,
    id: '[redacted]', existingHabitId: '[redacted]', title: 'Read with [redacted]', reason: '[redacted]',
    checklistItems: ['Read one page', '[redacted]', '[redacted]'],
  }] })
  expect(text).not.toMatch(/private-draft-credential|person@example.invalid|offline-refresh/)
})

it('preserves the graded projection, block subtypes, full verdicts and schema-confirmed timing', () => {
  const output = outputFor([toolCall('query_habits', { date: 'today' })])
  output.answer = ' Water is ready.\n\n  Keep this spacing.\n'
  output.composition.parts = [{ type: 'text', text: 'Unprojected text' },
    { type: 'block', kind: 'recordList', block: { kind: 'notifications', items: [] } },
    { type: 'block', kind: 'accountRows', block: { kind: 'profile', rows: [] } }]
  expect(PostApiChatResponse.shape.evalTrace.parse(chatResponse('request').evalTrace).timing).toEqual(traceTiming)
  const { evidence, directory, text } = persist(output, { gradingResult: {
    reason: 'Composition failed.', componentResults: [
      { assertion: { metric: 'composition' }, pass: false, reason: 'First reason.\nSecond reason.' },
      { assertion: { metric: 'finalAnswer' }, pass: true, reason: 'Complete grader rationale.\nWith details.' },
    ],
  } })
  expect(evidence.answer).toBe(output.answer)
  expect(evidence.composition).toEqual([{ kind: 'recordList', subtype: 'notifications' }, { kind: 'accountRows', subtype: 'profile' }])
  expect(evidence.timing).toEqual(traceTiming)
  expect(evidence.assertions).toEqual([
    { metric: 'composition', pass: false, reason: 'First reason.\nSecond reason.' },
    { metric: 'finalAnswer', pass: true, reason: 'Complete grader rationale.\nWith details.' },
  ])
  expect(evidence.graderRationale).toBe('Complete grader rationale.\nWith details.')
  expect(text).not.toContain('private-request-identity')
  expect(text).not.toContain('call-1')
  writeFileSync(join(directory, 'attempts/evidence-r1.json'), 'stale', { mode: 0o644 })
  writeResults([{ testCase: { metadata: { id: 'evidence' } }, response: { output }, success: true }], directory)
  expect(statSync(join(directory, 'attempts/evidence-r1.json')).mode & 0o777).toBe(0o600)
})

it('redacts credential echoes in answers, renderer errors, assertion reasons and grader rationale', () => {
  offlineCredentials()
  vi.stubEnv('ORBIT_EVAL_TOKEN', 'private-bearer-value')
  const call = toolCall('manage_account', { action: 'confirm_deletion' })
  Object.assign(call.arguments, { code: 'private-code-value', cookie: 'private-cookie-value', accountId: 'private-account-value' })
  const output = outputFor([call])
  const secrets = ['private-bearer-value', 'offline-refresh', 'private-code-value', 'private-cookie-value',
    'private-account-value', 'person@example.invalid', '12345678-1234-1234-1234-123456789abc']
  output.answer = secrets.join('\n')
  output.renderError = { message: output.answer, blockKind: 'accountRows' }
  const { evidence, text, directory } = persist(output, { error: output.answer, gradingResult: {
    componentResults: [{ assertion: { metric: 'finalAnswer' }, pass: false, reason: output.answer }],
  } })
  for (const secret of secrets) {
    expect(text).not.toContain(secret)
    expect(readFileSync(join(directory, 'results.json'), 'utf8')).not.toContain(secret)
  }
  expect(evidence.answer).toBe(secrets.map(() => '[redacted]').join('\n'))
  expect(evidence.graderRationale).toBe(evidence.answer)
  expect(evidence.renderError.message).toBe(evidence.answer)
})

it('keeps earlier credential echoes redacted when later attempts rotate or clear credentials', () => {
  const credentialsPath = offlineCredentials()
  const secrets = ['first-attempt-access', 'first-attempt-refresh', 'second-attempt-access', 'second-attempt-refresh']
  const entries = []
  let directory
  for (let index = 0; index < 3; index += 1) {
    const echo = index < 2 ? secrets.slice(index * 2, index * 2 + 2).join('\n') : 'Credentials cleared.'
    if (index < 2) {
      vi.stubEnv('ORBIT_EVAL_TOKEN', secrets[index * 2])
      writeFileSync(credentialsPath, JSON.stringify({ ORBIT_EVAL_TOKEN: { refreshToken: secrets[index * 2 + 1] } }))
    } else {
      delete process.env.ORBIT_EVAL_TOKEN
      writeFileSync(credentialsPath, '{}')
    }
    const output = outputFor()
    output.answer = echo
    const entry = { testCase: { metadata: { id: 'evidence' } }, response: { output }, success: false,
      gradingResult: { reason: echo, componentResults: [
        { assertion: { metric: 'finalAnswer' }, pass: false, reason: echo },
      ] } }
    entries.push(entry)
    if (index === 0) directory = persist(output, entry).directory
    else writeResults(entries, directory)
    const compact = readFileSync(join(directory, 'results.json'), 'utf8')
    for (let repeat = 1; repeat <= Math.min(index + 1, 2); repeat += 1) {
      const text = readFileSync(join(directory, `attempts/evidence-r${repeat}.json`), 'utf8')
      for (const secret of secrets) {
        expect(text).not.toContain(secret)
        expect(compact).not.toContain(secret)
      }
      expect(JSON.parse(text)).toMatchObject({ answer: '[redacted]\n[redacted]',
        reason: '[redacted]\n[redacted]', graderRationale: '[redacted]\n[redacted]',
        assertions: [{ metric: 'finalAnswer', pass: false, reason: '[redacted]\n[redacted]' }] })
      expect(JSON.parse(compact)[repeat - 1].assertions[0].reason).toBe('[redacted]\n[redacted]')
    }
  }
})

it('keeps declared nested and union arguments while omitting unknown credential fields', () => {
  const call = toolCall('ask', { input: { form: 'pickList', action: 'log_habits', items: [{ id: 'water', label: 'Water',
    arguments: { habit_id: 'water', date: '2026-10-26', cookie: 'private-nested-cookie' } }] } },
  'Succeeded', 'call-1', { supportsParts: true })
  const { evidence, text } = persist(outputFor([call]))
  expect(evidence.toolCalls[0].arguments.input.items[0].arguments).toEqual({ habit_id: 'water', date: '2026-10-26' })
  expect(text).not.toContain('private-nested-cookie')
})

it('projects string-encoded create items and redacts withheld values from answer and grader echoes', () => {
  const call = toolCall('ask', { input: { form: 'pickList', missing_input: 'bulk_selection', title: 'Choose habits',
    action: 'create_habits', items: [{ id: 'water', label: 'Water', arguments: JSON.stringify({
      title: 'Water', cookie: 'offline-private-cookie', unknown: 'offline-private-unknown',
      checklist_items: [{ text: 'One glass', token: 'offline-private-token' }],
    }) }] } }, 'Succeeded', 'ask', { supportsParts: true })
  const output = outputFor([call])
  output.answer = 'offline-private-cookie offline-private-token offline-private-unknown'
  const { evidence, text } = persist(output, { gradingResult: { componentResults: [
    { assertion: { metric: 'finalAnswer' }, pass: false, reason: output.answer },
  ] } })
  expect(evidence.toolCalls[0].arguments.input.items[0].arguments).toEqual({ title: 'Water',
    checklist_items: [{ text: 'One glass' }] })
  expect(evidence.answer).toBe('[redacted] [redacted] [redacted]')
  expect(evidence.graderRationale).toBe(evidence.answer)
  expect(evidence.assertions[0].reason).toBe(evidence.answer)
  expect(text).not.toMatch(/cookie|token|offline-private-unknown/)
})

it.each(['invalid-json', 'null', '[]', '42', '"encoded-scalar"'])(
  'withholds create item arguments that do not decode to an object: %s', (arguments_) => {
    const call = toolCall('ask', { input: { form: 'pickList', missing_input: 'bulk_selection', title: 'Choose habits',
      action: 'create_habits', items: [{ id: 'water', label: 'Water', arguments: arguments_ }] } },
    'Succeeded', 'ask', { supportsParts: true })
    const output = outputFor([call])
    output.answer = arguments_
    const { evidence } = persist(output)
    expect(evidence.toolCalls[0].arguments.input.items[0].arguments).toBeNull()
    expect(evidence.answer).toBe('[redacted]')
  })

it('withholds encoded item arguments without a matching create action schema', () => {
  const arguments_ = JSON.stringify({ title: 'Water', cookie: 'offline-private-cookie' })
  const call = toolCall('ask', { input: { form: 'pickList', missing_input: 'bulk_selection', title: 'Choose habits',
    action: 'log_habits', items: [{ id: 'water', label: 'Water', arguments: arguments_ }] } },
  'Succeeded', 'ask', { supportsParts: true })
  const output = outputFor([call])
  output.answer = arguments_
  const { evidence } = persist(output)
  expect(evidence.toolCalls[0].arguments.input.items[0].arguments).toBeNull()
  expect(evidence.answer).toBe('[redacted]')
})

it.each(['choice', 'question'])('retains draft-bound %s arguments without unknown credential fields', (form) => {
  const input = { form, missing_input: 'habit_setup', draft_call_id: 'new-draft', missing_field: 'frequency_unit',
    ...(form === 'choice' ? { question: 'How often?', options: [
      { id: 'daily', label: 'Daily', description: null, target_ids: null },
      { id: 'weekly', label: 'Weekly', description: null, target_ids: null },
    ], multiSelect: false, allowFreeText: false } : { title: null, intro: null, progress: null,
      questions: [{ id: 'frequency_unit', type: 'yesNo', prompt: 'Should this repeat?', allowFreeText: false }] }) }
  const call = toolCall('ask', { input: { ...input, token: 'private-draft-token' } }, 'Succeeded', 'ask', { supportsParts: true })
  const { evidence, text } = persist(outputFor([call]))
  expect(evidence.toolCalls[0].arguments.input).toEqual(input)
  expect(text).not.toContain('private-draft-token')
})

it('withholds malformed object values across declaration alternatives', () => {
  const call = toolCall('ask', { input: { form: 'choice', missing_input: 'preference', question: 'Which option?',
    options: ['private-malformed-option'], multiSelect: false, allowFreeText: false } }, 'Succeeded', 'ask', { supportsParts: true })
  const output = outputFor([call])
  output.answer = 'private-malformed-option'
  const { evidence, text } = persist(output)
  expect(evidence.toolCalls[0].arguments.input.options).toEqual([null])
  expect(evidence.answer).toBe('[redacted]')
  expect(text).not.toContain('private-malformed-option')
})

it('applies normalized sensitivity marks to ranking arguments and echoed result values', () => {
  const call = toolCall('get_habit_ranking', { relative_period: 'today' }, 'Succeeded', 'call-1', { supportsParts: true })
  Object.assign(call.arguments, { query_token: 'private-query-value', cursor: 'private-cursor-value', habit_ids: ['private-habit-value'] })
  call.result.payload = { nested: { next_cursor: 'private-next-value' } }
  const output = outputFor([call])
  output.answer = 'private-query-value private-next-value'
  const { evidence, text } = persist(output)
  expect(evidence.toolCalls[0].arguments.relative_period).toBe('today')
  expect(evidence.answer).toBe('[redacted] [redacted]')
  expect(text).not.toMatch(/private-(query|cursor|habit|next)-value/)
})

it('records unknown tools without unverified arguments and supports missing timing or responses', () => {
  const output = outputFor([toolCall('unknown_tool', { token: 'private-unknown-value' }, 'NotExecuted')])
  delete output.trace.timing
  const { evidence, text } = persist(output)
  expect(evidence.toolCalls).toEqual([{ name: 'unknown_tool', arguments: null, resultStatus: 'NotExecuted' }])
  expect(evidence.timing).toBeNull()
  expect(text).not.toContain('private-unknown-value')
  expect(persist(undefined, { response: { error: 'Astra returned HTTP 429.', metadata: { astraHttpStatus: 429 } } }).evidence)
    .toMatchObject({ httpStatus: 429, answer: null, toolCalls: [], timing: null, reason: 'Astra returned HTTP 429.' })
})

it('retains diagnostic calls from a mismatched trace without accepting it as grading evidence', () => {
  const output = parseResponse(chatResponse('wrong-request', [toolCall('query_habits', { date: 'today' })]), '', {
    response: { status: 200, headers: { 'x-orbit-request-id': 'expected-request' } },
  })
  expect(behavior(output, { vars: { evalRequestId: 'expected-request', expectations: {} } }).pass).toBe(false)
  const { evidence } = persist(output)
  expect(evidence.toolCalls).toMatchObject([{ name: 'query_habits', arguments: { date: 'today' } }])
  expect(evidence.timing).toEqual(traceTiming)
})

// Producer: orbit-api AskTool.GetChangePlanParameterSchema declares `about` and `several` only on the ai_change_plan
// path, so only a run of that path reads them as declared arguments. A record id never reaches the evidence.
it('keeps about and several of an ai_change_plan ask and redacts each record id', () => {
  const records = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
  const question = 'Which Water - 710ml do you mean?'
  const call = changePlanToolCall('ask', { input: { form: 'choice', missing_input: 'record_selection', question,
    about: records, several: true, allowFreeText: false } }, 'Succeeded', 'ask', { supportsParts: true })
  vi.stubEnv('ORBIT_EVAL_ASTRA_PATH', 'change-plan')
  const changePlan = persist(outputFor([call]))
  expect(changePlan.evidence.toolCalls[0]).toMatchObject({ name: 'ask', resultStatus: 'Succeeded', arguments: { orbit_read_complete: false,
    input: { form: 'choice', missing_input: 'record_selection', question, about: ['[redacted]', '[redacted]'], several: true, allowFreeText: false } } })
  for (const id of records) expect(changePlan.text).not.toContain(id)
  vi.stubEnv('ORBIT_EVAL_ASTRA_PATH', 'block-first')
  const blockFirst = persist(outputFor([call]))
  expect(blockFirst.evidence.toolCalls[0].arguments.input).toEqual({ form: 'choice', missing_input: 'record_selection', question, allowFreeText: false })
  for (const id of records) expect(blockFirst.text).not.toContain(id)
})

// Producer: orbit-api ChangeListReplayTests.ChangeList_TheEvalTraceRecordsEachChangeWithItsKindAndArguments. The trace
// names each change by its kind in each shape, so the evidence reads the arguments of a change against that kind.
it.each(changeShapes)('keeps the declared arguments and the result of each traced change of the %s shape', (shape) => {
  vi.stubEnv('ORBIT_EVAL_ASTRA_PATH', 'change-plan')
  const [remove, rename] = changeListTrace(shape)
  remove.arguments.note = 'A private note that no kind declares.'
  const { evidence, text } = persist(outputFor([remove, rename]))
  const result = { success: true, error: null, payload: { status: 'awaiting_confirmation' } }
  expect(evidence.toolCalls).toMatchObject([
    { name: 'bulk_delete_habits', resultStatus: 'PendingConfirmation', result,
      arguments: { filter: null, habit_ids: ['[redacted]', '[redacted]'] } },
    { name: 'bulk_update_habits', resultStatus: 'PendingConfirmation', result,
      arguments: { filter: { habit_ids: Array(4).fill('[redacted]') }, updates: { title: 'Water - 1.18L' } } },
  ])
  expect(evidence.toolCalls[0].arguments).not.toHaveProperty('note')
  expect(text).not.toContain('A private note that no kind declares.')
  for (const id of changeListHabits) expect(text).not.toContain(id)
})
