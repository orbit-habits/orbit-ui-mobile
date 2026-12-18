import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import { press, renderNavigation } from '../ui/navigation-render'

vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))

async function wait(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn())
  useReferralPromptStore.setState({ promptedMilestoneKeys: [], lastPromptedAtIso: null, armedPrompt: null })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ReferralPrompt close control (mobile)', () => {
  it('names the sheet by its title, and takes it away with no referral drawer and no request', async () => {
    const tree = renderNavigation(
      <QueryClientProvider client={new QueryClient()}>
        <ReferralPrompt suppressed={false} />
      </QueryClientProvider>,
    )
    await act(async () => {
      useReferralPromptStore.getState().armReferralPrompt('level-3')
      await Promise.resolve()
    })
    await wait(SETTLE_DELAY_MS)
    const sheets = () => tree.hosts().filter((node) => node.props.testID === 'prompt-sheet')
    expect(sheets()).toHaveLength(1)
    expect(tree.hosts().filter((node) => node.props.children === 'referral.prompt.levelTitle:{"level":3}')).toHaveLength(1)
    expect(tree.hosts().filter((node) => node.props.accessibilityLabel === 'referral.prompt.levelTitle:{"level":3}' && (node.props as { accessible?: boolean }).accessible === true)).toHaveLength(1)

    await act(async () => {
      press(tree.hosts().find((node) => node.props.accessibilityLabel === 'common.close')!)
      await Promise.resolve()
    })
    await wait(1000)

    expect(sheets()).toHaveLength(0)
    expect(tree.hosts().filter((node) => node.props.children === 'referral.prompt.levelTitle:{"level":3}')).toHaveLength(0)
    expect(globalThis.fetch).not.toHaveBeenCalled()
    tree.unmount()
  })
})
