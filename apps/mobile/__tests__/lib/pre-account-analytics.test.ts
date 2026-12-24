import { beforeEach, describe, expect, it, vi } from 'vitest'

interface FakeClient {
  key: string
  options: Record<string, unknown>
  captured: [string, Record<string, unknown>][]
  calls: string[]
}

const sdk = vi.hoisted(() => ({ clients: [] as FakeClient[] }))
const storage = vi.hoisted(() => ({
  getItem: (_key: string): Promise<string | null> => Promise.resolve(null),
  setItem: (_key: string, _value: string): Promise<void> => Promise.resolve(),
}))
const stored = vi.hoisted(() => ({ value: null as string | null, openedBefore: null as string | null }))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => Promise.resolve({ 'analytics-opt-out': stored.value, 'opened-before': stored.openedBefore }[key] ?? null),
    setItem: (key: string, value: string) => {
      if (key === 'opened-before') stored.openedBefore = value
      return storage.setItem(key, value)
    },
  },
}))
vi.mock('posthog-react-native', () => ({
  PostHog: class implements FakeClient {
    captured: [string, Record<string, unknown>][] = []
    calls: string[] = []
    constructor(readonly key: string, readonly options: Record<string, unknown>) { sdk.clients.push(this) }
    identify() {}
    screen = async () => {}
    optIn = async () => {}
    optOut = async () => {}
    capture(name: string, properties: Record<string, unknown>) { this.captured.push([name, properties]); return Promise.resolve() }
    flush() { this.calls.push('flush'); return Promise.resolve() }
    reset() { this.calls.push('reset') }
    shutdown() { this.calls.push('shutdown'); return Promise.resolve() }
  },
  PostHogProvider: ({ children }: { children: unknown }) => children,
}))

const flowStep = (flow: 'onboarding' | 'sign_in', step: string) => ({ name: 'guided_flow_step_viewed' as const, properties: { flow, step, step_count: 5 } })
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
const memoryClients = () => sdk.clients.filter((client) => client.options.persistence === 'memory')

async function load() {
  vi.resetModules()
  const analytics = await import('@/lib/posthog')
  const preAccount = await import('@/lib/pre-account-analytics')
  return { analytics, preAccount }
}

describe('mobile count before the account', () => {
  beforeEach(() => {
    sdk.clients.length = 0
    stored.value = null
    stored.openedBefore = null
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'project-key')
  })

  it('counts the opening and two steps on one in-memory client with no person profile', async () => {
    const { analytics, preAccount } = await load()
    preAccount.openPreAccount()
    await settle()
    analytics.captureGuidedFlowEvent(flowStep('onboarding', 'intro'))
    analytics.captureGuidedFlowEvent(flowStep('onboarding', 'what'))
    analytics.captureGuidedFlowEvent({ name: 'guided_flow_step_viewed', properties: { flow: 'habit_create', step: 'what', step_count: 3 } })
    const [client, ...others] = memoryClients()
    expect(others).toEqual([])
    expect(client?.key).toBe('project-key')
    expect(client?.options).toMatchObject({ persistence: 'memory', personProfiles: 'never', flushAt: 1, enableSessionReplay: false })
    expect(client?.captured.map(([name]) => name)).toEqual(['pre_account_opened', 'pre_account_step_viewed', 'pre_account_step_viewed'])
    expect(client?.captured[1]?.[1]).toMatchObject({ flow: 'onboarding', step: 'intro', platform: expect.any(String), app_version: expect.any(String) })
    for (const [, properties] of client?.captured ?? []) {
      expect(Object.keys(properties).filter((name) => /email|account|user|text/i.test(name))).toEqual([])
    }
  })

  it('sends the finish with the method, stops the client, and the account events go to the main client', async () => {
    const { analytics, preAccount } = await load()
    preAccount.openPreAccount()
    await settle()
    analytics.capturePreAccountFinished('apple')
    analytics.identifyPostHogUser('4fb5053e-819d-4b49-9ce2-945e988469bf')
    analytics.captureGuidedFlowEvent(flowStep('onboarding', 'what'))
    await settle()
    const [client] = memoryClients()
    expect(client?.captured.map(([name]) => name)).toEqual(['pre_account_opened', 'pre_account_finished'])
    expect(client?.captured[1]?.[1]).toMatchObject({ method: 'apple' })
    expect(client?.calls).toEqual(['flush', 'reset', 'shutdown'])
    const main = sdk.clients.find((candidate) => candidate.options.persistence !== 'memory')
    expect(main?.captured.some(([name]) => name.startsWith('pre_account_'))).toBe(false)
  })

  it('makes no client and sends nothing when analytics are off on the device', async () => {
    stored.value = 'true'
    const { analytics, preAccount } = await load()
    preAccount.openPreAccount()
    analytics.captureGuidedFlowEvent(flowStep('onboarding', 'intro'))
    analytics.capturePreAccountFinished('google')
    await settle()
    expect(memoryClients()).toEqual([])
    expect(stored.openedBefore).toBeNull()
  })

  it('makes a new client, and so a new random name, at each opening of the app', async () => {
    const first = await load()
    first.preAccount.openPreAccount()
    await settle()
    const second = await load()
    second.preAccount.openPreAccount()
    await settle()
    expect(memoryClients()).toHaveLength(2)
    expect(memoryClients()[0]).not.toBe(memoryClients()[1])
    expect(memoryClients().map((client) => client.captured[0]?.[1].first)).toEqual([true, false])
  })
})
