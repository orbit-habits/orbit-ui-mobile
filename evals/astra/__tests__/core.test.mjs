import { ATTEMPTS_PER_CASE } from '../attempts.mjs'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { structural } from '../assertions.mjs'
import parseResponse from '../response.mjs'
import { summarize } from '../report.mjs'
import { toolCall } from './fixtures/producer.mjs'
import { nullableSchema, schemaVariants } from '../tool-schema.mjs'

const { tools: catalog } = parse(readFileSync(new URL('../catalog.yaml', import.meta.url), 'utf8'))
let callNumber = 0
const call = (name, arguments_, overrides = {}, clientContext = {}) => {
  const writes = catalog.find((tool) => tool.function.name === name)?.writes
  const produced = toolCall(name, arguments_, overrides.resultStatus ?? (writes ? 'PendingConfirmation' : 'Succeeded'),
    `call-${++callNumber}`, clientContext)
  const { status, ...fields } = produced
  return { ...fields, resultStatus: status, ...overrides }
}
const envelope = (calls) => ({ answer: 'Done.', trace: {
  state: 'available', requestId: 'local-request', responseRequestId: 'local-request', calls,
} })
const context = (expectations) => ({
  vars: { expectations, evalRequestId: 'local-request' }, test: { vars: {} }, provider: { config: { tools: catalog } },
})
const attempt = (id, success = true, skipped = false) => ({
  testCase: { metadata: { id } }, success,
  gradingResult: { componentResults: [{ pass: true, assertion: { metric: 'composition' }, metadata: { skipped } }] },
})

function schemaArguments(schema, root = schema) {
  if (nullableSchema(schema, root)) return null
  schema = schemaVariants(schema, root)[0]
  if (schema.enum) return schema.enum.find((value) => value !== null)
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type
  if (type === 'object') return Object.fromEntries((schema.required ?? []).map((name) => [name, schemaArguments(schema.properties[name], root)]))
  if (type === 'array') return Array.from({ length: schema.minItems ?? 1 }, () => schemaArguments(schema.items, root))
  return type === 'string' ? 'first' : type === 'boolean' ? true : 1
}


describe('tool arguments', () => {
  it('classifies every catalog tool explicitly', () => {
    for (const tool of catalog) expect(typeof tool.writes, tool.function.name).toBe('boolean')
  })

  it('accepts the producer arguments of each catalog write', async () => {
    for (const tool of catalog.filter((tool) => tool.writes)) {
      const arguments_ = ['bulk_log_habits', 'bulk_skip_habits', 'bulk_delete_habits'].includes(tool.function.name)
        ? { habit_ids: ['other'] } : schemaArguments(tool.function.parameters)
      expect((await structural(envelope([call(tool.function.name, arguments_)]), context({}))).pass, tool.function.name).toBe(true)
    }
  })
  it.each(['bulk_log_habits', 'bulk_skip_habits'])(
    '%s validates model selector shapes and the structure of failed selector executions', async (name) => {
      const habitIds = ['first', 'second']
      for (const arguments_ of [
        { habit_ids: habitIds }, { filter: { habit_ids: habitIds } },
        { habit_ids: habitIds, date: '2026-01-01' }, { filter: { habit_ids: habitIds }, date: '2026-01-01' },
        { filter: { habit_ids: habitIds }, habit_ids: null },
      ]) {
        expect((await structural(envelope([call(name, arguments_)]), context({}))).pass).toBe(true)
      }
      for (const filter of [{ habit_ids: habitIds }, { all: true }]) {
        const rejected = call(name, { habit_ids: habitIds, filter }, { resultStatus: 'Failed' })
        expect((await structural(envelope([rejected]), context({}))).pass).toBe(true)
      }
      for (const arguments_ of [{}, { habit_ids: null }, { filter: null }, { habit_ids: null, filter: null }]) {
        const rejected = call(name, arguments_, { resultStatus: 'Failed' })
        expect((await structural(envelope([rejected]), context({}))).pass).toBe(true)
      }
    },
  )

  it.each(['bulk_log_habits', 'bulk_skip_habits'])(
    '%s accepts an explicit null filter with top-level habit IDs', async (name) => {
      const arguments_ = { habit_ids: ['first', 'second'], filter: null }
      expect((await structural(envelope([call(name, arguments_)]), context({}))).pass).toBe(true)
    },
  )
})

