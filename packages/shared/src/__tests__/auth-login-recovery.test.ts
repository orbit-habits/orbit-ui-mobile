import { describe, expect, it } from 'vitest'
import { formatLoginCountdown, loginCodeLine, readLoginCodeBlock, recordLoginFailure, resolveAuthLoginErrorKey } from '../utils/auth-login'
import { authLocales, authTranslator } from './auth-screen-fixtures'

describe('login recovery rules', () => {
  it('does not move an observed deadline when the server refuses again partway through the lock', () => {
    const previous = { count: 3, expiresAt: 900_000 }
    const repeated = recordLoginFailure('auth.errors.tooManyAttempts', previous, 840_000)
    expect(repeated.attempts.expiresAt).toBe(previous.expiresAt)
    expect(repeated.failure).toBe('locked')
  })
  it('does not invent a deadline after a reload or rearm an elapsed observed window', () => {
    expect(recordLoginFailure('auth.errors.tooManyAttempts', undefined, 840_000).attempts.expiresAt).toBe(0)
    const previous = { count: 3, expiresAt: 900_000 }
    expect(recordLoginFailure('auth.errors.tooManyAttempts', previous, 900_001).attempts.expiresAt).toBe(900_000)
  })
  it('counts confirmed wrong codes through the third attempt and expires the attempt window', () => {
    const first = recordLoginFailure('auth.errors.invalidCode', undefined, 100)
    const second = recordLoginFailure('auth.errors.invalidCode', first.attempts, 200)
    const third = recordLoginFailure('auth.errors.invalidCode', second.attempts, 300)
    expect(first.failure).toBe('wrong')
    expect(second.failure).toBe('wrong')
    expect(third).toEqual({ failure: 'locked', attempts: { count: 3, expiresAt: 900300 } })
    expect(recordLoginFailure('auth.errors.invalidCode', third.attempts, 900301).failure).toBe('wrong')
  })
  it('only counts wrong-code failures and honors a lock reported by the server', () => {
    const first = recordLoginFailure('auth.errors.invalidCode', undefined, 100)
    expect(recordLoginFailure('auth.errors.unknownError', first.attempts, 200).attempts).toEqual(first.attempts)
    expect(recordLoginFailure('auth.errors.codeExpired', first.attempts, 200).failure).toBe('expired')
    expect(recordLoginFailure('auth.errors.tooManyAttempts', undefined, 200).failure).toBe('locked')
  })
  it('lets the API end a code after its third wrong try, with no wait of its own', () => {
    expect(recordLoginFailure('auth.errors.invalidCode', undefined, 100, { attemptsLeft: 2 })).toEqual({ failure: 'wrong', attempts: { count: 0, expiresAt: 0 } })
    expect(recordLoginFailure('auth.errors.invalidCode', { count: 2, expiresAt: 900_000 }, 300, { attemptsLeft: 1 }).failure).toBe('wrong')
    expect(recordLoginFailure('auth.errors.invalidCode', { count: 2, expiresAt: 900_000 }, 300, { attemptsLeft: 0 }).failure).toBe('spent')
    expect(recordLoginFailure('auth.errors.codeExpired', undefined, 300, { attemptsLeft: 0 }).failure).toBe('spent')
    expect(recordLoginFailure('auth.errors.codeExpired', undefined, 300).failure).toBe('expired')
  })
  it('waits for the time that the API names after too many wrong codes in the hour', () => {
    expect(recordLoginFailure('auth.errors.tooManyAttempts', undefined, 1_000, { retryAfterSeconds: 2_340 }))
      .toEqual({ failure: 'blocked', attempts: { count: 3, expiresAt: 2_341_000, blocked: true } })
    const refusal = { status: 400, body: { error: 'Too many wrong codes. Wait 39 min.', errorCode: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 2_340 } }
    expect(readLoginCodeBlock(refusal, 1_000)).toEqual({ count: 3, expiresAt: 2_341_000, blocked: true })
    expect(readLoginCodeBlock({ status: 400, body: { errorCode: 'TOO_MANY_ATTEMPTS' } }, 1_000)).toBeNull()
    expect(readLoginCodeBlock({ status: 400, body: { errorCode: 'CODE_REQUEST_COOLDOWN', retryAfterSeconds: 30 } }, 1_000)).toBeNull()
  })
  it.each(authLocales)('names only the ways in that the device offers while the address waits, in %s', (locale) => {
    const t = authTranslator(locale)
    const line = (google: boolean, apple: boolean) => loginCodeLine(t, { waiting: true, codeFailure: 'blocked', lockCountdown: 2_340, email: 'person@example.com', otherWays: { google, apple } })
    expect(line(true, true)).toContain('Google')
    expect(line(true, true)).toContain('Apple')
    expect(line(true, false)).not.toContain('Apple')
    expect(line(false, true)).not.toContain('Google')
    expect(line(false, false)).not.toMatch(/Google|Apple/)
    for (const google of [true, false]) for (const apple of [true, false]) expect(line(google, apple)).toContain('39:00')
    expect(loginCodeLine(t, { waiting: false, codeFailure: 'spent', lockCountdown: 0, email: 'person@example.com' })).toContain('3')
  })
  it.each([400, 404, 500, 501, 502, 503, 504])('uses one send failure for HTTP %s without account disclosure', (status) => {
    expect(resolveAuthLoginErrorKey({ source: 'send', status })).toBe('auth.errors.sendFailed')
    expect(resolveAuthLoginErrorKey({ source: 'google', status })).toBe('auth.errors.googleError')
  })
  it('asks the person to wait after a full limit of the send step, without account disclosure', () => {
    expect(resolveAuthLoginErrorKey({ source: 'send', status: 429 })).toBe('auth.errors.rateLimited')
    expect(resolveAuthLoginErrorKey({ source: 'google', status: 429 })).toBe('auth.errors.googleError')
  })
  it.each([[0, '0:00'], [60, '1:00'], [42, '0:42'], [900, '15:00']])('formats %s seconds as %s', (seconds, expected) => {
    expect(formatLoginCountdown(seconds as number)).toBe(expected)
  })
  it.each(authLocales)('ships truthful recovery copy in %s', (locale) => {
    const t = authTranslator(locale)
    expect(t('auth.errors.tooManyAttempts')).toContain('3')
    expect(t('auth.errors.tooManyAttempts')).toContain('15')
    expect(t('auth.errors.codeExpired')).toContain('5')
    expect(t('auth.codeSent')).not.toBe(t('auth.codeResent'))
    expect(() => t('auth.errors.emailNotFound')).toThrow('Missing translation')
    expect(t('auth.errors.rateLimited')).not.toBe(t('auth.errors.sendFailed'))
  })
})
