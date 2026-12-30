'use client'

import { firstSession } from '@/lib/first-session'
import { firstSessionFailure } from '@orbit/shared/utils/first-session'
import { API } from '@orbit/shared/api'
import { getAuthCallbackErrorKey } from '@orbit/shared/utils'
import { AuthCallbackError, createAuthCallbackFailureReporter, isAuthCallbackCancel, readAuthCallbackInput, type AuthCallbackFailureReason, type AuthCallbackState } from '@orbit/shared/utils/auth-callback-failure'
import { addBreadcrumb, captureMessage } from '@sentry/nextjs'

import { useEffect, useState, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useAuthStore, withCookieSettingLogin } from '@/stores/auth-store'
import { fetchWithUpgradeGuidance } from '@/lib/api-fetch'
import { getAccountGeneration } from '@/lib/session-epoch'
import { LoginContent } from '../login/login-content'
import { getCookieValue } from '../login/login-form-helpers'
import { hydrateProfilePresentation } from '@/lib/profile-presentation'
import { setRouteTransitionIntent } from '@/lib/motion/route-intent'
import { usePreAccountCount } from '@/hooks/use-pre-account-count'
import { MomentScreen } from '@/components/kit/screens'
import { PillLink } from '@/components/ui/pill-button'
import { capturePreAccountFinished } from '@/lib/posthog'
import { getGoogleAuthAppIntent, resolveAuthCallbackParams } from '@/lib/google-auth-app-intent'
import type { LoginResponse } from '@orbit/shared/types/auth'

function callbackInput(params: URLSearchParams, apple: boolean, pending: string | null) {
  const code = apple ? params.get('handoff') : params.get('code')
  const oauthState = params.get('state')
  const invalidAppleState = apple && (oauthState !== pending || params.getAll('state').length !== 1 || params.getAll('handoff').length !== 1)
  const inputFailure = readAuthCallbackInput(params.has('error'), code, oauthState).reason
    ?? (invalidAppleState ? 'state_mismatch' as const : null)
  return { code, oauthState, inputFailure }
}

function AppHandoff({ href }: Readonly<{ href: string }>) {
  const t = useTranslations()
  return (
    <div data-app-handoff="" className="flex h-[calc(100dvh-var(--safe-top)-var(--safe-bottom))] min-h-0 w-full flex-col">
      <MomentScreen max={46} title={t('auth.continueInApp')} scene={{ act: 'hello', options: { target: 'sky', size: 2 } }} ways={<PillLink href={href}>{t('auth.openInOrbit')}</PillLink>} />
    </div>
  )
}

