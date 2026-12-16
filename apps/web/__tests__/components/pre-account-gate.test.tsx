import React from 'react'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

interface Sent { event: string; properties: Record<string, unknown> }

const route = vi.hoisted(() => ({ pathname: '/onboarding' }))
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }))

function decode(body: unknown): Sent[] {
  try {
    const raw = typeof body === 'string' ? body : gunzipSync(Buffer.from(body as ArrayBuffer)).toString('utf8')
    const parsed: unknown = JSON.parse(raw)
    const list = Array.isArray(parsed) ? parsed : (parsed as { batch?: unknown[] }).batch ?? [parsed]
    return list.filter((item): item is Sent => typeof (item as { event?: unknown }).event === 'string')
  } catch {
    return []
  }
}

const quiet = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (flow: 'onboarding' | 'sign_in', name: string) => ({ name: 'guided_flow_step_viewed' as const, properties: { flow, step: name, step_count: 5 } })
const ACCOUNT_ID = '4fb5053e-819d-4b49-9ce2-945e988469bf'

describe('web gate of the count before the account, with the real posthog-js client', () => {
  const requests: Array<{ url: string; events: Sent[] }> = []
  const sentEvents = () => requests.flatMap((request) => request.events)

  async function mount() {
    const { PostHogProvider } = await import('@/components/posthog-provider')
    return render(<PostHogProvider><div>Orbit</div></PostHogProvider>)
  }

  beforeEach(() => {
    vi.resetModules()
    requests.length = 0
    route.pathname = '/onboarding'
    localStorage.clear()
    sessionStorage.clear()
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'project-key')
    vi.stubGlobal('fetch', async (url: string | URL, init?: { body?: unknown }) => {
      requests.push({ url: String(url), events: decode(init?.body) })
      return new Response('{}', { status: 200 })
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('counts the opening, the steps and the finish of a signed-out visit, then stops when the account arrives', async () => {
    const posthog = await import('@/lib/posthog')
    const auth = await import('@/stores/auth-store')
    await mount()
    posthog.captureGuidedFlowEvent(step('onboarding', 'talk'))
    posthog.captureGuidedFlowEvent(step('sign_in', 'email'))
    await vi.waitFor(() => expect(sentEvents().map((event) => event.event)).toContain('pre_account_step_viewed'), { timeout: 15000 })
    posthog.capturePreAccountFinished('magic_code')
    await vi.waitFor(() => expect(sentEvents().some((event) => event.event === 'pre_account_finished')).toBe(true), { timeout: 15000 })
    await vi.waitFor(() => expect(sentEvents().filter((event) => event.event === 'pre_account_step_viewed')).toHaveLength(2), { timeout: 15000 })

    const events = sentEvents()
    expect([...events.map((event) => event.event)].sort((left, right) => left.localeCompare(right))).toEqual(['pre_account_finished', 'pre_account_opened', 'pre_account_step_viewed', 'pre_account_step_viewed'])
    expect(events.find((event) => event.event === 'pre_account_finished')?.properties.method).toBe('magic_code')
    expect(new Set(events.map((event) => event.properties.distinct_id)).size).toBe(1)
    expect(events.every((event) => event.properties.$process_person_profile === false)).toBe(true)
    for (const event of events) {
      expect(Object.keys(event.properties).filter((name) => /url|href|pathname|referr|host/i.test(name))).toEqual([])
    }
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(document.cookie).toBe('')

    auth.seedRenderedAccount(ACCOUNT_ID)
    requests.length = 0
    posthog.captureGuidedFlowEvent(step('onboarding', 'what'))
    await quiet(4000)
    expect(sentEvents().filter((event) => event.event.startsWith('pre_account_'))).toEqual([])
    expect(sentEvents().some((event) => JSON.stringify(event.properties).includes('4fb5053e'))).toBe(false)
  }, 40000)

  it('starts no client on a page of the signed-in app', async () => {
    route.pathname = '/'
    await mount()
    await quiet(4500)
    expect(requests).toEqual([])
    expect(localStorage.length).toBe(0)
    expect(document.cookie).toBe('')
  }, 20000)

  it('starts no client when the tab already holds an account', async () => {
    const auth = await import('@/stores/auth-store')
    auth.seedRenderedAccount(ACCOUNT_ID)
    localStorage.clear()
    requests.length = 0
    await mount()
    await quiet(4500)
    expect(sentEvents().filter((event) => event.event.startsWith('pre_account_'))).toEqual([])
  }, 20000)

  it('sends no request when the person turned analytics off', async () => {
    localStorage.setItem('analytics-opt-out', 'true')
    const posthog = await import('@/lib/posthog')
    await mount()
    posthog.captureGuidedFlowEvent(step('onboarding', 'talk'))
    posthog.capturePreAccountFinished('google')
    await quiet(4500)
    expect(requests).toEqual([])
    expect(Object.keys(localStorage)).toEqual(['analytics-opt-out'])
  }, 20000)
})
