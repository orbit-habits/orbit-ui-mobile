import { extractBackendErrorCode } from './error-utils'
import { isValidEmail } from './email'
import type { AuthCallbackState } from './auth-callback-failure'

export const VERIFICATION_CODE_LENGTH = 6

const DISPOSABLE_EMAIL_CODE = 'DISPOSABLE_EMAIL'
const DISPOSABLE_EMAIL_KEY = 'auth.errors.disposableEmail'

export const AUTH_BACKEND_ERROR_CODE_MAP: Record<string, string> = {
  RATE_LIMITED: 'auth.errors.sendFailed',
  CODE_REQUEST_COOLDOWN: 'auth.errors.sendFailed',
  CODE_EXPIRED: 'auth.errors.codeExpired',
  TOO_MANY_ATTEMPTS: 'auth.errors.tooManyAttempts',
  INVALID_VERIFICATION_CODE: 'auth.errors.invalidCode',
  INVALID_EMAIL: 'auth.errors.invalidEmail',
  VALIDATION_VERIFICATION_CODE_FORMAT: 'auth.errors.codeFormat',
  [DISPOSABLE_EMAIL_CODE]: DISPOSABLE_EMAIL_KEY,
}

export const AUTH_BACKEND_ERROR_MAP: Record<string, string> = {
  'Please wait before requesting a new code': 'auth.errors.sendFailed',
  'Verification code expired or not found': 'auth.errors.codeExpired',
  'Too many attempts. Please request a new code': 'auth.errors.tooManyAttempts',
  'Too many attempts. Try again in 15 minutes': 'auth.errors.tooManyAttempts',
  'Invalid verification code': 'auth.errors.invalidCode',
  'Invalid email format': 'auth.errors.invalidEmail',
}

export function getAuthLoginErrorKey(error: string): string | undefined {
  return AUTH_BACKEND_ERROR_MAP[error]
}

export function getAuthLoginErrorKeyByCode(errorCode: string): string | undefined {
  return AUTH_BACKEND_ERROR_CODE_MAP[errorCode]
}

export interface AuthLoginErrorInput {
  /** HTTP status when known (from ApiClientError.status or Response.status). */
  status?: number
  /** Parsed backend `error` string from the JSON body, when present. */
  backendMessage?: string
  /** Raw caught value, used only to detect network / TypeError. */
  raw?: unknown
  /** Discriminator: when set to 'google', unknown errors map to googleError. */
  source?: 'google' | 'magic-code' | 'send'
}

function extractFromRecord(obj: Record<string, unknown>): string | undefined {
  if (typeof obj.error === 'string') return obj.error
  if (typeof obj.message === 'string' && obj.message.length > 0) {
    if (/^Request failed:\s*\d+/.test(obj.message)) return undefined
    return obj.message
  }
  const errors = obj.errors
  if (errors && typeof errors === 'object') {
    const first = Object.values(errors as Record<string, unknown>)[0]
    if (Array.isArray(first) && first.length > 0 && typeof first[0] === 'string') {
      return first[0]
    }
  }
  return undefined
}

/**
 * Pulls a backend error string from an arbitrary caught value without ever
 * returning transport-level fallback messages.
 */
export function extractAuthBackendMessage(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined
  const obj = err as Record<string, unknown>

  const data = obj.data
  if (data && typeof data === 'object') {
    const fromData = extractFromRecord(data as Record<string, unknown>)
    if (fromData) return fromData
    const nested = (data as Record<string, unknown>).data
    if (nested && typeof nested === 'object') {
      const fromNested = extractFromRecord(nested as Record<string, unknown>)
      if (fromNested) return fromNested
    }
  }

  const body = obj.body
  if (body && typeof body === 'object') {
    const fromBody = extractFromRecord(body as Record<string, unknown>)
    if (fromBody) return fromBody
  }

  return extractFromRecord(obj)
}

/**
 * Map any login failure to a friendly i18n key under `auth.errors.*`.
 * Never returns the raw backend string.
 */
export function resolveAuthLoginErrorKey(input: AuthLoginErrorInput): string {
  const errorCode = extractBackendErrorCode(input.raw)
  if (errorCode === DISPOSABLE_EMAIL_CODE) return DISPOSABLE_EMAIL_KEY
  if (input.source === 'send') return 'auth.errors.sendFailed'
  if (input.source === 'google') return 'auth.errors.googleError'
  if (errorCode) {
    const mappedByCode = AUTH_BACKEND_ERROR_CODE_MAP[errorCode]
    if (mappedByCode) return mappedByCode
  }

  if (input.backendMessage) {
    const mapped = AUTH_BACKEND_ERROR_MAP[input.backendMessage]
    if (mapped) return mapped
  }

  switch (input.status) {
    case 400:
    case 422:
      return 'auth.errors.invalidRequest'
    case 401:
      return 'auth.errors.unauthorized'
    case 403:
      return 'auth.errors.forbidden'
    case 404:
      return 'auth.errors.unknownError'
    case 409:
      return 'auth.errors.conflict'
    case 429:
      return 'auth.errors.sendFailed'
    case 500:
    case 502:
    case 503:
    case 504:
      return 'auth.errors.unknownError'
    default:
      break
  }

  return 'auth.errors.unknownError'
}

export type LoginCodeFailure = 'wrong' | 'expired' | 'locked' | null

export interface LoginAttempts {
  count: number
  expiresAt: number
}

export type LoginEmailSubmission =
  | { status: 'invalid' }
  | { status: 'ready' }
  | { status: 'locked'; remainingSeconds: number }

