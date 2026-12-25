import { fetchWithUpgradeGuidance } from '@/lib/api-fetch'
import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import * as Sentry from '@sentry/nextjs'
import { resetAccountQueries } from '@orbit/shared/query'
import type { User, LoginResponse } from '@orbit/shared/types/auth'
import { bindStepUpStateToAccount, clearStepUpState } from '@/lib/step-up-storage'
import {
  announceAccountToOtherTabs,
  subscribeToAccountSignal,
} from '@/lib/cross-tab-account-signal'
import { clearPendingNotificationDeletes } from '@/lib/pending-notification-deletes'
import { getQueryClient } from '@/lib/query-client'
import { advanceAccountGeneration, advanceSessionEpoch, getSessionEpoch } from '@/lib/session-epoch'
import { forgetStoredSupportDraft } from '@/lib/support-draft-storage'
import { useChatStore } from './chat-store'
import { useOnboardingDraftStore } from './onboarding-draft-store'
import { withSessionCookieLock } from '@/lib/session-cookie-lock'
import { startAccountScopedSession as resetAccountScopedState } from '@/lib/account-scoped-state'
import { setAccountId } from '@/lib/account-scope'
import { setUIAccountScope } from './ui-store'
import { identifyPostHogUser, resetPostHogUser } from '@/lib/posthog'
import { clearDesignCookie } from '@/lib/design-cookie'

const EXPIRY_CHECK_INTERVAL = 60 * 1000
const SESSION_RECOVERY_CHECK_LIMIT = 3
let sessionRevalidationQueue: Promise<void> = Promise.resolve()
let sessionRecoveryUser: User | null = null
let loginsWaitingForLogout = 0

export async function withCookieSettingLogin<T>(task: () => Promise<T>): Promise<T> {
  loginsWaitingForLogout += 1
  try {
    return await withSessionCookieLock(task)
  } finally {
    loginsWaitingForLogout -= 1
  }
}
let sessionReadVersion = 0

let lastObservedAccountId: string | null = null

function startAccountScopedSession(nextAccountId: string | null, preserveAnonymousDraft = false): void {
  const accountChanged = nextAccountId !== null && nextAccountId !== lastObservedAccountId
  if (accountChanged && lastObservedAccountId !== null) resetPostHogUser()
  if (nextAccountId !== null) {
    resetAccountScopedState(lastObservedAccountId, nextAccountId, preserveAnonymousDraft)
  }
  if (nextAccountId !== null) sessionReadVersion += 1
  advanceSessionEpoch()
  if (nextAccountId !== null) lastObservedAccountId = nextAccountId
  clearPendingNotificationDeletes()
  if (nextAccountId !== null) forgetPreviousAccountContent()
  if (accountChanged) identifyPostHogUser(nextAccountId)
}

function forgetPreviousAccountContent(mode: 'signed-in' | 'signed-out' = 'signed-in'): void {
  void resetAccountQueries(getQueryClient(), mode)
  useChatStore.getState().resetAccountScopedChat()
  forgetStoredSupportDraft()
  advanceAccountGeneration()
}

function clearAccountScopedSessionState(): void {
  if (lastObservedAccountId !== null) resetPostHogUser()
  startAccountScopedSession(null)
  clearStepUpState()
}

function endSessionLocally(): void {
  clearDesignCookie()
  useOnboardingDraftStore.getState().markOnboardingLocallyDone()
  sessionReadVersion += 1
  clearAccountScopedSessionState()
  resetAccountScopedState(lastObservedAccountId, null)
  forgetPreviousAccountContent('signed-out')
  lastObservedAccountId = null
  sessionRecoveryUser = null
  useOnboardingDraftStore.getState().reset()
}

function adoptSessionAccount(userId: string | null): boolean {
  if (userId === null) return false
  if (lastObservedAccountId === userId) return false
  if (lastObservedAccountId === null) {
    bindStepUpStateToAccount(userId)
    startAccountScopedSession(userId)
    return true
  }

  bindStepUpStateToAccount(userId)
  startAccountScopedSession(userId)
  return true
}

/**
 * Reports the account this tab holds, which is the account any intent formed here belongs
 * to. The client counters cannot stand in for this: they count what THIS tab knows, and the
 * defect is that the cookie already changed and the tab does not know yet.
 */
export function getHeldAccountId(): string | null {
  return lastObservedAccountId
}

export function seedRenderedAccount(accountId: string): void {
  if (lastObservedAccountId !== null) return
  bindStepUpStateToAccount(accountId)
  lastObservedAccountId = accountId
  setAccountId(accountId)
  setUIAccountScope(accountId)
  identifyPostHogUser(accountId)
}

