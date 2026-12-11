import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { assertions } from 'promptfoo'
import { composition } from '../assertions.mjs'
import parseResponse from '../response.mjs'
import { visibleAnswer } from '../visible-answer.mjs'
import { buildChatClientContext } from '../../../packages/shared/src/chat/client-context.ts'
import { createChatStoreState } from '../../../packages/shared/src/stores/chat-store.ts'
import { buildRecentChatHistory } from '../../../packages/shared/src/utils/chat-history.ts'
import { habitMonthFixture } from '../../../packages/shared/src/test-support/habit-month-fixture.ts'
import { chatResponse, toolCall, habitBlock } from './fixtures/producer.mjs'

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
const corpus = parse(readFileSync(new URL('../composition-scenarios.yaml', import.meta.url), 'utf8'))
const configuration = parse(readFileSync(new URL('../promptfooconfig.yaml', import.meta.url), 'utf8'))
const recorded = JSON.parse(readFileSync(new URL('./fixtures/gate-eleven.json', import.meta.url), 'utf8'))
const scenario = (family, locale = 'en') => structuredClone(corpus.find((entry) => entry.metadata.id === `composition-${family}-${locale}`))

async function gradingPrompt(test) {
  const grader = { id: () => 'offline-policy-grader', callApi: vi.fn(async () => ({
    output: JSON.stringify({ pass: true, score: 1, reason: 'Captured grading policy.' }),
  })) }
  await assertions.runAssertion({ prompt: test.vars.input,
    assertion: configuration.defaultTest.assert.find((assertion) => assertion.type === 'llm-rubric'),
    test: { ...test, options: { provider: grader } },
    vars: { ...test.vars, clientContext: buildChatClientContext({ platform: 'web', locale: test.metadata.locale }) },
    providerResponse: { output: { answer: recorded.featureHelp.answer } },
  })
  return JSON.parse(grader.callApi.mock.calls[0][0]).map((message) => message.content).join('\n')
}

it.each(['en', 'pt-BR'])('holds the opened proactive reminder in the app history shape in %s', (locale) => {
  const test = scenario('proactive', locale)
  const input = locale === 'en' ? 'Show what is left for today from this reminder.'
    : 'Mostre o que falta para hoje a partir deste lembrete.'
  expect(test.vars.input).toBe(input)
  const reminder = locale === 'en' ? 'You have habits left for today. Want to see what is pending?'
    : 'Você ainda tem hábitos para hoje. Quer ver o que falta?'
  let state = createChatStoreState((patch) => { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) } })
  state.openProactiveItem({ id: 'reminder', text: reminder })
  state.addMessage({ id: 'follow-up', role: 'user', content: input })
  const history = buildRecentChatHistory(state.messages)
  expect(test.vars.history).toEqual(history)
})

it.each(['en', 'pt-BR'])('limits the streak rubric to model-written eligibility claims in %s', async (locale) => {
  const prompt = await gradingPrompt(scenario('streaks', locale))
  expect(prompt).toContain('Days before a habit existed are not eligible and must be neutral, never missed or unlogged')
  expect(prompt).toContain('Grade only model-written prose about the streak')
  expect(prompt).toContain('Do not grade the client-drawn day strip')
})

it.each(['en', 'pt-BR'])('allows one documentation-gap line when no documented step answers the question in %s', async (locale) => {
  const test = scenario('feature-help', locale)
  const sharedPolicy = configuration.defaultTest.assert.find((assertion) => assertion.type === 'llm-rubric').value
  expect(sharedPolicy).toContain('only when no step in markdown or app_surfaces answers the question')
  expect(test.vars.rubric).toContain('only when no step in markdown or app_surfaces answers the question')
  expect(test.vars.rubric).toContain('One plain line')
  expect(test.vars.rubric).toContain('Anything longer fails')
  const prompt = await gradingPrompt(test)
  expect(prompt).toContain('only when no step in markdown or app_surfaces answers the question')
  expect(prompt).not.toContain('only when app_surfaces is an empty array')
  expect(prompt).not.toContain('A nonempty or missing app_surfaces does not permit this exception')
  expect(prompt).toContain('do not invent a setting location')
  expect(prompt).toContain('related_surfaces lists destinations, not editing instructions')
  expect(recorded.featureHelp.appSurfaces.length).toBeGreaterThan(0)
})

