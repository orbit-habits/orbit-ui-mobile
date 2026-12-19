import { afterEach, expect, it, vi } from 'vitest'
import { attemptEvidence } from '../evidence.mjs'
import { groundingEvidence } from '../grading-input.mjs'
import { visibleAnswer } from '../visible-answer.mjs'
import { offlineCredentials } from './fixtures/credentials.mjs'
import { toolCall } from './fixtures/producer.mjs'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const clientContext = { supportsParts: true, supportsProactiveOffers: true }
const today = '2031-06-10'
const queryId = '33333333-3333-4333-8333-333333333333'
const habitId = '44444444-4444-4444-8444-444444444444'
const requestId = '55555555-5555-4555-8555-555555555555'
const read = { queryId, queryFamily: 'get_daily_summary', revision: 'revision-private', refreshToken: 'refresh-private',
  completeness: 'complete', nextCursor: 'cursor-private' }
const issuedOffer = { action: { offerKey: `smallStep:account:${today}`, kind: 'continueChat', label: 'Choose one small step',
  surface: null, prompt: 'Help me choose one small step I can take today.', entityId: null, date: today },
read, block: { date: today, surfaceId: 'today', rows: [], read }, kind: 'daySummary' }

function summaryCall() {
  const call = toolCall('get_daily_summary', { relative_period: 'today', generate_narrative: true }, 'Succeeded', 'summary', clientContext)
  return { ...call, resultStatus: 'Succeeded', result: { ...call.result,
    payload: { surfaceId: 'today', habitId, note: 'Start today.', cursor: 'cursor-private' } } }
}

it('keeps a public surface name in recorded arguments and prose while it withholds identities', () => {
  const entry = { testCase: { vars: { clientContext, offerFamily: 'dismissal', issuedOffer } },
    response: { output: { answer: 'Nothing is due today.', trace: { state: 'available', calls: [summaryCall()] } } } }
  const evidence = attemptEvidence(entry, { assertions: [] })
  expect(evidence.toolCalls[0].arguments.relative_period).toBe('today')
  expect(evidence.answer).toBe('Nothing is due today.')
  expect(evidence.issuedOffer.action.prompt).toBe('Help me choose one small step I can take today.')
  expect(evidence.issuedOffer.block.surfaceId).toBe('today')
  expect(JSON.stringify(evidence)).not.toMatch(/revision-private|refresh-private|cursor-private|33333333-3333/u)
})

it('keeps a public surface name in grading facts while it withholds identities', () => {
  const output = { trace: { state: 'available', requestId, responseRequestId: requestId, calls: [summaryCall()] } }
  const evidence = groundingEvidence(output, { evalRequestId: requestId })
  expect(evidence.successfulTools[0].result).toEqual({ surfaceId: 'today', note: 'Start today.' })
  expect(JSON.stringify(evidence)).not.toMatch(/cursor-private|44444444-4444/u)
})

// Producer: orbit-api DescribeFeatureTool FeatureHelpResult, AppSurface in ChatStreamEvent camelCase, frequencies.md.
function featureCall() {
  const call = toolCall('describe_feature', { feature_key: 'frequencies' }, 'Succeeded', 'feature', clientContext)
  return { ...call, resultStatus: 'Succeeded', result: { ...call.result, payload: { key: 'frequencies',
    display_name: 'Habit Frequencies', related_capabilities: ['habits.read', 'habits.write'], related_surfaces: ['today'],
    markdown: 'Frequencies set how often a habit repeats.', answer_scope: 'Use only documented steps.',
    app_surfaces: [{ id: 'today', displayName: 'Today', description: 'Shows the current day.',
      howToSteps: ['Open Today.'], notes: [], relatedCapabilityIds: ['habits.read', 'habits.daily-summary.read'],
      relatedControllerActionKeys: ['HabitsController.GetHabits'] }] } } }
}

// Producer: orbit-api QueryHabitsTool HabitListCard with HabitListCardItem rows.
function habitsCall() {
  const call = toolCall('query_habits', {}, 'Succeeded', 'habits', clientContext)
  return { ...call, resultStatus: 'Succeeded', result: { ...call.result, payload: { scope: 'today', date: today, totalCount: 1,
    items: [{ id: habitId, title: 'Read', emoji: null, depth: 0, isBadHabit: false, status: 'today', parentHabitId: null }] } } }
}

it('keeps the facts that repeat a public surface id while it withholds habit identities', () => {
  const output = { trace: { state: 'available', requestId, responseRequestId: requestId, calls: [featureCall(), habitsCall()] } }
  const evidence = groundingEvidence(output, { evalRequestId: requestId })
  const [feature, habits] = evidence.successfulTools.map((call) => call.result)
  expect(feature).toMatchObject({ related_surfaces: ['today'], related_capabilities: ['habits.read', 'habits.write'],
    app_surfaces: [{ displayName: 'Today', howToSteps: ['Open Today.'] }] })
  expect(feature.app_surfaces[0]).not.toHaveProperty('id')
  expect(habits).toMatchObject({ scope: 'today', items: [{ title: 'Read', status: 'today' }] })
  expect(habits.items[0]).not.toHaveProperty('id')
  expect(JSON.stringify(evidence)).not.toMatch(/44444444-4444/u)
})

function tracedAsk(arguments_, id = 'ask-1') {
  return { id, name: 'ask', arguments: arguments_, resultStatus: 'Succeeded',
    result: { id, name: 'ask', success: true, entityId: null, entityName: null, error: null, payload: null } }
}

