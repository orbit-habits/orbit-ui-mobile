import type { CaptureResult } from 'posthog-js'
import {
  createPreAccountSession,
  type PreAccountEvent,
  type PreAccountSession,
  type PreAccountTransport,
} from '@orbit/shared/utils'
import { setPreAccountRelay } from '@/lib/posthog'

const PREFERENCE_KEY = 'analytics-opt-out'
const URL_PROPERTY = /url|href|pathname|referr|host/i

function readAnalyticsOptOut(): boolean {
  try {
    return localStorage.getItem(PREFERENCE_KEY) === 'true'
  } catch {
    return true
  }
}

function dropUrlProperties(event: CaptureResult | null): CaptureResult | null {
  if (!event) return null
  return {
    ...event,
    properties: Object.fromEntries(Object.entries(event.properties).filter(([name]) => !URL_PROPERTY.test(name))),
    $set: undefined,
    $set_once: undefined,
  }
}

function afterInteractive(): Promise<void> {
  return new Promise((resolve) => {
    const idle = () => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 4000 })
      else setTimeout(resolve, 1)
    }
    if (document.readyState === 'complete') idle()
    else window.addEventListener('load', idle, { once: true })
  })
}

async function connectWebTransport(): Promise<PreAccountTransport | null> {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!key) return null
  await afterInteractive()
  const { default: posthog } = await import('posthog-js')
  const client = posthog.init(key, {
    api_host: '/ingest',
    ui_host: 'https://us.posthog.com',
    persistence: 'memory',
    person_profiles: 'never',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_performance: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_exceptions: false,
    rageclick: false,
    save_referrer: false,
    save_campaign_params: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_conversations: true,
    disable_product_tours: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    advanced_disable_feature_flags: true,
    before_send: dropUrlProperties,
  }, 'pre_account')
  client.reset()
  let stopped = false
  const platform = { platform: 'web', app_version: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA ?? 'unknown' }
  return {
    capture: (event: PreAccountEvent, options) => {
      if (stopped) return
      client.capture(event.name, { ...event.properties, ...platform }, options?.instant ? { send_instantly: true } : undefined)
    },
    stop: () => {
      stopped = true
      client.reset()
    },
  }
}

/** The count before the account. This module loads on demand after the page is interactive, so the first page keeps its script budget. The client drops every address property, because the return from a sign-in holds a code in its address, and a second opening in one page resets the named instance to get a new random name. */
export const preAccountSession: PreAccountSession = createPreAccountSession({
  isOptedOut: readAnalyticsOptOut,
  connect: connectWebTransport,
})

/** Starts the count of this opening, and joins it to the steps that the guided flows report. */
export function openPreAccount(options?: { announce?: boolean }): void {
  preAccountSession.open(options)
  setPreAccountRelay(preAccountSession)
}
