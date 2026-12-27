import { configCache } from '@/lib/config-cache'
import { create } from 'zustand'
import { identifyPostHogUser, resetPostHogUser } from '@/lib/posthog'
import { captureError } from '@/lib/sentry'
import type { RefreshResponse, User } from '@orbit/shared/types/auth'
import type { Profile } from '@orbit/shared/types/profile'
import { API } from '@orbit/shared/api'
import { profileKeys, resetAccountQueries } from '@orbit/shared/query'
import { clearStoredAuthReturnUrl, getAuthReturnUrlAttempt } from '@/lib/auth-flow'
import { clearGoogleErrorLogin, clearPendingGoogleAuthSessionForLogin, clearPendingGoogleAuthSession } from '@/lib/google-auth-callback'
import {
  getToken,
  setToken,
  setRefreshToken,
  clearRefreshToken,
  clearAllTokens,
  getRefreshToken,
} from '@/lib/secure-store'
import { clearWidgetToken, saveWidgetToken } from '@/lib/orbit-widget'
import { apiClient } from '@/lib/api-client'
import * as offlineQueue from '@/lib/offline-queue'
import { cancelScheduledFlush, resumeOfflineReplay } from '@/lib/offline-mutations'
import { clearOfflineState } from '@/lib/offline-state'
import { clearPersistedQueryCache, hasPersistedQueryCache, queryClient, setQueryCacheScope } from '@/lib/query-client'
import i18n, { changeLanguage } from 'i18next'
import {
  decodeJwtPayload,
  getAccountIdFromPayload,
  type JwtSessionPayload,
} from '@/lib/jwt-session'
import { learnServerClock, loadServerClock, localExpiryOf } from '@/lib/server-clock'
import { setRuntimeTheme } from '@/lib/theme'
import { bindStepUpStateToAccount, clearStepUpState } from '@/lib/step-up-storage'
import { clearPendingNotificationDeletes } from '@orbit/shared/utils/pending-notification-deletes'
import { forgetCreationDraftsOnSignOut, forgetOtherAccountCreationDrafts } from '@/lib/creation-draft-storage'
import { forgetStoredSupportDraft } from '@/lib/support-draft-storage'
import { advanceAccountGeneration, advanceSessionEpoch, getSessionEpoch } from '@/lib/session-epoch'
import { useChatStore } from './chat-store'
import { useReviewReminderStore } from './review-reminder-store'
import { useOnboardingDraftStore } from './onboarding-draft-store'
import { useThrottleStore } from './throttle-store'
import { startAccountScopedSession } from '@/lib/account-scoped-state'
import { getAccountId } from '@/lib/account-scope'

const MOBILE_API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? 'https://api.useorbit.org'

let credentialVersion = 0
let credentialMutationTail = Promise.resolve()

let refreshSessionInFlight: Promise<RefreshSessionOutcome> | null = null

const REFRESH_WAIT_MS = 10_000

/** Longest that a start with saved content waits for a new token. Past it the app shows that content and the refresh goes on. */
export const SAVED_START_REFRESH_WAIT_MS = 2_000

type SessionSnapshot = {
  epoch: number
  credentialVersion: number
}

type SessionOwnerAuthority = {
  authority: 'session-owner'
  epoch: number
}

export type ObservedCredentialAuthority = {
  authority: 'observed-credential'
  epoch: number
  credentialVersion: number
}

type SessionTeardownAuthority = SessionOwnerAuthority | ObservedCredentialAuthority

/**
 * True while a session owner is preparing account state before the protected
 * tree can mount. apiClient consults this to avoid tearing down the session on
 * a transient 401 fired while new SecureStore credentials are settling.
 */
export function isAuthTransitionInFlight(): boolean {
  return useAuthStore.getState().sessionPhase === 'establishing'
}

export function getSessionGeneration(): SessionSnapshot {
  return { epoch: getSessionEpoch(), credentialVersion }
}

export type SessionPhase = 'signed-out' | 'establishing' | 'signed-in'

/** `keepQueue` leaves the changes that wait on this device for the next sign-in to the same account, as on a session that ended without a press of the person (#3164). */
export interface LogoutOptions {
  keepQueue?: boolean
}

