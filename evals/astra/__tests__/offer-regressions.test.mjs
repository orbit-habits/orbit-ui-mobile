import { expect, it } from 'vitest'
import { structural } from '../assertions.mjs'
import parseResponse from '../response.mjs'

it.each(['AI_EMPTY_RESPONSE', null])('retains an unexpected HTTP 400 diagnostic with code %s without accepting it', async (errorCode) => {
  const response = parseResponse({ error: 'Unable to compose an answer.', errorCode }, '', {
    response: { status: 400, headers: { 'x-orbit-request-id': 'diagnostic-request' } },
  })
  expect(response).toMatchObject({ error: 'Astra returned an unexpected refusal.', output: { httpStatus: 400,
    httpError: { status: 400, error: 'Unable to compose an answer.', errorCode, responseRequestId: 'diagnostic-request' } } })
  expect(response).not.toHaveProperty('composition')
  expect((await structural(response.output, { vars: { evalRequestId: 'diagnostic-request' } })).pass).toBe(false)
})