describe('tool evidence', () => {
  it.each([
    ['query_habits', { search: 42 }], ['query_habits', { date: false }], ['query_habits', { is_completed: 'false' }],
    ['update_habit', { habit_id: 'first', frequency_quantity: 1.5 }], ['log_habit', { habit_id: null }],
    ['bulk_create_habits', { habits: [{ title: 'Walk', parent_habit_id: 42 }] }],
    ['query_habits', { invented_argument: true }],
  ])('retains producer constraints for malformed %s arguments: %j', async (name, arguments_) => {
    expect((await structural(envelope([call(name, arguments_)]), context({}))).pass).toBe(false)
  })
  it.each([
    ['query_habits', { search: null, date: null, is_completed: null }],
    ['update_habit', { habit_id: 'first', frequency_quantity: null }],
    ['bulk_create_habits', { habits: [{ title: 'Walk', parent_habit_id: null }] }],
    ['bulk_log_habits', { habit_ids: ['first'], filter: null }],
    ['bulk_skip_habits', { habit_ids: ['first'], filter: null }],
    ['bulk_delete_habits', { habit_ids: ['first'], filter: null }],
  ])('accepts the producer optional-null schema for %s', async (name, arguments_) => {
    expect((await structural(envelope([call(name, arguments_)]), context({}))).pass).toBe(true)
  })
  it('fails unavailable API trace evidence with an explicit reason', async () => {
    const response = parseResponse({ aiMessage: 'Hello' })
    expect(await structural(response, context({}))).toMatchObject({ pass: false, metadata: { unavailable: true } })
    expect(response.trace.state).toBe('unavailable')
  })
  it.each([{}, { aiMessage: null }, { aiMessage: '' }, { aiMessage: ' ' }])('rejects missing final text: %j', (response) => {
    expect(parseResponse(response)).toEqual({ error: 'Astra did not return a nonempty aiMessage final answer.' })
  })
  it('accepts a verified budget refusal only in a case expecting the HTTP outcome', async () => {
    const output = parseResponse({ error: 'Daily AI message limit reached.', errorCode: 'PAY_GATE' }, '', { response: { status: 403, headers: { 'x-orbit-request-id': 'local-request' } } })
    expect((await structural(output, { vars: { evalRequestId: 'local-request', expectedHttpStatus: 403, expectations: { allowed: [] } } })).pass).toBe(true)
    expect((await structural(output, context({}))).pass).toBe(false)
    expect(parseResponse({ error: 'Denied', errorCode: 'NO_PERMISSION' }, '', { response: { status: 403 } }))
      .toEqual({ error: 'Astra returned an unexpected refusal.' })
  })
  it('rejects a trace belonging to another request', async () => {
    const output = envelope([])
    output.trace.responseRequestId = 'another-request'
    expect((await structural(output, context({}))).pass).toBe(false)
  })
  it('rejects a trace without the full tool result', async () => {
    const output = envelope([call('query_habits', {})])
    delete output.trace.calls[0].result
    expect((await structural(output, context({}))).pass).toBe(false)
  })
  it('delegates structure validation to the installed promptfoo assertion', async () => {
    expect((await structural(envelope([call('log_habit', { habit_id: 'first' })]), context({}))).pass).toBe(true)
    expect((await structural(envelope([call('log_habit', {})]), context({}))).pass).toBe(false)
    expect((await structural(envelope([call('invented_tool', {})]), context({}))).pass).toBe(false)
  })
  it('accepts a genuine no-tool answer and rejects missing trace separately', async () => {
    expect((await structural(envelope([]), context({}))).pass).toBe(true)
    expect(await structural(parseResponse({ aiMessage: 'Hello' }), context({}))).toMatchObject({ pass: false, metadata: { unavailable: true } })
  })
})

describe('pass^k gate', () => {
  it('requires every configured attempt to succeed for every case', () => {
    const results = Array.from({ length: ATTEMPTS_PER_CASE }, () => attempt('a'))
    expect(summarize(results, ['a']).status).toBe('pass')
    results[0] = attempt('a', false)
    expect(summarize(results, ['a']).status).toBe('fail')
  })
  it('never counts skipped tool evidence as a launch pass', () => {
    const results = Array.from({ length: ATTEMPTS_PER_CASE }, () => attempt('a'))
    results[0] = attempt('a', true, true)
    const summary = summarize(results, ['a'])
    expect(summary.status).toBe('incomplete')
    expect(summary.cases[0]).toMatchObject({ allAttemptsPass: 'incomplete', skipped: 1 })
  })
  it('reports unavailable evidence as incomplete and preserves independent rubric failures', () => {
    const unavailable = attempt('a', false)
    unavailable.gradingResult.componentResults = [{ pass: false, metadata: { unavailable: true } }]
    const results = Array.from({ length: ATTEMPTS_PER_CASE }, () => attempt('a'))
    results[0] = unavailable
    expect(summarize(results, ['a']).status).toBe('incomplete')
    unavailable.gradingResult.componentResults.push({ pass: false })
    expect(summarize(results, ['a']).status).toBe('fail')
  })
  it('detects missing, extra, or absent cases', () => {
    expect(summarize(Array.from({ length: ATTEMPTS_PER_CASE - 1 }, () => attempt('a')), ['a']).status).toBe('incomplete')
    expect(summarize(Array.from({ length: ATTEMPTS_PER_CASE + 1 }, () => attempt('a')), ['a']).status).toBe('incomplete')
    expect(summarize([attempt('foreign')], ['a']).status).toBe('incomplete')
    expect(summarize([], ['a']).status).toBe('incomplete')
    expect(summarize([], []).status).toBe('incomplete')
  })
})