export function AuthCallbackContent({ pendingWebStates, connectsCalendar = false }: Readonly<{
  pendingWebStates: Readonly<Record<'apple' | 'google', string | null>>
  connectsCalendar?: boolean
}>) {
  const locale = useLocale()
  const [appIntent, setAppIntent] = useState<string | null>(null)
  const router = useRouter()
  const searchParams = useSearchParams()
  const [params] = useState(() => resolveAuthCallbackParams({ search: searchParams.toString(), hash: typeof location === 'undefined' ? '' : location.hash }))
  const pendingWebState = pendingWebStates[params.get('provider') === 'apple' ? 'apple' : 'google']
  const [reportFailure] = useState(() => createAuthCallbackFailureReporter(params.get('provider') === 'apple' ? 'apple' : 'google', captureMessage, addBreadcrumb))
  const setAuth = useAuthStore((state) => state.setAuth)
  const [state, setState] = useState<AuthCallbackState>('pending')
  const [failureKey, setFailureKey] = useState<string | undefined>()
  const [accountBack, setAccountBack] = useState<LoginResponse | null>(null)
  const accountBackGeneration = useRef<number | null>(null)
  const [loading, setLoading] = useState(false)
  const processed = useRef(false)
  const [provider, setProvider] = useState<'apple' | 'google'>('google')
  const apple = params.get('provider') === 'apple'
  const method = apple ? 'apple' : 'google'
  const signingIn = apple || !connectsCalendar
  const attempt = signingIn ? firstSession : null
  usePreAccountCount(signingIn, false)

  useEffect(() => {
    if (processed.current) return
    processed.current = true
    if (apple) {
      globalThis.history.replaceState(null, '', '/auth-callback')
      queueMicrotask(() => setProvider('apple'))
    }
    const { code, oauthState, inputFailure } = callbackInput(params, apple, pendingWebState)
    const intent = getGoogleAuthAppIntent({
      callback: { protocol: globalThis.location.protocol, host: globalThis.location.host, search: `?${params}` },
      userAgent: navigator.userAgent, pendingWebState,
      packageName: process.env.NEXT_PUBLIC_PLAY_PACKAGE_NAME,
    })
    if (intent) {
      queueMicrotask(() => setAppIntent(intent))
      return
    }
    if (inputFailure) {
      const storedReturn = sessionStorage.getItem('auth_return_url')
      const calendarReturn = storedReturn === '/calendar?import=1' || storedReturn === '/calendar?mode=review'
      const cancelled = isAuthCallbackCancel(params.get('error'))
      if (params.has('error') || pendingWebState) {
        void attempt?.challenge(method, cancelled ? 'cancelled' : 'rejected')
      }
      const finish = () => {
        if (storedReturn && calendarReturn && cancelled) router.replace(storedReturn)
        else { reportFailure(inputFailure, pendingWebState !== null); setState(cancelled ? 'cancelled' : 'failed') }
      }
      if (oauthState && !apple) {
        void fetchWithUpgradeGuidance(`/api/auth/google/code?state=${encodeURIComponent(oauthState)}`, { method: 'DELETE' })
          .then(finish, finish)
      } else queueMicrotask(finish)
      return
    }

    let ownedGeneration = getAccountGeneration()
    let failureReason: AuthCallbackFailureReason = 'exchange_failed'
    async function complete() {
      const referralCode = getCookieValue('referral_code')
      const generation = ownedGeneration
      const loginResponse = await withCookieSettingLogin(async () => {
        if (generation !== getAccountGeneration()) throw new AuthCallbackError('session_changed')
        const response = await fetchWithUpgradeGuidance(apple ? API.auth.appleHandoff : '/api/auth/google/code', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(apple ? { handoff: code, state: oauthState } : { code, state: oauthState, language: locale,
            ...(referralCode ? { referralCode } : {}) }),
        })
        if (generation !== getAccountGeneration()) throw new AuthCallbackError('session_changed')
        if (!response.ok) {
          const body: unknown = await response.json().catch(() => null)
          setFailureKey(getAuthCallbackErrorKey(method, body))
          void attempt?.challenge(method, firstSessionFailure({ status: response.status, body }))
          throw new AuthCallbackError('exchange_failed')
        }
        const result = await response.json() as LoginResponse
        if (generation !== getAccountGeneration()) throw new AuthCallbackError('session_changed')
        void attempt?.challenge(method, 'success')
        if (!result.wasReactivated) {
          capturePreAccountFinished(method)
          setAuth(result)
          void attempt?.authenticated(method)
          ownedGeneration = getAccountGeneration()
        }
        return result
      })
      if (loginResponse.wasReactivated) {
        if (generation !== getAccountGeneration()) { reportFailure('session_changed'); return }
        accountBackGeneration.current = generation
        setAccountBack(loginResponse)
        setState('account')
        return
      }
      failureReason = 'profile_hydration_failed'
      await hydrateProfilePresentation()
      if (ownedGeneration !== getAccountGeneration()) { reportFailure('session_changed'); return }
      if (referralCode) {
        document.cookie = 'referral_code=;max-age=0;path=/;samesite=strict;secure'
      }
      const storedReturn = sessionStorage.getItem('auth_return_url')
      sessionStorage.removeItem('auth_return_url')
      const safeUrl = storedReturn?.startsWith('/') && !storedReturn.startsWith('//') ? storedReturn : '/'
      setRouteTransitionIntent('replace')
      router.push(safeUrl)
    }
    void complete().catch((error: unknown) => {
      if (failureReason === 'exchange_failed' && !(error instanceof AuthCallbackError)) {
        void attempt?.challenge(method, firstSessionFailure(error))
      }
      reportFailure(error instanceof AuthCallbackError ? error.reason : failureReason)
      if (ownedGeneration === getAccountGeneration()) setState('failed')
    })
  }, [apple, attempt, method, locale, params, pendingWebState, reportFailure, router, setAuth])

  async function continueAccount() {
    const expectedGeneration = accountBackGeneration.current
    if (!accountBack || loading || expectedGeneration === null) return
    if (expectedGeneration !== getAccountGeneration()) { reportFailure('session_changed'); return }
    setLoading(true)
    let ownedGeneration = expectedGeneration
    try {
      capturePreAccountFinished(provider)
      setAuth(accountBack)
      void attempt?.authenticated(provider)
      ownedGeneration = getAccountGeneration()
      await hydrateProfilePresentation()
      if (ownedGeneration !== getAccountGeneration()) { reportFailure('session_changed'); return }
      const storedReturn = sessionStorage.getItem('auth_return_url')
      sessionStorage.removeItem('auth_return_url')
      if (getCookieValue('referral_code')) {
        document.cookie = 'referral_code=;max-age=0;path=/;samesite=strict;secure'
      }
      setRouteTransitionIntent('replace')
      const safeUrl = storedReturn?.startsWith('/') && !storedReturn.startsWith('//') ? storedReturn : '/'
      router.push(safeUrl)
    } catch {
      reportFailure(ownedGeneration === getAccountGeneration() ? 'profile_hydration_failed' : 'session_changed')
      if (ownedGeneration === getAccountGeneration()) setState('failed')
    }
    finally { setLoading(false) }
  }

  if (appIntent) return <AppHandoff href={appIntent} />

  return <LoginContent callback={{ state, provider, errorKey: failureKey, onContinue: () => void continueAccount(), loading }} />
}
