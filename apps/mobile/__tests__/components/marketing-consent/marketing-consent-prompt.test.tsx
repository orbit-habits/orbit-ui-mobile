import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { MARKETING_CONSENT_MILESTONE_KEY } from '@orbit/shared/stores'
import { PromptMoment } from '@/components/pro/prompt-moment'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}))

const performQueuedApiMutation = vi.fn().mockResolvedValue(undefined)
vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: (input: unknown) => performQueuedApiMutation(input),
}))

const patchProfile = vi.fn()
let profileValue: { marketingEmailConsent: boolean | null } | undefined
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: profileValue, patchProfile }),
}))

vi.mock('@tanstack/react-query', () => ({
  useMutation: (options: {
    mutationFn: (vars: boolean) => Promise<unknown>
    onMutate?: (vars: boolean) => unknown
    onError?: (err: unknown, vars: boolean, ctx: unknown) => void
  }) => ({
    isPending: false,
    mutate: (vars: boolean) => {
      const ctx = options.onMutate?.(vars)
      Promise.resolve(options.mutationFn(vars)).catch((err) =>
        options.onError?.(err, vars, ctx),
      )
    },
  }),
}))

vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))

vi.mock('@/lib/theme', async (original) => ({ ...await original<typeof import('@/lib/theme')>(),
  createTokensV2: () =>
    new Proxy({}, { get: () => '#ffffff' }) as Record<string, string>,
  tintFromPrimary: () => 'rgba(0,0,0,0.15)',
}))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('PillButtonStub', { ...props, onPress: props.onClick, accessibilityLabel: props.accessibleName ?? (typeof children === 'string' ? children : undefined) }, children),
}))

const TestRenderer = require('react-test-renderer')

type RenderedNode = {
  type: unknown
  props: { onPress?: () => void; accessibilityLabel?: string } & Record<
    string,
    unknown
  >
}
type RenderedTree = {
  root: { findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[] }
  unmount: () => void
}

let currentTree: RenderedTree | null = null

function findByType(tree: RenderedTree, typeName: unknown) {
  return tree.root.findAll((node) => node.type === typeName)
}

function resetStores() {
  useEngagementPromptStore.setState({
    promptedMilestoneKeys: [],
    lastPromptedAtIso: null,
    homeEntryDismissed: false,
    armedPrompt: null,
  })
  useUIStore.setState({ activeCelebration: null, queuedCelebrations: [], openOverlayIds: [] })
}

describe('MarketingConsentPrompt (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetStores()
    patchProfile.mockClear()
    performQueuedApiMutation.mockClear()
    profileValue = { marketingEmailConsent: null }
  })

  afterEach(() => {
    if (currentTree) {
      TestRenderer.act(() => currentTree!.unmount())
      currentTree = null
    }
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  async function render() {
    await TestRenderer.act(async () => {
      currentTree = TestRenderer.create(<MarketingConsentPrompt suppressed={false} />)
      await Promise.resolve()
    })
    return currentTree!
  }

  async function renderArmed() {
    const tree = await render()
    await TestRenderer.act(async () => {
      useEngagementPromptStore
        .getState()
        .armConsentPrompt(MARKETING_CONSENT_MILESTONE_KEY)
      await Promise.resolve()
    })
    return tree
  }

  async function settle() {
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
  }

  it('renders nothing when no consent prompt is armed', async () => {
    const tree = await render()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('does not render when a different kind is armed', async () => {
    const tree = await render()
    await TestRenderer.act(async () => {
      useEngagementPromptStore.getState().armReferralPrompt('level-3')
      await Promise.resolve()
    })
    await settle()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('shows after the settle delay and records markEngagementPrompted', async () => {
    const tree = await renderArmed()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)

    await settle()

    expect(findByType(tree, PromptMoment)).toHaveLength(1)
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toContain(
      MARKETING_CONSENT_MILESTONE_KEY,
    )
  })

  it('offers Accept first and Decline after it, both in the moment', async () => {
    const tree = await renderArmed()
    await settle()

    const labels = findByType(tree, 'PillButtonStub').map((node) => node.props.accessibilityLabel)
    expect(labels).toEqual(['marketingConsent.prompt.accept', 'marketingConsent.prompt.decline'])
  })

  it('names the moment by its title and shows the title and the sentence', async () => {
    const tree = await renderArmed()
    await settle()
    const [moment] = findByType(tree, PromptMoment)
    expect(moment!.props.title).toBe('marketingConsent.prompt.title')
    expect(moment!.props.sentence).toBe('marketingConsent.prompt.body')
    const overlay = tree.root.findAll((node: any) => typeof node.type === 'string' && node.props.testID === 'moment-overlay')
    expect(overlay).toHaveLength(1)
    expect(overlay[0]!.props.accessibilityLabel).toBe('marketingConsent.prompt.title')
  })

  it('uses a ghost pill for Decline', async () => {
    const tree = await renderArmed()
    await settle()
    const quiet = tree.root.findAll((node: any) =>
      typeof node.type === 'string' && node.props.accessibilityLabel === 'marketingConsent.prompt.decline')[0]!
    expect(quiet.props.variant).toBe('ghost')
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('streak', { streak: 7 })
    const tree = await renderArmed()

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('waits for an open sheet before offering consent', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = await renderArmed()
    await settle()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).not.toContain(MARKETING_CONSENT_MILESTONE_KEY)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    await settle()
    expect(findByType(tree, PromptMoment)).toHaveLength(1)
  })

  it('opts in through the offline queue and patches the profile on accept', async () => {
    const tree = await renderArmed()
    await settle()

    const accept = findByType(tree, 'PillButtonStub').find((node) => node.props.variant !== 'ghost')
    await TestRenderer.act(async () => {
      ;(accept!.props.onClick as (() => void) | undefined)?.()
      await Promise.resolve()
    })

    expect(performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'setMarketingConsent',
        scope: 'profile',
        payload: { enabled: true },
        dedupeKey: 'profile-marketing-consent',
      }),
    )
    expect(patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: true })
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('opts out through the offline queue on decline', async () => {
    const tree = await renderArmed()
    await settle()

    const [decline] = tree.root.findAll(
      (node) => node.props.accessibilityLabel === 'marketingConsent.prompt.decline',
    )
    await TestRenderer.act(async () => {
      decline!.props.onPress?.()
      await Promise.resolve()
    })

    expect(performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { enabled: false } }),
    )
    expect(patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: false })
  })
})
