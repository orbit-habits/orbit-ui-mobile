import { afterEach, describe, expect, it, vi } from 'vitest'
import { structural } from '../assertions.mjs'
import { beforeEach } from '../hooks.mjs'
import parseResponse from '../response.mjs'
import { offlineCredentials, refreshResponse } from './fixtures/credentials.mjs'
import { chatResponse, toolCall } from './fixtures/producer.mjs'

const requestId = 'independently-owned-request'
const assertionContext = { vars: { evalRequestId: requestId }, test: { vars: {} } }
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

const decode = (response, status = 200, headerId = requestId) => {
  const parsed = parseResponse(response, '', { response: { status, headers: { 'x-orbit-request-id': headerId } } })
  return parsed.output ?? parsed
}

describe('source-derived trace', () => {
  it('uses the real trace for structure', async () => {
    const output = decode(chatResponse(requestId, [toolCall('query_habits', { date: 'today' })]))
    expect(output.trace.state).toBe('available')
    expect(output.trace.timing).toEqual(chatResponse(requestId).evalTrace.timing)
    expect(await structural(output, assertionContext)).toMatchObject({ pass: true })
  })

  it.each([
    ['missing trace', (response) => { delete response.evalTrace }],
    ['wrong enclosing field', (response) => { response.trace = response.evalTrace; delete response.evalTrace }],
    ['wrong request', (response) => { response.evalTrace.traceId = 'other-request' }],
    ['matching returned identities from another request', (response) => { response.evalTrace.traceId = 'other-request' }, 'other-request'],
    ['withheld arguments', (response) => { response.evalTrace.toolCalls[0].arguments = '[redacted]' }],
    ['withheld result', (response) => { response.evalTrace.toolCalls[0].result = null }],
    ['unknown status', (response) => { response.evalTrace.toolCalls[0].status = 'ok' }],
  ])('cannot approve %s', async (_, mutate, headerId) => {
    const response = chatResponse(requestId, [toolCall('query_habits', { date: 'today' })])
    mutate(response)
    expect((await structural(decode(response, 200, headerId), assertionContext)).pass).toBe(false)
  })

  it('requires the independently sent identity', async () => {
    const output = decode(chatResponse(requestId, []))
    expect((await structural(output, { vars: {}, test: { vars: {} } })).pass).toBe(false)
  })

  it('rejects a skipped assertion envelope instead of silently approving it', async () => {
    const output = { answer: 'Water is ready.', trace: {
      state: 'skipped', requestId, responseRequestId: requestId, reason: 'Unavailable', calls: [],
    } }
    expect((await structural(output, assertionContext)).pass).toBe(false)
  })

  it('accepts genuinely empty tool evidence and binds expected refusals', async () => {
    const noTools = { vars: { evalRequestId: requestId, expectations: { allowed: [] } }, test: { vars: {} } }
    expect((await structural(decode(chatResponse(requestId)), noTools)).pass).toBe(true)
    const refusal = { error: 'Daily AI message limit reached.', errorCode: 'PAY_GATE' }
    const refusalContext = { ...noTools, vars: { ...noTools.vars, expectedHttpStatus: 403 } }
    expect((await structural(decode(refusal, 403), refusalContext)).pass).toBe(true)
    expect((await structural(decode(refusal, 403), noTools)).pass).toBe(false)
    expect((await structural(decode(refusal, 403, 'other-request'), refusalContext)).pass).toBe(false)
  })

  it.each([200, 403])('rejects invalid final responses without logging a raw trace: %s', (status) => {
    const response = chatResponse(requestId, [toolCall('query_habits', { date: 'PRIVATE_TRACE_SENTINEL' })])
    response.aiMessage = null
    if (status === 403) Object.assign(response, { error: 'PRIVATE_TRACE_SENTINEL', errorCode: 'NO_PERMISSION' })
    const logs = []
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => { logs.push(String(chunk)); return true })
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => { logs.push(String(chunk)); return true })
    let output
    try { output = decode(response, status) } finally {
      stdout.mockRestore()
      stderr.mockRestore()
    }
    expect(logs.join('')).not.toContain('PRIVATE_TRACE_SENTINEL')
    expect(output).toMatchObject({ error: status === 403
      ? 'Astra returned an unexpected refusal.' : 'Astra did not return a nonempty aiMessage final answer.' })
  })

  it('generates a fresh request identity after each reset', async () => {
    offlineCredentials()
    vi.stubGlobal('fetch', async (url) => new URL(url).pathname === '/health'
      ? Response.json({ status: 'Healthy', commit: null, checks: [] }) : refreshResponse())
    const test = { metadata: { id: 'offline' }, vars: { credentialKey: 'ORBIT_EVAL_TOKEN' } }
    const first = (await beforeEach({ test })).test.vars.evalRequestId
    const second = (await beforeEach({ test })).test.vars.evalRequestId
    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    expect(second).not.toBe(first)
  })
})

vi.mock('../fixtures/reset.mjs', async (importOriginal) => ({ ...await importOriginal(), resetFixture: vi.fn() }))