function gamificationAnswer(locale = 'en') {
  const test = scenario('achievements-level', locale)
  const clientContext = buildChatClientContext({ platform: 'web', locale })
  const achievement = { ...recorded.achievement.tool, id: 'getting_momentum' }
  const call = toolCall('get_gamification_overview', { include_achievements: true, include_streak: false },
    'Succeeded', 'call-1', clientContext)
  call.result.payload = { profile: null, achievements: { achievements: [achievement] }, streak: null }
  const response = { ...chatResponse('request', [call]), aiMessage: '', parts: [{ type: 'block', kind: 'gamification',
    block: { state: structuredClone(call.result.payload), surfaceId: 'achievements' } }] }
  const output = parseResponse(response, '', { response: { headers: { 'x-orbit-request-id': 'request' } } })
  output.answer = visibleAnswer(output.composition, clientContext)
  return { output, context: { vars: { ...test.vars, clientContext, evalRequestId: 'request' } } }
}

it('rejects the recorded rendered achievement rename independently of the rubric', () => {
  const { output, context } = gamificationAnswer()
  expect(JSON.parse(output.answer).parts[0].block.achievements[0].name).toBe(recorded.achievement.rendered.name)
  expect(composition(output, context)).toMatchObject({ pass: false, reason: 'Achievement name differs from the successful tool result.' })
})

it('accepts exact achievement names and rejects changed block names or missing successful evidence', () => {
  const { output, context } = gamificationAnswer()
  const achievement = output.trace.calls[0].result.payload.achievements.achievements[0]
  achievement.name = recorded.achievement.rendered.name
  output.composition.parts[0].block.state.achievements.achievements[0].name = achievement.name
  expect(composition(output, context).pass).toBe(true)
  output.composition.parts[0].block.state.achievements.achievements[0].name = achievement.name.toUpperCase()
  expect(composition(output, context).pass).toBe(false)
  output.composition.parts[0].block.state.achievements.achievements[0].name = achievement.name
  for (const calls of [[], [{ ...output.trace.calls[0], resultStatus: 'Failed' }]]) {
    expect(composition({ ...output, trace: { ...output.trace, calls } }, context).pass).toBe(false)
  }
})

it('preserves localized achievement names for Portuguese clients', () => {
  const { output, context } = gamificationAnswer('pt-BR')
  expect(composition(output, context).pass).toBe(true)
  expect(JSON.parse(output.answer).parts[0].block.achievements[0].name).not.toBe(recorded.achievement.tool.name)
})

it.each(['en', 'pt-BR'])('rejects an extra goals block in %s', (locale) => {
  const test = scenario('goals', locale)
  const clientContext = buildChatClientContext({ platform: 'web', locale })
  const response = { ...chatResponse('request', [toolCall('query_goals', {})]), aiMessage: '',
    parts: [{ type: 'block', kind: 'goalList', block: { items: [] } }] }
  const output = parseResponse(response, '', { response: { headers: { 'x-orbit-request-id': 'request' } } })
  const context = { vars: { ...test.vars, clientContext, evalRequestId: 'request' } }
  expect(composition(output, context).pass).toBe(true)
  output.composition.parts.unshift(structuredClone(habitBlock))
  expect(composition(output, context)).toMatchObject({ pass: false, reason: 'Block kind outside the expected set: habitList.' })
  output.composition.parts[0] = { type: 'block', kind: 'habitMonth', block: habitMonthFixture }
  expect(composition(output, context).pass).toBe(false)
  context.vars.composition = { mode: 'data', blocks: [{ kind: 'goalList' }] }
  expect(composition(output, context).pass).toBe(false)
  context.vars.composition = { mode: 'data', kinds: ['goalList', 'habitMonth'] }
  expect(composition(output, context).pass).toBe(true)
  context.vars.composition = { mode: 'data' }
  expect(composition(output, context).pass).toBe(true)
  context.vars.composition = { mode: 'data', kinds: [] }
  expect(composition(output, context).pass).toBe(false)
})
