import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Captured { url: string; events: Array<{ event: string; properties: Record<string, unknown> }> }

function decode(body: unknown): Array<{ event: string; properties: Record<string, unknown> }> {
  try {
    const raw = typeof body === 'string' ? body : gunzipSync(Buffer.from(body as ArrayBuffer)).toString('utf8')
    const parsed: unknown = JSON.parse(raw)
    const list = Array.isArray(parsed) ? parsed : (parsed as { batch?: unknown[] }).batch ?? [parsed]
    return list.filter((item): item is { event: string; properties: Record<string, unknown> } => typeof (item as { event?: unknown }).event === 'string')
  } catch {
    return []
  }
}

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (flow: 'onboarding' | 'sign_in', name: string) => ({ name: 'guided_flow_step_viewed' as const, properties: { flow, step: name, step_count: 5 } })

describe('web count before the account, with the real posthog-js client', () => {
  const requests: Captured[] = []

  beforeEach(() => {
    vi.resetModules()
    requests.length = 0
    localStorage.clear()
    sessionStorage.clear()
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'project-key')
    vi.stubGlobal('fetch', async (url: string | URL, init?: { body?: unknown }) => {
      requests.push({ url: String(url), events: decode(init?.body) })
      return new Response('{}', { status: 200 })
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  const sentEvents = () => requests.flatMap((request) => request.events)

  it('sends the opening and two steps under one random name and stores nothing', async () => {
    const analytics = await import('@/lib/pre-account-analytics')
    analytics.openPreAccount()
    await settle(300)
    analytics.preAccountSession.step(step('onboarding', 'intro'))
    analytics.preAccountSession.step(step('onboarding', 'what'))
    await settle(4000)
    const events = sentEvents().filter((event) => event.event.startsWith('pre_account_'))
    expect(events.map((event) => event.event)).toEqual(['pre_account_opened', 'pre_account_step_viewed', 'pre_account_step_viewed'])
    expect(new Set(events.map((event) => event.properties.distinct_id)).size).toBe(1)
    expect(events.every((event) => event.properties.$process_person_profile === false)).toBe(true)
    expect(events.every((event) => event.properties.platform === 'web')).toBe(true)
    expect(events.map((event) => event.properties.step)).toEqual([undefined, 'intro', 'what'])
    for (const event of events) {
      expect(Object.keys(event.properties).filter((name) => /url|href|pathname|referrer|email|account/i.test(name))).toEqual([])
    }
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
  })

  it('sends the finish with the method, then stops and stores nothing', async () => {
    const analytics = await import('@/lib/pre-account-analytics')
    analytics.openPreAccount({ announce: false })
    await settle(300)
    analytics.preAccountSession.finish('google')
    await settle(300)
    const finished = sentEvents().filter((event) => event.event === 'pre_account_finished')
    expect(finished).toHaveLength(1)
    expect(finished[0]?.properties.method).toBe('google')
    analytics.preAccountSession.step(step('onboarding', 'what'))
    await settle(4000)
    expect(sentEvents().filter((event) => event.event === 'pre_account_step_viewed')).toEqual([])
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')
  })

  it('sends nothing when analytics are off on the device', async () => {
    localStorage.setItem('analytics-opt-out', 'true')
    const analytics = await import('@/lib/pre-account-analytics')
    analytics.openPreAccount()
    analytics.preAccountSession.step(step('onboarding', 'intro'))
    analytics.preAccountSession.finish('apple')
    await settle(4000)
    expect(requests).toEqual([])
    expect(Object.keys(localStorage)).toEqual(['analytics-opt-out'])
  })

  it('gives a new random name at each opening', async () => {
    const analytics = await import('@/lib/pre-account-analytics')
    const names: unknown[] = []
    for (let run = 0; run < 2; run += 1) {
      requests.length = 0
      analytics.openPreAccount()
      await settle(300)
      analytics.preAccountSession.finish('magic_code')
      await settle(300)
      names.push(sentEvents().find((event) => event.event === 'pre_account_finished')?.properties.distinct_id)
    }
    expect(names[0]).toBeTruthy()
    expect(names[1]).toBeTruthy()
    expect(names[0]).not.toBe(names[1])
  })

  it('stops with no event when an account arrives, and the main client takes over', async () => {
    const analytics = await import('@/lib/pre-account-analytics')
    const main = await import('@/lib/posthog')
    analytics.openPreAccount()
    await settle(300)
    requests.length = 0
    main.identifyPostHogUser('4fb5053e-819d-4b49-9ce2-945e988469bf')
    main.captureGuidedFlowEvent(step('onboarding', 'what'))
    await settle(4000)
    expect(sentEvents().filter((event) => event.event === 'pre_account_step_viewed' && event.properties.step === 'what')).toEqual([])
    expect(sentEvents().some((event) => JSON.stringify(event.properties).includes('4fb5053e'))).toBe(false)
  })
})
