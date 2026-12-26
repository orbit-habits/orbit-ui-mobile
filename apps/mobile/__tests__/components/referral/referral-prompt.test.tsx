import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import { renderedText } from '../../support/react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { PromptMoment } from '@/components/pro/prompt-moment'

const rewardState = vi.hoisted(() => ({ locale: '', stats: undefined as { rewardType?: string; proDaysPerReferral?: number; discountPercent?: number } | undefined }))
const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({ resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } }, lng: 'en', fallbackLng: 'en', initAsync: false })
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => rewardState.locale ? testI18n.getFixedT(rewardState.locale)(key, params) : key, i18n: { language: rewardState.locale || 'en' } }) }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ getQueryData: () => rewardState.stats ? { stats: rewardState.stats } : undefined }) }))

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/referral/referral-drawer', () => ({
  ReferralDrawer: ({ open }: { open: boolean; onClose?: () => void }) =>
    open ? React.createElement('ReferralDrawerOpen', {}) : null,
}))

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

describe('ReferralPrompt (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers(); rewardState.locale = ''; rewardState.stats = undefined
    resetStores()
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
      currentTree = TestRenderer.create(<ReferralPrompt suppressed={false} />)
      await Promise.resolve()
    })
    return currentTree!
  }

  async function renderArmed(milestoneKey: string) {
    const tree = await render()
    await TestRenderer.act(async () => {
      useEngagementPromptStore.getState().armReferralPrompt(milestoneKey)
      await Promise.resolve()
    })
    return tree
  }

  it('renders nothing when no milestone is armed', async () => {
    const tree = await render()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('shows the prompt after the settle delay and marks it prompted', async () => {
    const tree = await renderArmed('streak-7')
    expect(findByType(tree, PromptMoment)).toHaveLength(0)

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(1)
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toContain(
      'streak-7',
    )
  })

  it('offers the invite first and Later after it, with the title and the sentence', async () => {
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    expect(findByType(tree, 'PillButtonStub').map((node) => node.props.accessibilityLabel)).toEqual(['referral.prompt.cta', 'referral.prompt.later'])
    const [moment] = findByType(tree, PromptMoment)
    expect(moment!.props.title).toBe('referral.prompt.streakTitle')
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('streak', { streak: 7 })
    const tree = await renderArmed('streak-7')

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('waits for another sheet to close before offering a referral', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(findByType(tree, PromptMoment)).toHaveLength(0)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(findByType(tree, PromptMoment)).toHaveLength(1)
  })

  it('stays hidden and clears the arm when the milestone was already prompted', async () => {
    useEngagementPromptStore.setState({ promptedMilestoneKeys: ['streak-7'] })
    const tree = await renderArmed('streak-7')

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
  })

  it('does not render when a milestone-share prompt is armed', async () => {
    const tree = await render()
    await TestRenderer.act(async () => {
      useEngagementPromptStore.getState().armMilestoneSharePrompt('share-streak-7')
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('opens the drawer from the CTA', async () => {
    const tree = await renderArmed('level-3')
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    const cta = findByType(tree, 'PillButtonStub').find((node) => node.props.variant !== 'ghost')
    await TestRenderer.act(async () => {
      ;(cta!.props.onClick as (() => void) | undefined)?.()
      await Promise.resolve()
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(findByType(tree, 'ReferralDrawerOpen')).toHaveLength(1)
  })

  it('dismisses without opening the drawer from "maybe later"', async () => {
    const tree = await renderArmed('streak-30')
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    const [later] = tree.root.findAll(
      (node) => node.props.accessibilityLabel === 'referral.prompt.later',
    )
    await TestRenderer.act(async () => {
      later!.props.onPress?.()
      await Promise.resolve()
    })

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(findByType(tree, 'ReferralDrawerOpen')).toHaveLength(0)
  })
  it('closes a shown prompt at once when the overlay layer suppresses it, and stays closed', async () => {
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(findByType(tree, PromptMoment)).toHaveLength(1)
    await TestRenderer.act(async () => {
      ;(tree as RenderedTree & { update: (element: React.ReactNode) => void }).update(<ReferralPrompt suppressed />)
      await Promise.resolve()
    })
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(useUIStore.getState().openOverlayIds).toEqual([])
    await TestRenderer.act(async () => {
      useEngagementPromptStore.getState().armReferralPrompt('level-3')
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('closes the referral drawer when the overlay layer suppresses the prompt', async () => {
    const tree = await renderArmed('level-3')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    const cta = findByType(tree, 'PillButtonStub').find((node) => node.props.variant !== 'ghost')
    await TestRenderer.act(async () => {
      ;(cta!.props.onClick as (() => void) | undefined)?.()
      await Promise.resolve()
    })
    expect(findByType(tree, 'ReferralDrawerOpen')).toHaveLength(1)
    await TestRenderer.act(async () => {
      ;(tree as RenderedTree & { update: (element: React.ReactNode) => void }).update(<ReferralPrompt suppressed />)
      await Promise.resolve()
    })
    expect(findByType(tree, 'ReferralDrawerOpen')).toHaveLength(0)
  })

  it.each(referralCopyCases)('uses the cached $locale reward explanation after the real scheduling delay', async ({ locale, stats, explanation }) => {
    rewardState.locale = locale
    rewardState.stats = stats
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(renderedText(tree.root.findAll((node) => node.type === 'Text').map((node) => node.props.children))).toContain(explanation)
  })

  it('keeps an empty cache neutral after the real scheduling delay', async () => {
    rewardState.locale = 'en'
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(renderedText(tree.root.findAll((node) => node.type === 'Text').map((node) => node.props.children))).toContain('Share your link to invite someone to Orbit.')
  })

})