interface AuthState {
  sessionPhase: SessionPhase
  isAuthenticated: boolean
  user: User | null
  isLoading: boolean
  profileHydrating: boolean
  expiresAt: number | null
  login: (token: string, refreshToken: string | null, user: User, expectedEpoch?: number, isAttemptCurrent?: () => boolean, onSessionCommitted?: (epoch: number) => void) => Promise<(() => boolean) | null>
  logout: (observedCredential?: SessionSnapshot, options?: LogoutOptions) => Promise<boolean>
  checkAuth: (savedContentWaitMs?: number) => Promise<boolean>
  initialize: () => Promise<void>
}

function getExpiresAtFromPayload(payload: JwtSessionPayload | null): number | null {
  return localExpiryOf(payload)
}

function getUserFromPayload(payload: JwtSessionPayload | null, name?: string): User | null {
  if (!payload) return null

  const userId = getAccountIdFromPayload(payload)
  const email =
    payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress']
    ?? payload.email

  if (!userId || !email) return null

  return {
    userId,
    email,
    name: name ?? email.split('@')[0] ?? 'User',
  }
}

function getExpiresAt(token: string): number | null {
  return getExpiresAtFromPayload(decodeJwtPayload(token))
}

function getUserFromToken(token: string, name?: string): User | null {
  return getUserFromPayload(decodeJwtPayload(token), name)
}

function isTokenExpired(token: string): boolean {
  const expiresAt = getExpiresAt(token)
  if (expiresAt === null) return true
  return expiresAt < Date.now() + 60_000
}

function isCurrentSessionEpoch(epoch: number): boolean {
  return getSessionEpoch() === epoch
}

function matchesExpectedSessionEpoch(expectedEpoch?: number): boolean {
  return expectedEpoch === undefined || isCurrentSessionEpoch(expectedEpoch)
}

function isCurrentCredentialObservation(observation: SessionSnapshot): boolean {
  return isCurrentSessionEpoch(observation.epoch)
    && credentialVersion === observation.credentialVersion
}

function isCurrentSessionTeardown(epoch: number): boolean {
  return isCurrentSessionEpoch(epoch) && useAuthStore.getState().sessionPhase === 'signed-out'
}

function deriveSessionPhase(sessionPhase: SessionPhase) {
  return {
    sessionPhase,
    isAuthenticated: sessionPhase === 'signed-in',
  }
}

async function withCredentialMutationLock<T>(mutation: () => Promise<T>): Promise<T> {
  const previousMutation = credentialMutationTail
  let releaseMutation!: () => void
  credentialMutationTail = new Promise<void>((resolve) => {
    releaseMutation = resolve
  })

  await previousMutation
  try {
    return await mutation()
  } finally {
    releaseMutation()
  }
}

async function commitLoginCredentials(
  token: string,
  refreshToken: string | null,
  ownsLogin: () => boolean,
  rollbackOnCancellation: boolean,
  publishSession: () => SessionSnapshot,
): Promise<SessionSnapshot | null> {
  const previousCredentials = rollbackOnCancellation
    ? { token: await getToken(), refreshToken: await getRefreshToken() }
    : null
  if (!ownsLogin()) return null
  await setToken(token)
  if (ownsLogin()) {
    if (refreshToken) await setRefreshToken(refreshToken)
    else await clearRefreshToken()
  }
  if (ownsLogin()) await saveWidgetToken(token).catch(captureError)
  if (ownsLogin()) return publishSession()

  if (previousCredentials) {
    await clearAllTokens()
    if (previousCredentials.token) await setToken(previousCredentials.token)
    if (previousCredentials.refreshToken) await setRefreshToken(previousCredentials.refreshToken)
    await (previousCredentials.token
      ? saveWidgetToken(previousCredentials.token)
      : clearWidgetToken()).catch(captureError)
  }
  return null
}

type SessionTeardownResult = {
  epoch: number
  refreshToken: string | null
}

async function clearSessionCredentials(
  authority: SessionTeardownAuthority,
  captureRefreshToken: boolean,
): Promise<SessionTeardownResult | null> {
  return withCredentialMutationLock(async () => {
    if (authority.authority === 'session-owner') {
      if (!isCurrentSessionEpoch(authority.epoch)) return null
    } else if (!isCurrentCredentialObservation(authority)) {
      return null
    }
    offlineQueue.discardLegacy()
    const refreshToken = captureRefreshToken ? await getRefreshToken() : null
    clearPendingNotificationDeletes()
    clearStepUpState()
    advanceSessionEpoch()
    credentialVersion += 1
    configCache.setAccount(null)
    resetPostHogUser()
    useOnboardingDraftStore.getState().markOnboardingLocallyDone()
    useAuthStore.setState({
      ...deriveSessionPhase('signed-out'),
      isLoading: false,
      expiresAt: null,
    })
    await clearAllTokens()
    await clearPendingGoogleAuthSession()
    clearGoogleErrorLogin()
    await clearWidgetToken().catch(captureError)
    return { epoch: getSessionEpoch(), refreshToken }
  })
}

