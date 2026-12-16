import { describe, expect, it } from 'vitest'
import { ApiClientError } from '../utils/error-utils'
import { isExpectedApiClientError } from '../utils/expected-api-error'

function otherCopyError(status: unknown, code?: string) {
  return { name: 'ApiClientError', status, code }
}

describe('isExpectedApiClientError', () => {
  it.each([502, 503, 504, 520, 521, 522, 523, 524])('expects gateway status %i', (status) => {
    expect(isExpectedApiClientError(new ApiClientError(status, 'gateway'))).toBe(true)
    expect(isExpectedApiClientError(otherCopyError(status))).toBe(true)
  })

  it.each(['AI_UNAVAILABLE', 'CONCURRENT_UPDATE_CONFLICT'])('expects the code %s', (code) => {
    expect(isExpectedApiClientError(new ApiClientError(409, 'expected', { code }))).toBe(true)
    expect(isExpectedApiClientError(otherCopyError(409, code))).toBe(true)
  })

  it.each([
    new ApiClientError(500, 'boom'),
    new ApiClientError(400, 'bad', { code: 'VALIDATION_ERROR' }),
    otherCopyError(500),
    otherCopyError('502'),
    new Error('Failed with status 502'),
    Object.assign(new Error('other client'), { status: 502 }),
    'ApiClientError',
    null,
    undefined,
  ])('does not expect %o', (error) => {
    expect(isExpectedApiClientError(error)).toBe(false)
  })
})
