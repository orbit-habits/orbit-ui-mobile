import AsyncStorage from '@react-native-async-storage/async-storage'
import { uuid } from 'expo'
import {
  isValidReferralCode as isValidReferralCodeShared,
  isValidVerificationCode as isValidVerificationCodeShared,
} from '@orbit/shared/utils'
import { isSafeAuthReturnUrl } from '@orbit/shared/utils/login-attempt'

const REFERRAL_CODE_KEY = 'referral_code'
const AUTH_RETURN_URL_KEY = 'auth_return_url'
let returnUrlMutationTail: Promise<void> = Promise.resolve()
let returnUrlAttempt = uuid.v4()

function queueReturnUrlMutation<T>(mutation: () => Promise<T>): Promise<T> {
  const result = returnUrlMutationTail.then(mutation, mutation)
  returnUrlMutationTail = result.then(() => {}, () => {
    // WHY: The caller of queueReturnUrlMutation receives this rejection through result, and the tail only orders the next mutation: https://github.com/thomasluizon/orbit-tickets/issues/2704
  })
  return result
}

export function createAuthReturnUrlAttempt(): string {
  returnUrlAttempt = uuid.v4()
  return returnUrlAttempt
}

export function getAuthReturnUrlAttempt(): string {
  return returnUrlAttempt
}

export function isAuthReturnUrlAttemptCurrent(attemptId: string): boolean {
  return returnUrlAttempt === attemptId
}

export function isValidReferralCode(value: string | null | undefined): value is string {
  return isValidReferralCodeShared(value)
}

export function isValidVerificationCode(value: string | null | undefined): value is string {
  return isValidVerificationCodeShared(value)
}

export function isSafeReturnUrl(value: string | null | undefined): value is string {
  return isSafeAuthReturnUrl(value)
}

export function getSafeReturnUrl(value: string | null | undefined, fallback = '/(tabs)'): string {
  if (!isSafeReturnUrl(value)) return fallback
  const pathname = value.split(/[?#]/)[0]
  if (pathname === '/') return `/(tabs)${value.slice(1)}`
  if (pathname === '/login' || pathname === '/auth-callback'
    || pathname === '/(onboarding)' || pathname?.startsWith('/(onboarding)/')) return fallback
  return value
}

export async function getStoredReferralCode(): Promise<string | null> {
  const value = await AsyncStorage.getItem(REFERRAL_CODE_KEY)
  return isValidReferralCode(value) ? value : null
}

export async function storeReferralCode(code: string): Promise<void> {
  if (!isValidReferralCode(code)) return
  await AsyncStorage.setItem(REFERRAL_CODE_KEY, code)
}

export async function clearStoredReferralCode(): Promise<void> {
  await AsyncStorage.removeItem(REFERRAL_CODE_KEY)
}

export async function getStoredAuthReturnUrl(attemptId: string): Promise<string | null> {
  return queueReturnUrlMutation(async () => {
    if (!isAuthReturnUrlAttemptCurrent(attemptId)) return null
    const value = await AsyncStorage.getItem(AUTH_RETURN_URL_KEY)
    return isAuthReturnUrlAttemptCurrent(attemptId) && isSafeReturnUrl(value) ? value : null
  })
}

export async function storeAuthReturnUrl(returnUrl: string, attemptId: string): Promise<void> {
  if (!isSafeReturnUrl(returnUrl)) return
  await queueReturnUrlMutation(async () => {
    if (!isAuthReturnUrlAttemptCurrent(attemptId)) return
    try {
      await AsyncStorage.setItem(AUTH_RETURN_URL_KEY, returnUrl)
    } catch (error) {
      await AsyncStorage.removeItem(AUTH_RETURN_URL_KEY)
      throw error
    }
  })
}

export async function consumeStoredAuthReturnUrl(attemptId: string): Promise<string | null> {
  return queueReturnUrlMutation(async () => {
    if (!isAuthReturnUrlAttemptCurrent(attemptId)) return null
    const storedUrl = await AsyncStorage.getItem(AUTH_RETURN_URL_KEY)
    if (!isAuthReturnUrlAttemptCurrent(attemptId)) return null
    await AsyncStorage.removeItem(AUTH_RETURN_URL_KEY)
    return isAuthReturnUrlAttemptCurrent(attemptId) && isSafeReturnUrl(storedUrl) ? storedUrl : null
  })
}

export async function clearStoredAuthReturnUrl(
  attemptId: string,
  isCurrentLoginSession?: () => boolean,
): Promise<void> {
  await queueReturnUrlMutation(async () => {
    if (!isAuthReturnUrlAttemptCurrent(attemptId)) return
    if (isCurrentLoginSession && !isCurrentLoginSession()) return
    await AsyncStorage.removeItem(AUTH_RETURN_URL_KEY)
  })
}