/**
 * Reports the held account to a component and re-renders it when that account arrives. The
 * first session check can leave `user` null while the held account is known, so subscribers
 * read the held id from the store notification.
 */
export function useHeldAccountId(): string | null {
  return useSyncExternalStore(useAuthStore.subscribe, getHeldAccountId, getHeldAccountId)
}

function queueSessionRevalidation(task: (requestVersion: number) => Promise<void>): Promise<void> {
  const requestVersion = sessionReadVersion
  const next = sessionRevalidationQueue.then(
    () => task(requestVersion),
    () => task(requestVersion),
  )
  sessionRevalidationQueue = next.catch(() => {
    // WHY: The caller receives this rejection through `next`, and the queue tail only orders the next revalidation: https://github.com/thomasluizon/orbit-tickets/issues/2704
  })
  return next
}

interface AuthState {
  isAuthenticated: boolean
  sessionInactive: boolean
  user: User | null
  expiresAt: number | null
  sessionRefreshFailed: boolean

  setAuth: (loginResponse: LoginResponse) => void
  adoptServerAccount: (accountId: string) => void
  adoptAccountFromSignal: (accountId: string | null) => void
  confirmSessionRefreshFailure: () => Promise<void>
  recoverSessionRefreshFailure: () => Promise<void>
  checkSession: () => Promise<void>
  startExpiryMonitor: () => () => void
  logout: () => Promise<void>
}

type SessionSnapshot =
  | { kind: 'active'; expiresAt: number; userId: string | null }
  | { kind: 'inactive' }
  | { kind: 'rejected' }
  | { kind: 'retryable' }

async function readCurrentSession(): Promise<SessionSnapshot> {
  let response: Response
  try {
    response = await fetchWithUpgradeGuidance('/api/auth/session')
  } catch {
    return { kind: 'retryable' }
  }

  if (response.status === 401 || response.status === 403) {
    const session = (await response.json().catch(() => null)) as {
      refreshFailed?: boolean
    } | null
    return session?.refreshFailed === true
      ? { kind: 'rejected' }
      : { kind: 'retryable' }
  }

  if (!response.ok) return { kind: 'retryable' }

  const session = (await response.json()) as { expiresAt: number | null; userId?: string | null }
  return typeof session.expiresAt === 'number'
    ? { kind: 'active', expiresAt: session.expiresAt, userId: session.userId ?? null }
    : { kind: 'inactive' }
}

function getActiveSessionUser(accountId: string | null, user: User | null): User | null {
  if (user && user.userId === accountId) return user
  return sessionRecoveryUser && sessionRecoveryUser.userId === accountId ? sessionRecoveryUser : null
}