async function forgetPreviousAccountContent(): Promise<void> {
  await useChatStore.getState().resetAccountScopedChat()
  await forgetStoredSupportDraft()
  advanceAccountGeneration()
}

async function runSessionTeardownStep(
  epoch: number,
  step: () => void | Promise<void>,
): Promise<boolean> {
  if (!isCurrentSessionTeardown(epoch)) return false
  await step()
  return isCurrentSessionTeardown(epoch)
}

async function runSessionTeardown(
  authority: SessionTeardownAuthority,
  captureRefreshToken: boolean,
): Promise<SessionTeardownResult | null> {
  const teardown = await clearSessionCredentials(authority, captureRefreshToken)
  if (!teardown) return null
  const { epoch } = teardown
  if (!isCurrentSessionTeardown(epoch)) return null

  void resetAccountQueries(queryClient, 'signed-out')
  if (!(await runSessionTeardownStep(epoch, clearPersistedQueryCache))) return null
  if (!(await runSessionTeardownStep(epoch, () => setQueryCacheScope(null)))) return null

  cancelScheduledFlush()
  if (!(await runSessionTeardownStep(epoch, clearOfflineState))) return null

  if (!(await runSessionTeardownStep(epoch, forgetPreviousAccountContent))) return null
  if (!(await runSessionTeardownStep(epoch, () => startAccountScopedSession(null)))) return null
  useReviewReminderStore.getState().setAccountScope(null)
  if (!isCurrentSessionTeardown(epoch)) return null
  useAuthStore.setState({ user: null })
  return teardown
}

export async function clearSessionAndResetAuth(
  authority: ObservedCredentialAuthority,
): Promise<boolean> {
  return (await runSessionTeardown(authority, false)) !== null
}

/**
 * Outcome of a token rotation attempt. `network-error` is a transient blip,
 * `superseded` belongs to a newer session, and `unauthorized` is a real auth
 * failure that ends the observed session.
 */
export type RefreshSessionOutcome =
  | { status: 'refreshed'; token: string }
  | { status: 'unauthorized' }
  | { status: 'network-error' }
  | { status: 'superseded' }

async function classifyRejectedRefresh(
  response: Response,
  ownership: SessionSnapshot,
): Promise<RefreshSessionOutcome> {
  if (response.status === 429) {
    const throttlePayload = await response.json()
      .then((value: unknown) => value)
      .catch(() => null)
    if (!isCurrentCredentialObservation(ownership)) return { status: 'superseded' }
    useThrottleStore.getState().show(response.status, throttlePayload)
  }
  return { status: response.status === 401 ? 'unauthorized' : 'network-error' }
}

