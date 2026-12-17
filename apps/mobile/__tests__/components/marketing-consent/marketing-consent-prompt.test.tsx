import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import { MARKETING_CONSENT_MILESTONE_KEY } from '@orbit/shared/stores'
import { expectStackedSheetActions, sheetActionsUseActionPair, sheetSlotButtons } from '@/__tests__/support/sheet-slots'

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

vi.mock('@/lib/theme', () => ({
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

function findByType(tree: RenderedTree, typeName: string) {
  return tree.root.findAll((node) => node.type === typeName)
}

function resetStores() {
  useReferralPromptStore.setState({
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
      useReferralPromptStore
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
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
  })

  it('does not render when a different kind is armed', async () => {
    const tree = await render()
    await TestRenderer.act(async () => {
      useReferralPromptStore.getState().armReferralPrompt('level-3')
      await Promise.resolve()
    })
    await settle()
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
  })

  it('shows after the settle delay and records markEngagementPrompted', async () => {
    const tree = await renderArmed()
    expect(findByType(tree, 'Sheet')).toHaveLength(0)

    await settle()

    expect(findByType(tree, 'Sheet')).toHaveLength(1)
    expect(useReferralPromptStore.getState().promptedMilestoneKeys).toContain(
      MARKETING_CONSENT_MILESTONE_KEY,
    )
  })

  it('pins Accept and Decline in the sheet footer, never in the scrolling body', async () => {
    const tree = await renderArmed()
    await settle()

    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['marketingConsent.prompt.accept', 'marketingConsent.prompt.decline'])
    expectStackedSheetActions(tree.root)
    expect(sheetActionsUseActionPair(tree.root)).toBe(true)
    expect(sheetSlotButtons(tree.root, 'SheetBody')).toEqual([])
  })

  it('shows Orbit in Parado, the title and the sentence in the sheet', async () => {
    const tree = await renderArmed()
    await settle()
    const content = tree.root.findAll((node: any) => typeof node.type === 'string' && node.props.testID === 'prompt-sheet')[0] as any
    const mascots = content.findAll((node: any) => typeof node.type === 'string' && node.props['data-orbit-face'] === 'rig')
    expect(mascots.map((node: any) => node.props['data-orbit-state'])).toEqual(['parado'])
    for (const text of ['marketingConsent.prompt.title', 'marketingConsent.prompt.body']) {
      expect(content.findAll((node: any) => typeof node.type === 'string' && node.props.children === text)).toHaveLength(1)
    }
  })

  it('names the sheet by its title, and the close control takes it away with no answer', async () => {
    const tree = await renderArmed()
    await settle()
    expect(findByType(tree, 'Sheet').map((node) => node.props.accessibleTitle)).toEqual(['marketingConsent.prompt.title'])

    const [close] = tree.root.findAll((node) => node.props.accessibilityLabel === 'attempt-dismiss')
    await TestRenderer.act(async () => {
      close!.props.onPress?.()
      await Promise.resolve()
    })

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
    expect(performQueuedApiMutation).not.toHaveBeenCalled()
    expect(patchProfile).not.toHaveBeenCalled()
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

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
  })

  it('waits for an open sheet before offering consent', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = await renderArmed()
    await settle()
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
    expect(useReferralPromptStore.getState().promptedMilestoneKeys).not.toContain(MARKETING_CONSENT_MILESTONE_KEY)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    await settle()
    expect(findByType(tree, 'Sheet')).toHaveLength(1)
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
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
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
