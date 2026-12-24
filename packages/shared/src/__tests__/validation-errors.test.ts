import { describe, expect, it } from 'vitest'
import { createApiClientError, extractBackendErrorCode, extractBackendFieldErrors, extractBackendErrorDetails, getBackendFieldError, getFriendlyErrorMessage } from '../utils/error-utils'
import { verificationValidationResponses } from '../test-support/validation-fixtures'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

describe('validation response parsing', () => {

  it('reads validation codes through the auth body wrapper', () => {
    expect(extractBackendErrorCode({ body: verificationValidationResponses.en })).toBe('ExactLengthValidator')
    expect(extractBackendFieldErrors({ body: verificationValidationResponses.en })).toEqual(verificationValidationResponses.en.errors)
  })

  it('keeps legacy validation messages without inventing codes', () => {
    const error = createApiClientError(400, { errors: { Email: ['Invalid email', 'Another failure'] } }, 'Fallback')
    expect(error.fieldErrors).toEqual({ Email: ['Invalid email', 'Another failure'] })
    expect(error.code).toBeUndefined()
    expect(error.message).toBe('Invalid email')
    expect(getBackendFieldError({ body: { errors: { Email: ['Invalid email', 'Another failure'] } } }, 'Email')).toBe('Invalid email\nAnother failure')
  })
  it('preserves dynamic server copy instead of a client translation', () => {
    const error = createApiClientError(400, verificationValidationResponses.en, 'Fallback')
    expect(getFriendlyErrorMessage(error, () => 'Wrong replacement', 'fallback', 'auth')).toBe(verificationValidationResponses.en.errors.Code.join('\n'))
  })

  it('retains multiple fields and leaves unknown codes intact', () => {
    const payload = { errors: { Title: ['First', 'Second'], Code: ['Third'] }, errorDetails: { Title: [{ code: 'UNKNOWN_CODE', message: 'First' }, { code: 'NotEmptyValidator', message: 'Second' }], Code: [{ code: 'VALIDATION_VERIFICATION_CODE_FORMAT', message: 'Third' }] } }
    const error = createApiClientError(400, payload, 'Fallback')
    expect(Object.keys(extractBackendErrorDetails(error) ?? {})).toEqual(['Title', 'Code'])
    expect(extractBackendErrorDetails(error)).toEqual(payload.errorDetails)
    expect(error.code).toBe('UNKNOWN_CODE')
    expect(getBackendFieldError(error, 'code')).toBe('Third')
    expect(getBackendFieldError(error, 'Email')).toBeUndefined()
  })

})

it('keeps every field and failure in order on the general validation path', () => {
  const error = createApiClientError(400, { errors: { Description: ['First description failure', 'Second description failure'], Emoji: ['Server emoji failure'] } }, 'Fallback')
  expect(getFriendlyErrorMessage(error, () => 'Wrong replacement', 'fallback', 'habit')).toBe('First description failure\nSecond description failure\nServer emoji failure')
})
