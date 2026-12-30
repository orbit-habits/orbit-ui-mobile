'use client'

import { firstSession } from '@/lib/first-session'
import { mediaQueryMatches } from '@/lib/media-query'

import type { CaptureResult } from 'posthog-js'
import { markGuidedFlowCompleted, type GuidedFlowEvent, type GuidedFlowId, type PreAccountSignInMethod } from '@orbit/shared/utils'

type PostHogClient = typeof import('posthog-js')['default']

const URL_PROPERTY = /url|href|pathname|referrer/i
const CREDENTIAL_PARAMETERS = new Set(['code', 'state', 'access_token', 'refresh_token', 'provider_token'])

function isSensitiveUrl(value: string): boolean {
  try {
    const url = new URL(value, 'https://useorbit.org')
    if (/\/auth-callback\/?$/.test(url.pathname)) return true
    const fragment = url.hash.slice(1)
    if (/\/auth-callback(?:\?|$)/.test(fragment)) return true
    const fragmentParameters = new URLSearchParams(fragment.includes('?') ? fragment.split('?')[1] : fragment)
    return [...url.searchParams.keys(), ...fragmentParameters.keys()]
      .some((name) => CREDENTIAL_PARAMETERS.has(name.toLowerCase()))
  } catch {
    return /(?:[?#&])(?:code|state|access_token|refresh_token|provider_token)=/i.test(value)
  }
}

function scrubUrlProperties(value: unknown, propertyName = ''): unknown {
  if (typeof value === 'string' && URL_PROPERTY.test(propertyName)) {
    return value.split(/[?#]/, 1)[0]
  }
  if (Array.isArray(value)) return value.map((item) => scrubUrlProperties(item, propertyName))
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, scrubUrlProperties(item, name)]))
  }
  return value
}

function containsSensitiveUrl(value: unknown, propertyName = ''): boolean {
  if (typeof value === 'string') return URL_PROPERTY.test(propertyName) && isSensitiveUrl(value)
  if (Array.isArray(value)) return value.some((item) => containsSensitiveUrl(item, propertyName))
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    return Object.entries(value).some(([name, item]) => containsSensitiveUrl(item, name))
  }
  return false
}

function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event || !identityReady || !analyticsEnabled || isSensitiveUrl(globalThis.location.href)) return null
  if (containsSensitiveUrl(event.properties) || containsSensitiveUrl(event.$set) || containsSensitiveUrl(event.$set_once)) return null
  return {
    ...event,
    properties: {
      ...scrubUrlProperties(event.properties) as CaptureResult['properties'],
      display_mode: mediaQueryMatches('(display-mode: standalone)') ? 'standalone' : 'browser',
    },
    $set: event.$set ? scrubUrlProperties(event.$set) as CaptureResult['$set'] : undefined,
    $set_once: event.$set_once ? scrubUrlProperties(event.$set_once) as CaptureResult['$set_once'] : undefined,
  }
}

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
const PREFERENCE_KEY = 'analytics-opt-out'
function readAnalyticsOptOut(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    return localStorage.getItem(PREFERENCE_KEY) === 'true'
  } catch {
    return true
  }
}
let posthog: PostHogClient | null = null
let loading: Promise<PostHogClient | null> | null = null
let initialized = false
let analyticsEnabled = false
let serverEnabled = false
let optedOut = readAnalyticsOptOut()
const preferenceListeners = new Set<() => void>()
let accountId: string | null = null
let pendingEvents: Array<'habit_logged' | 'pwa_installed'> = []
let pendingReset = false
let identityReady = false

export interface PreAccountRelay {
  step: (event: GuidedFlowEvent) => void
  finish: (method: PreAccountSignInMethod) => void
  close: () => void
}

const PRE_ACCOUNT_BACKLOG_LIMIT = 24
let preAccountRelay: PreAccountRelay | null = null
let preAccountBacklog: GuidedFlowEvent[] | null = null
let preAccountPendingFinish: PreAccountSignInMethod | null = null

/** A person with no account is here. The steps wait until the count before the account loads. */
export function expectPreAccount(): void {
  preAccountBacklog ??= []
}

export function setPreAccountRelay(relay: PreAccountRelay | null): void {
  preAccountRelay = relay
  if (!relay) return
  for (const event of preAccountBacklog?.splice(0) ?? []) relay.step(event)
  if (preAccountPendingFinish) relay.finish(preAccountPendingFinish)
  preAccountPendingFinish = null
}

export function endPreAccount(): void {
  preAccountBacklog = null
  preAccountPendingFinish = null
  preAccountRelay?.close()
  preAccountRelay = null
}