export const useAuthStore = create<AuthState>((set, get) => ({
  isAuthenticated: false,
  sessionInactive: false,
  user: null,
  expiresAt: null,
  sessionRefreshFailed: false,

  setAuth: (loginResponse: LoginResponse) => {

    sessionRecoveryUser = null
    bindStepUpStateToAccount(loginResponse.userId)
    startAccountScopedSession(loginResponse.userId, true)
    set({
      isAuthenticated: true,
      sessionInactive: false,
      user: {
        userId: loginResponse.userId,
        name: loginResponse.name,
        email: loginResponse.email,
      },
      sessionRefreshFailed: false,
    })
    announceAccountToOtherTabs(loginResponse.userId)
  },

  adoptServerAccount: (accountId: string) => {
    if (get().sessionInactive || lastObservedAccountId !== null) return
    adoptSessionAccount(accountId)
    set({ isAuthenticated: true, sessionInactive: false, user: null, sessionRefreshFailed: false })
  },

  adoptAccountFromSignal: () => {
    sessionReadVersion += 1
    void get().checkSession()
  },

  confirmSessionRefreshFailure: () => queueSessionRevalidation(async (requestVersion) => {
    if (sessionReadVersion !== requestVersion) return
    if (get().sessionRefreshFailed) return
    const session = await readCurrentSession()
    if (sessionReadVersion !== requestVersion) return
    if (session.kind === 'active') {
      adoptSessionAccount(session.userId)
      const user = getActiveSessionUser(session.userId ?? getHeldAccountId(), get().user)
      sessionRecoveryUser = null
      set({
        isAuthenticated: true,
        sessionInactive: false,
        user,
        expiresAt: session.expiresAt,
        sessionRefreshFailed: false,
      })
      return
    }
    if (session.kind === 'inactive') {
      endSessionLocally()
      set({
        isAuthenticated: false,
        sessionInactive: true,
        user: null,
        expiresAt: null,
        sessionRefreshFailed: false,
      })
      return
    }
    if (session.kind === 'rejected') {
      sessionRecoveryUser ??= get().user
      clearAccountScopedSessionState()
      set({
        isAuthenticated: false,
        sessionInactive: false,
        user: null,
        expiresAt: null,
        sessionRefreshFailed: true,
      })
    }
  }),

  recoverSessionRefreshFailure: () => queueSessionRevalidation(async (requestVersion) => {
    if (sessionReadVersion !== requestVersion) return
    if (!get().sessionRefreshFailed) return

    const session = await readCurrentSession()
    if (sessionReadVersion !== requestVersion) return
    if (session.kind === 'active') {
      adoptSessionAccount(session.userId)
      const user = getActiveSessionUser(session.userId ?? getHeldAccountId(), get().user)
      sessionRecoveryUser = null
      set({
        isAuthenticated: true,
        sessionInactive: false,
        user,
        expiresAt: session.expiresAt,
        sessionRefreshFailed: false,
      })
    } else if (session.kind === 'inactive') {
      endSessionLocally()
      set({
        isAuthenticated: false,
        sessionInactive: true,
        user: null,
        expiresAt: null,
        sessionRefreshFailed: false,
      })
    }
  }),

  checkSession: async () => {
    const requestVersion = sessionReadVersion
    const session = await readCurrentSession()
    if (sessionReadVersion !== requestVersion) return
    if (session.kind === 'rejected') {
      if (!get().sessionRefreshFailed) await get().confirmSessionRefreshFailure()
      return
    }
    if (session.kind === 'active') {
      adoptSessionAccount(session.userId)
      const user = getActiveSessionUser(session.userId ?? getHeldAccountId(), get().user)
      sessionRecoveryUser = null
      set({
        isAuthenticated: true,
        sessionInactive: false,
        user,
        expiresAt: session.expiresAt,
        sessionRefreshFailed: false,
      })
    } else if (session.kind === 'inactive') {
      if (get().sessionInactive) return
      endSessionLocally()
      set({
        isAuthenticated: false,
        sessionInactive: true,
        user: null,
        expiresAt: null,
        sessionRefreshFailed: false,
      })
    }
  },

  // WHY: the cross-tab signal reports an account change at once, and the poll stays as the fallback for a browser or context that the signal does not reach: https://github.com/thomasluizon/orbit-tickets/issues/597
  startExpiryMonitor: () => {
    void get().checkSession()
    let remainingRecoveryChecks = SESSION_RECOVERY_CHECK_LIMIT

    const stopAccountSignal = subscribeToAccountSignal((accountId) => {
      get().adoptAccountFromSignal(accountId)
    })

    const intervalId = setInterval(() => {
      if (get().sessionRefreshFailed) {
        if (remainingRecoveryChecks > 0) {
          remainingRecoveryChecks -= 1
          void get().recoverSessionRefreshFailure()
        }
        return
      }
      remainingRecoveryChecks = SESSION_RECOVERY_CHECK_LIMIT
      const { isAuthenticated, sessionInactive } = get()
      if (!isAuthenticated && sessionInactive) {
        return
      }

      void get().checkSession()
    }, EXPIRY_CHECK_INTERVAL)

    return () => {
      stopAccountSignal()
      clearInterval(intervalId)
    }
  },

  logout: async () => {
    const logoutEpoch = getSessionEpoch()
    const logoutAccountId = getHeldAccountId()
    let teardownEpoch: number | null
    try {
      teardownEpoch = await withSessionCookieLock(async () => {
        if (logoutEpoch !== getSessionEpoch()) return null
        await import('@/hooks/use-push-notification-preferences')
          .then((module) => module.releasePushSubscription(logoutAccountId))
          .catch((error: unknown) => {
            Sentry.captureException(error)
          })
        if (logoutEpoch !== getSessionEpoch()) return null
        endSessionLocally()
        try {
          await fetchWithUpgradeGuidance('/api/auth/logout', { method: 'POST' })
        } catch (error) {
          Sentry.captureException(error)
        }
        endSessionLocally()
        const currentTeardownEpoch = getSessionEpoch()
        set({
          isAuthenticated: false,
          sessionInactive: true,
          user: null,
          expiresAt: null,
          sessionRefreshFailed: false,
        })
        announceAccountToOtherTabs(null)
        return currentTeardownEpoch
      })
    } catch {
      return
    }

    if (teardownEpoch === null || teardownEpoch !== getSessionEpoch()) return

    if (loginsWaitingForLogout === 0 && 'location' in globalThis) {
      globalThis.location.href = '/login'
    }
  },
}))
