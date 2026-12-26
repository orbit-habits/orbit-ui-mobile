import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { MARKETING_CONSENT_MILESTONE_KEY } from '@orbit/shared/stores'
import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { useAuthStore } from '@/stores/auth-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { press, renderNavigation } from '../ui/navigation-render'

vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))

let client: QueryClient
let writes: unknown[]

const cachedConsent = () => client.getQueryData<{ marketingEmailConsent: boolean | null }>(profileKeys.detail())?.marketingEmailConsent

async function wait(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
}

async function openPrompt() {
  const tree = renderNavigation(
    <QueryClientProvider client={client}>
      <MarketingConsentPrompt suppressed={false} />
    </QueryClientProvider>,
  )
  await act(async () => {
    useEngagementPromptStore.getState().armConsentPrompt(MARKETING_CONSENT_MILESTONE_KEY)
    await Promise.resolve()
  })
  await wait(SETTLE_DELAY_MS)
  expect(tree.hosts().filter((node) => node.props.testID === 'moment-overlay')).toHaveLength(1)
  expect(cachedConsent()).toBeNull()
  return tree
}

async function pressHost(tree: Awaited<ReturnType<typeof openPrompt>>, prop: 'accessibilityLabel' | 'testID', value: string) {
  await act(async () => {
    press(tree.hosts().find((node) => node.props[prop] === value)!)
    await Promise.resolve()
  })
  await wait(1000)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  writes = []
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') {
      writes.push([init.method, new URL(input).pathname, JSON.parse(init.body as string)])
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    return Promise.resolve(Response.json(createMockProfile({ marketingEmailConsent: null })))
  })
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true })
  useEngagementPromptStore.setState({ promptedMilestoneKeys: [], lastPromptedAtIso: null, armedPrompt: null })
})

afterEach(() => {
  client.clear()
  useAuthStore.setState(useAuthStore.getInitialState())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('MarketingConsentPrompt close control (mobile)', () => {
  it('takes the sheet away with no answer', async () => {
    const tree = await openPrompt()
    expect(tree.hosts().filter((node) => node.props.testID === 'moment-overlay')[0]!.props.accessibilityLabel).toBe('marketingConsent.prompt.title')

    await pressHost(tree, 'accessibilityLabel', 'common.close')

    expect(tree.hosts().filter((node) => node.props.testID === 'moment-overlay')).toHaveLength(0)
    expect(writes).toEqual([])
    expect(cachedConsent()).toBeNull()
    tree.unmount()
  })

  it('sends the answer that Decline gives over the same boundary', async () => {
    const tree = await openPrompt()

    await pressHost(tree, 'testID', 'button-ghost-sm')

    expect(writes).toEqual([['PUT', API.profile.marketingConsent, { enabled: false }]])
    tree.unmount()
  })
})