function choiceComposition(question, options) {
  return { parts: [{ type: 'block', kind: 'choice', block: {
    blockId: '99999999-0000-4000-8000-000000000001', question, options,
    multiSelect: false, allowFreeText: true, expiresAtUtc: '2031-06-11T00:00:00Z',
  } }] }
}

// Producer: orbit-api ProcessUserChatCommand.ChangePlanAsk.cs DecideRoundAskAsync unwraps AskTool.ExecutionArguments before RecordToolRound.
it('keeps the form, missing_input, question and option labels of an unwrapped ask in arguments and the answer card', () => {
  const askInput = { form: 'choice', missing_input: 'preference',
    question: 'Which days do you take out the trash?',
    options: [
      { id: 'mon-thu', label: 'Monday and Thursday', description: null },
      { id: 'tue-fri', label: 'Tuesday and Friday', description: null },
    ],
    multiSelect: false, allowFreeText: true }
  const composition = choiceComposition(askInput.question, askInput.options.map(({ id, label }) => ({ id, label })))
  const context = { ...clientContext, locale: 'en' }
  const answer = visibleAnswer(composition, context, today, 'UTC')
  const unwrapped = attemptEvidence({ testCase: { vars: { clientContext: context } },
    response: { output: { answer, composition, trace: { state: 'available', calls: [tracedAsk(askInput)] } } } },
  { assertions: [] })
  expect(unwrapped.toolCalls[0].arguments).toEqual({ input: askInput })
  expect(unwrapped.composition).toEqual([{ kind: 'choice', subtype: null }])
  expect(JSON.parse(unwrapped.answer)).toMatchObject({ parts: [{ type: 'block', kind: 'choice', block: {
    title: 'Which days do you take out the trash?',
    options: [{ label: 'Monday and Thursday' }, { label: 'Tuesday and Friday' }],
  } }] })

  const wrappedCall = { ...toolCall('ask', { input: askInput }, 'Succeeded', 'ask-1', context), resultStatus: 'Succeeded' }
  const wrapped = attemptEvidence({ testCase: { vars: { clientContext: context } },
    response: { output: { answer, composition, trace: { state: 'available', calls: [wrappedCall] } } } },
  { assertions: [] })
  expect(wrapped.toolCalls[0].arguments).toEqual({ orbit_read_complete: false, orbit_dismissed_offer_keys: [],
    input: { ...askInput, draft_call_id: null, missing_field: null,
      options: askInput.options.map((option) => ({ ...option, target_ids: null })) } })
  expect(JSON.parse(wrapped.answer)).toEqual(JSON.parse(unwrapped.answer))
})

it('hides about record ids and emails or tokens in option labels on an unwrapped ask', () => {
  offlineCredentials()
  vi.stubEnv('ORBIT_EVAL_TOKEN', 'private-eval-token')
  vi.stubEnv('ORBIT_EVAL_ASTRA_PATH', 'change-plan')
  const context = { ...clientContext, locale: 'en' }
  const aboutAsk = tracedAsk({ form: 'choice', missing_input: 'record_selection',
    question: 'Which Water - 710ml do you mean?', about: [queryId, habitId], several: true, allowFreeText: false }, 'ask-about')
  const secretOptions = [
    { id: 'email', label: 'a@example.invalid', description: null },
    { id: 'token', label: 'Bearer secret-token', description: 'private-eval-token' },
  ]
  const labelAsk = tracedAsk({ form: 'choice', missing_input: 'preference', question: 'Where should reminders go?',
    options: secretOptions, multiSelect: false, allowFreeText: false, cookie: 'private-ask-cookie' }, 'ask-labels')
  const pickListAsk = tracedAsk({ form: 'pickList', missing_input: 'bulk_selection', title: 'Choose habits',
    action: 'create_habits', items: [{ id: 'trash', label: 'Trash day', detail: null,
      arguments: JSON.stringify({ title: 'Trash day', cookie: 'private-item-cookie' }) }] }, 'ask-list')
  const composition = choiceComposition('Where should reminders go?', secretOptions)
  const answer = visibleAnswer(composition, context, today, 'UTC')
  const evidence = attemptEvidence({ testCase: { vars: { clientContext: context } },
    response: { output: { answer, composition, trace: { state: 'available', calls: [aboutAsk, labelAsk, pickListAsk] } } } },
  { assertions: [] })

  expect(evidence.toolCalls[0].arguments).toEqual({ input: { form: 'choice', missing_input: 'record_selection',
    question: 'Which Water - 710ml do you mean?', about: ['[redacted]', '[redacted]'], several: true, allowFreeText: false } })
  expect(evidence.toolCalls[1].arguments).toEqual({ input: { form: 'choice', missing_input: 'preference',
    question: 'Where should reminders go?', options: [
      { id: 'email', label: '[redacted]', description: null },
      { id: 'token', label: 'Bearer [redacted]', description: '[redacted]' },
    ], multiSelect: false, allowFreeText: false } })
  expect(evidence.toolCalls[2].arguments.input.items[0].arguments).toEqual({ title: 'Trash day' })
  expect(JSON.parse(evidence.answer)).toMatchObject({ parts: [{ type: 'block', kind: 'choice', block: {
    title: 'Where should reminders go?',
    options: [{ label: '[redacted]' }, { label: 'Bearer [redacted]', description: '[redacted]' }],
  } }] })
  expect(JSON.stringify(evidence)).not.toMatch(
    /33333333-3333|44444444-4444|a@example\.invalid|secret-token|private-eval-token|offline-refresh|private-ask-cookie|private-item-cookie/u,
  )
})