/** The sign-in gave an account. Call it before the account is set, so the count ends with its method. */
export function capturePreAccountFinished(method: PreAccountSignInMethod): void {
  if (preAccountRelay) preAccountRelay.finish(method)
  else if (preAccountBacklog) preAccountPendingFinish = method
}

function activatePostHog(client: PostHogClient): void {
  if (!analyticsEnabled) {
    client.opt_out_capturing()
    return
  }
  const shouldReset = pendingReset || (!identityReady && !accountId)
    || (accountId !== null && client.get_distinct_id() !== accountId)
  identityReady = false
  if (shouldReset) client.reset()
  pendingReset = false
  if (accountId) client.identify(accountId)
  identityReady = true
  client.opt_in_capturing({ captureEventName: false })
}

export async function applyPostHogGate(enabled: boolean): Promise<void> {
  serverEnabled = enabled
  analyticsEnabled = enabled && !optedOut
  if (!key) return
  if (!analyticsEnabled) {
    pendingEvents = []
    posthog?.opt_out_capturing()
    return
  }

  if (posthog) {
    activatePostHog(posthog)
    return
  }

  loading ??= import('posthog-js').then((module) => module.default).catch(() => {
    loading = null
    analyticsEnabled = false
    pendingEvents = []
    return null
  })
  const client = await loading
  if (!client) return
  if (!serverEnabled || optedOut) return
  if (!initialized) {
    client.init(key, {
      api_host: '/ingest',
      ui_host: 'https://us.posthog.com',
      autocapture: false,
      capture_pageview: 'history_change',
      capture_performance: { web_vitals: true },
      cross_subdomain_cookie: true,
      disable_session_recording: true,
      opt_out_capturing_by_default: true,
      before_send: beforeSend,
      loaded: () => activatePostHog(client),
    })
    posthog = client
    initialized = true
    for (const event of pendingEvents) client.capture(event)
    pendingEvents = []
    return
  }

  activatePostHog(client)
}

export function getAnalyticsOptOut(): boolean {
  return optedOut
}

export function subscribeAnalyticsOptOut(listener: () => void): () => void {
  preferenceListeners.add(listener)
  return () => { preferenceListeners.delete(listener) }
}

export async function setAnalyticsOptOut(next: boolean): Promise<void> {
  localStorage.setItem(PREFERENCE_KEY, String(next))
  optedOut = next
  if (next) {
    void firstSession?.stop()
    endPreAccount()
  }
  preferenceListeners.forEach((listener) => listener())
  await applyPostHogGate(serverEnabled)
}

export function identifyPostHogUser(userId: string): void {
  endPreAccount()
  const previousAccountId = accountId
  accountId = userId.toLowerCase()
  if (posthog && analyticsEnabled) {
    if (previousAccountId && previousAccountId !== accountId) {
      identityReady = false
      posthog.reset()
    }
    posthog.identify(accountId)
    identityReady = true
  }
}

export function resetPostHogUser(): void {
  if (accountId) void firstSession?.stop()
  accountId = null
  pendingEvents = []
  pendingReset = true
  if (!posthog) return
  identityReady = false
  posthog.reset()
  pendingReset = false
  identityReady = true
  if (analyticsEnabled) posthog.opt_in_capturing({ captureEventName: false })
  else posthog.opt_out_capturing()
}

export function captureHabitLogged(): void {
  if (!key || !analyticsEnabled) return
  if (posthog) posthog.capture('habit_logged')
  else pendingEvents.push('habit_logged')
}

export function capturePwaInstalled(): void {
  if (!key || !analyticsEnabled) return
  if (posthog) posthog.capture('pwa_installed')
  else pendingEvents.push('pwa_installed')
}

export function captureGuidedFlowEvent(event: GuidedFlowEvent): void {
  if (preAccountRelay) preAccountRelay.step(event)
  else if (preAccountBacklog && preAccountBacklog.length < PRE_ACCOUNT_BACKLOG_LIMIT) preAccountBacklog.push(event)
  if (!key || !analyticsEnabled) return
  if (posthog) posthog.capture(event.name, event.properties)
}

/** A flow reached its result. It also tells the flow shell that the flow was not abandoned. */
export function captureGuidedFlowCompleted(flow: GuidedFlowId, stepCount: number, usedAiRead: boolean): void {
  markGuidedFlowCompleted(flow)
  captureGuidedFlowEvent({ name: 'guided_flow_completed', properties: { flow, step_count: stepCount, used_ai_read: usedAiRead } })
}