async function rotateSessionToken(
  epoch: number,
  expectedCredentialVersion: number,
): Promise<RefreshSessionOutcome> {
  const ownership = { epoch, credentialVersion: expectedCredentialVersion }
  const refreshToken = await getRefreshToken()
  if (!isCurrentCredentialObservation(ownership)) return { status: 'superseded' }
  if (!refreshToken) {
    return { status: 'unauthorized' }
  }
  const currentUser = useAuthStore.getState().user

  let data: RefreshResponse
  let receivedAt: number
  const controller = new AbortController()
  // WHY: https://github.com/orbit-habits/orbit-tickets/issues/1525 accepts a server-committed rotation whose response exceeds the ceiling.
  const transportTimeout = setTimeout(() => controller.abort(), 60_000)
  try {
    const response = await fetch(`${MOBILE_API_BASE}${API.auth.refresh}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Language': i18n.language },
      body: JSON.stringify({ refreshToken }),
      signal: controller.signal,
    })
    if (!isCurrentCredentialObservation(ownership)) return { status: 'superseded' }
    if (!response.ok) {
      return await classifyRejectedRefresh(response, ownership)
    }
    data = (await response.json()) as RefreshResponse
    receivedAt = Date.now()
  } catch {
    if (!isCurrentCredentialObservation(ownership)) return { status: 'superseded' }
    return { status: 'network-error' }
  } finally {
    clearTimeout(transportTimeout)
  }

  if (!isCurrentCredentialObservation(ownership)) return { status: 'superseded' }
  const tokenUser = getUserFromToken(data.token, currentUser?.name)
  const published = await withCredentialMutationLock(async () => {
    if (!isCurrentCredentialObservation(ownership)) return false
    await setToken(data.token)
    await setRefreshToken(data.refreshToken)
    await saveWidgetToken(data.token).catch(captureError)
    if (tokenUser) bindStepUpStateToAccount(tokenUser.userId)
    learnServerClock(decodeJwtPayload(data.token), receivedAt)
    credentialVersion += 1
    const sessionPhase = useAuthStore.getState().sessionPhase
    useAuthStore.setState({
      ...(sessionPhase === 'establishing' ? {} : deriveSessionPhase('signed-in')),
      user: currentUser ?? tokenUser,
      expiresAt: getExpiresAt(data.token),
    })
    return true
  })
  if (!published) return { status: 'superseded' }
  resumeOfflineReplay()

  return { status: 'refreshed', token: data.token }
}

async function runRefreshSession(): Promise<RefreshSessionOutcome> {
  const observation = getSessionGeneration()
  try {
    const outcome = await rotateSessionToken(observation.epoch, observation.credentialVersion)
    if (outcome.status === 'unauthorized') {
      const cleared = await clearSessionAndResetAuth({
        authority: 'observed-credential',
        ...observation,
      })
      if (!cleared) return { status: 'superseded' }
    }
    return outcome
  } finally {
    refreshSessionInFlight = null
  }
}

export async function refreshSession(waitMs = REFRESH_WAIT_MS): Promise<RefreshSessionOutcome> {
  const rotation = refreshSessionInFlight ??= runRefreshSession()
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      rotation,
      new Promise<RefreshSessionOutcome>((resolve) => {
        timeout = setTimeout(() => resolve({ status: 'network-error' }), waitMs)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Backwards-compatible wrapper returning the rotated access token, or null when
 * the rotation did not yield a token (transient or unauthorized).
 */
export async function refreshSessionToken(): Promise<string | null> {
  const outcome = await refreshSession()
  switch (outcome.status) {
    case 'refreshed':
      return outcome.token
    case 'unauthorized':
    case 'network-error':
    case 'superseded':
      return null
  }
}

async function getStartWaitMs(token: string, savedContentWaitMs: number): Promise<number> {
  const accountId = getAccountIdFromPayload(decodeJwtPayload(token))
  return accountId && await hasPersistedQueryCache(accountId) ? savedContentWaitMs : REFRESH_WAIT_MS
}

function applyProfilePresentation(profile: Profile): void {
  if (profile.language && i18n.language !== profile.language) {
    void changeLanguage(profile.language)
  }

  setRuntimeTheme({
    scheme: 'orange',
    themeMode:
      profile.themePreference === 'light' || profile.themePreference === 'dark'
        ? profile.themePreference
        : undefined,
  })
}

async function hydrateSessionProfile(): Promise<void> {
  useAuthStore.setState({ profileHydrating: true })
  try {
    await readSessionProfile()
  } finally {
    useAuthStore.setState({ profileHydrating: false })
  }
}

async function readSessionProfile(): Promise<void> {
  const ownership = getSessionGeneration()
  try {
    const profile = await apiClient<Profile>(API.profile.get)
    if (!isCurrentSessionEpoch(ownership.epoch)) return
    queryClient.setQueryData(profileKeys.detail(), profile)
    applyProfilePresentation(profile)

    const currentUser = useAuthStore.getState().user
    if (currentUser) {
      useAuthStore.setState({
        user: { ...currentUser, name: profile.name, email: profile.email },
      })
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message === 'Unauthorized') {
      await clearSessionAndResetAuth({
        authority: 'observed-credential',
        ...ownership,
      })
    }
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...deriveSessionPhase('signed-out'),
  user: null,
  isLoading: true,
  profileHydrating: false,
  expiresAt: null,

  login: async (token, refreshToken, user, expectedEpoch, isAttemptCurrent, onSessionCommitted) => {
    const receivedAt = Date.now()
    const ownsLogin = () => matchesExpectedSessionEpoch(expectedEpoch) && (isAttemptCurrent?.() ?? true)
    if (!ownsLogin()) return null
    const previousAccountId = get().user?.userId ?? null
    let ownership = getSessionGeneration()
    const establishLogin = () => {
      useOnboardingDraftStore.getState().markOnboardingLocallyDone()
      set(deriveSessionPhase('establishing'))
    }
    if (!isAttemptCurrent) establishLogin()
    try {
      const loginSession = await withCredentialMutationLock(async () => {
        if (!ownsLogin()) return null
        await clearPendingGoogleAuthSessionForLogin()
        if (!ownsLogin()) return null
        const previousPhase = get().sessionPhase
        if (isAttemptCurrent) set(deriveSessionPhase('establishing'))
        const committed = await commitLoginCredentials(token, refreshToken, ownsLogin, Boolean(isAttemptCurrent), () => {
          if (isAttemptCurrent) useOnboardingDraftStore.getState().markOnboardingLocallyDone()
          if (configCache.getSnapshot().accountId !== user.userId) configCache.setAccount(null)
          offlineQueue.discardLegacy()
          bindStepUpStateToAccount(user.userId)
          clearPendingNotificationDeletes()
          advanceSessionEpoch()
          learnServerClock(decodeJwtPayload(token), receivedAt)
          credentialVersion += 1
          configCache.setAccount(user.userId)
          onSessionCommitted?.(getSessionEpoch())
          set({
            ...deriveSessionPhase('establishing'),
            user,
            isLoading: false,
            expiresAt: getExpiresAt(token),
          })
          return getSessionGeneration()
        })
        if (!committed) {
          if (isAttemptCurrent) set(deriveSessionPhase(previousPhase))
          return null
        }
        return committed
      })
      if (!loginSession) return null
      ownership = loginSession
      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      void resetAccountQueries(queryClient, 'signed-in')
      await clearPersistedQueryCache()
      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      await setQueryCacheScope(user.userId)
      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      cancelScheduledFlush()
      offlineQueue.retainAccount(user.userId)
      await clearOfflineState()
      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      await Promise.all([
        forgetPreviousAccountContent(),
        forgetOtherAccountCreationDrafts(user.userId),
      ])
      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      const preserveAnonymousDraft = previousAccountId === null
        && useOnboardingDraftStore.getState().habits.length > 0
      await startAccountScopedSession(user.userId, preserveAnonymousDraft)
      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      useReviewReminderStore.getState().setAccountScope(user.userId)
      let hydratedUser = user

      try {
        const profile = await apiClient<Profile>(API.profile.get)
        if (!isCurrentSessionEpoch(ownership.epoch)) return null
        queryClient.setQueryData(profileKeys.detail(), profile)

        applyProfilePresentation(profile)

        hydratedUser = {
          ...user,
          name: profile.name,
          email: profile.email,
        }
      } catch {
        // WHY: Login already has the user from the sign-in response, and the profile query loads the profile later: https://github.com/orbit-habits/orbit-tickets/issues/2704
      }

      if (!isCurrentSessionEpoch(ownership.epoch)) return null
      bindStepUpStateToAccount(user.userId)
      set({
        ...deriveSessionPhase('signed-in'),
        user: hydratedUser,
        isLoading: false,
        expiresAt:
          credentialVersion === ownership.credentialVersion ? getExpiresAt(token) : get().expiresAt,
      })
      clearGoogleErrorLogin()
      identifyPostHogUser(user.userId, previousAccountId)
      return () => isCurrentSessionEpoch(ownership.epoch)
    } catch (error: unknown) {
      await runSessionTeardown({
        authority: 'session-owner',
        epoch: ownership.epoch,
      }, false).catch(captureError)
      throw error
    }
  },

  logout: async (observedCredential, options) => {
    const ownership = observedCredential ?? getSessionGeneration()
    if (observedCredential && !isCurrentCredentialObservation(observedCredential)) return false
    const explicitSignOut = !observedCredential && get().sessionPhase !== 'signed-out'
    const logoutAccountId = get().user?.userId ?? getAccountId()
    const returnUrlAttempt = getAuthReturnUrlAttempt()
    await import('@/hooks/use-push-notifications')
      .then((module) => module.unsubscribePushToken())
      .catch(captureError)

    const teardown = await runSessionTeardown({
      ...(observedCredential
        ? { authority: 'observed-credential' as const, ...ownership }
        : { authority: 'session-owner' as const, epoch: ownership.epoch }),
    }, true)
    if (teardown && explicitSignOut) await forgetCreationDraftsOnSignOut(logoutAccountId)
    const refreshToken = teardown?.refreshToken ?? null
    if (teardown && refreshToken && isCurrentSessionTeardown(teardown.epoch)) {
      await apiClient(API.auth.logout, {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
        skipAuthRecovery: true,
      }).catch(captureError)
    }

    if (!teardown) return false
    if (!isCurrentSessionTeardown(teardown.epoch)) return false
    await clearStoredAuthReturnUrl(returnUrlAttempt, () => isCurrentSessionTeardown(teardown.epoch))
    if (!isCurrentSessionTeardown(teardown.epoch)) return false
    if (!options?.keepQueue) offlineQueue.clear()
    return true
  },

  checkAuth: async (savedContentWaitMs = REFRESH_WAIT_MS) => {
    const ownership = getSessionGeneration()
    const startingPhase = get().sessionPhase
    if (startingPhase === 'establishing') return true
    const ownsSessionEstablishment = startingPhase === 'signed-out'
    if (ownsSessionEstablishment) set(deriveSessionPhase('establishing'))

    let token = await getToken()
    await loadServerClock()
    if (!isCurrentSessionEpoch(ownership.epoch)) return false
    if (!token) {
      if (startingPhase === 'signed-out') {
        offlineQueue.discardLegacy()
        set({ ...deriveSessionPhase('signed-out'), isLoading: false })
        return false
      }
      await clearSessionAndResetAuth({
        authority: 'observed-credential',
        ...ownership,
      })
      return false
    }

    let refreshMayStillEnd = false
    if (isTokenExpired(token)) {
      const outcome = await refreshSession(await getStartWaitMs(token, savedContentWaitMs))
      switch (outcome.status) {
        case 'unauthorized':
        case 'superseded':
          return false
        case 'refreshed':
          token = outcome.token
          break
        case 'network-error':
          refreshMayStillEnd = true
          break
      }
    }

    const startToken = token
    const restored = await withCredentialMutationLock(async () => {
      if (!isCurrentSessionEpoch(ownership.epoch)) return false
      if (!ownsSessionEstablishment && get().sessionPhase === 'establishing') return true
      const sessionToken = refreshMayStillEnd ? await getToken() ?? startToken : startToken
      const payload = decodeJwtPayload(sessionToken)
      const accountId = getAccountIdFromPayload(payload)
      void saveWidgetToken(sessionToken).catch(captureError)
      if (accountId) bindStepUpStateToAccount(accountId)
      await setQueryCacheScope(accountId)
      if (!isCurrentSessionEpoch(ownership.epoch)) return false
      if (getAccountId() !== accountId) await startAccountScopedSession(accountId)
      if (accountId) void forgetOtherAccountCreationDrafts(accountId)
      if (!isCurrentSessionEpoch(ownership.epoch)) return false
      if (!ownsSessionEstablishment && get().sessionPhase === 'establishing') return true
      if (accountId) offlineQueue.claimLegacyAccount(accountId)
      set((state) => ({
        ...deriveSessionPhase('signed-in'),
        user: state.user ?? getUserFromPayload(payload),
        expiresAt: getExpiresAtFromPayload(payload),
      }))
      return true
    })
    if (!restored) return false

    return isCurrentSessionEpoch(ownership.epoch)
  },

  initialize: async () => {
    const ownership = getSessionGeneration()
    set({ isLoading: true })
    try {
      const isValid = await get().checkAuth(SAVED_START_REFRESH_WAIT_MS)
      if (!isValid) {
        if (isCurrentCredentialObservation(ownership)) {
          set({
            ...deriveSessionPhase('signed-out'),
            user: null,
            isLoading: false,
            expiresAt: null,
          })
        }
        return
      }
      if (!isCurrentSessionEpoch(ownership.epoch)) return

      set({ isLoading: false })
      useReviewReminderStore.getState().setAccountScope(get().user?.userId ?? null)
      const restoredUserId = get().user?.userId
      if (restoredUserId) identifyPostHogUser(restoredUserId)

      void (async () => {
        await hydrateSessionProfile()
        if (isCurrentSessionEpoch(ownership.epoch)) {
          useReviewReminderStore.getState().setAccountScope(get().user?.userId ?? null)
        }
      })()
    } catch {
      await clearSessionAndResetAuth({
        authority: 'observed-credential',
        ...ownership,
      })
    }
  },
}))
