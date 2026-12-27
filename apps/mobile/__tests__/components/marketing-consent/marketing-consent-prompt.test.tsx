import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { MARKETING_CONSENT_MILESTONE_KEY } from '@orbit/shared/stores'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { createMarketingConsentTestState } from '@/__tests__/support/marketing-consent-doubles'
import {
  createEngagementPromptRenderer,
  findPromptNodesByType as findByType,
  resetEngagementPromptStores as resetStores,
} from '@/__tests__/support/engagement-prompt-harness'

const consentState = vi.hoisted(() => ({ current: null as ReturnType<typeof createMarketingConsentTestState> | null }))
function getConsentState() {
  consentState.current ??= createMarketingConsentTestState()
  return consentState.current
}

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: (input: unknown) => getConsentState().performQueuedApiMutation(input) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: getConsentState().profile, patchProfile: getConsentState().patchProfile }) }))
vi.mock('@tanstack/react-query', async () => ({
  useMutation: (await import('@/__tests__/support/marketing-consent-doubles')).createOptimisticBooleanUseMutationMock(),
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
vi.mock('@/components/ui/pill-button', async () => ({
  PillButton: (await import('@/__tests__/support/engagement-prompt-harness')).renderPillButtonStub,
}))

const promptRenderer = createEngagementPromptRenderer()
const { TestRenderer } = promptRenderer

describe('MarketingConsentPrompt (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetStores()
    getConsentState().reset()
  })

  afterEach(() => {
    promptRenderer.unmount()
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  const render = () => promptRenderer.mount(<MarketingConsentPrompt suppressed={false} />)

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

    expect(getConsentState().performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'setMarketingConsent',
        scope: 'profile',
        payload: { enabled: true },
        dedupeKey: 'profile-marketing-consent',
      }),
    )
    expect(getConsentState().patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: true })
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

    expect(getConsentState().performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({ payload: { enabled: false } }),
    )
    expect(getConsentState().patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: false })
  })
})