export function deriveLoginEmailSubmission(
  email: string,
  attempts: ReadonlyMap<string, LoginAttempts>,
  now: number,
): LoginEmailSubmission {
  if (!isValidEmail(email)) return { status: 'invalid' }
  const locked = attempts.get(email.trim().toLowerCase())
  if (locked && locked.count >= 3 && locked.expiresAt > now) {
    return { status: 'locked', remainingSeconds: Math.ceil((locked.expiresAt - now) / 1000) }
  }
  return { status: 'ready' }
}

export function recordLoginFailure(
  key: string,
  previous: LoginAttempts | undefined,
  now: number,
): { failure: LoginCodeFailure; attempts: LoginAttempts } {
  const count = previous && previous.expiresAt > now ? previous.count : 0
  if (key === 'auth.errors.tooManyAttempts') {
    return { failure: 'locked', attempts: { count: 3, expiresAt: previous?.expiresAt ?? 0 } }
  }
  if (key === 'auth.errors.invalidCode' && count >= 2) {
    return { failure: 'locked', attempts: { count: 3, expiresAt: now + 15 * 60 * 1000 } }
  }
  if (key === 'auth.errors.invalidCode') {
    return { failure: 'wrong', attempts: { count: count + 1, expiresAt: now + 15 * 60 * 1000 } }
  }
  return {
    failure: key === 'auth.errors.codeExpired' ? 'expired' : null,
    attempts: previous ?? { count: 0, expiresAt: 0 },
  }
}

export function formatLoginCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

type LoginTranslate = (key: string, values?: Record<string, string>) => string

/** The reason a sign-in step cannot send yet: no connection, then the human check that has not passed. Absent when the step can send. */
export function loginRefusalHint(translate: LoginTranslate, isOnline: boolean, canSubmitTurnstile: boolean): string | undefined {
  if (!isOnline) return translate('auth.errors.offline')
  return canSubmitTurnstile ? undefined : translate('auth.turnstileLabel')
}

/** The line of the code step: the wait of a locked code, an expired code, or the address the code went to. */
export function loginCodeLine(translate: LoginTranslate, { waiting, codeFailure, lockCountdown, email }: { waiting: boolean; codeFailure: LoginCodeFailure; lockCountdown: number; email: string }): string {
  if (waiting) return translate('auth.line.codeLocked', { time: formatLoginCountdown(lockCountdown) })
  if (codeFailure === 'expired') return translate('auth.line.codeExpired')
  return translate('auth.line.codeSent', { email })
}

export function isValidVerificationCode(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^\d{6}$/.test(value)
}

export function normalizeVerificationCodeInput(value: string): string {
  return value.replaceAll(/\D/g, '')
}

export function createVerificationCodeDigits(length = VERIFICATION_CODE_LENGTH): string[] {
  return Array.from({ length }, () => '')
}

export function fillVerificationCodeDigits(
  startIndex: number,
  cleanValue: string,
  current: string[],
  codeLength = VERIFICATION_CODE_LENGTH,
): { digits: string[]; nextFocusIndex: number } {
  const chars = cleanValue.split('')
  const nextDigits = [...current]

  for (let index = 0; index < chars.length && startIndex + index < codeLength; index += 1) {
    nextDigits[startIndex + index] = chars[index] ?? ''
  }

  return {
    digits: nextDigits,
    nextFocusIndex: Math.min(startIndex + chars.length, codeLength - 1),
  }
}

export function isVerificationCodeComplete(
  digits: readonly string[],
  codeLength = VERIFICATION_CODE_LENGTH,
): boolean {
  return digits.join('').length === codeLength
}

export function getPendingAuthProvider(callback: { state: AuthCallbackState; provider?: 'apple' | 'google' } | undefined): 'apple' | 'google' | null {
  if (callback?.state !== 'pending') return null
  return callback.provider ?? 'google'
}

/** Whether the current sign-in surface shows the provider line of a callback: after a failure, and after a cancel. */
export function showsAuthCallbackLine(callback: { state: AuthCallbackState } | undefined): boolean {
  return callback?.state === 'failed' || callback?.state === 'cancelled'
}

/** The text of a failed provider sign-in: the refusal of a temporary address when the API names it in `raw`, else the failure of the provider. */
export function getAuthCallbackErrorKey(provider: 'apple' | 'google' | undefined, raw?: unknown): string {
  if (extractBackendErrorCode(raw) === DISPOSABLE_EMAIL_CODE) return DISPOSABLE_EMAIL_KEY
  return provider === 'apple' ? 'auth.errors.appleError' : 'auth.errors.googleError'
}

/** Where each failure of the email step shows: beside the field, under the provider actions, or beside the continue action. Offline shows none, because the offline notice names the state. */
export function deriveLoginEmailErrors({ isOnline, fieldError, errorKey, errorMessage }: {
  isOnline: boolean; fieldError: string | undefined; errorKey: string | null; errorMessage: string | null
}): { field: string | null; provider: string | null; send: string | null } {
  if (!isOnline) return { field: null, provider: null, send: null }
  const field = fieldError || (errorKey === 'auth.errors.invalidEmail' || errorKey === DISPOSABLE_EMAIL_KEY ? errorMessage : null)
  const provider = errorKey === 'auth.errors.googleError' || errorKey === 'auth.errors.appleError' ? errorMessage : null
  return { field, provider, send: errorMessage && !field && !provider ? errorMessage : null }
}
