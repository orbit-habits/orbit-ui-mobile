import { createInstance } from 'i18next'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import ICUCommonJs from 'i18next-icu/cjs'
import { renderedText } from '../../support/react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ReferralPrompt } from '@/components/referral/referral-prompt'
import { useUIStore } from '@/stores/ui-store'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import { expectStackedSheetActions, sheetActionsUseActionPair, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import { sheetTestControls } from '@/__tests__/support/sheet-double'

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

describe('ReferralPrompt (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers(); rewardState.locale = ''; rewardState.stats = undefined
    resetStores()
  })

  afterEach(() => {
    sheetTestControls.defer(false)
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
      useReferralPromptStore.getState().armReferralPrompt(milestoneKey)
      await Promise.resolve()
    })
    return tree
  }

  it('renders nothing when no milestone is armed', async () => {
    const tree = await render()
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
  })

  it('shows the prompt after the settle delay and marks it prompted', async () => {
    const tree = await renderArmed('streak-7')
    expect(findByType(tree, 'Sheet')).toHaveLength(0)

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    expect(findByType(tree, 'Sheet')).toHaveLength(1)
    expect(useReferralPromptStore.getState().promptedMilestoneKeys).toContain(
      'streak-7',
    )
  })

  it('pins the invite and Later actions in the sheet footer, never in the scrolling body', async () => {
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['referral.prompt.cta', 'referral.prompt.later'])
    expectStackedSheetActions(tree.root)
    expect(sheetActionsUseActionPair(tree.root)).toBe(true)
    expect(sheetSlotButtons(tree.root, 'SheetBody')).toEqual([])
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('streak', { streak: 7 })
    const tree = await renderArmed('streak-7')

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
  })

  it('waits for another sheet to close before offering a referral', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(findByType(tree, 'Sheet')).toHaveLength(0)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(findByType(tree, 'Sheet')).toHaveLength(1)
  })

  it('stays hidden and clears the arm when the milestone was already prompted', async () => {
    useReferralPromptStore.setState({ promptedMilestoneKeys: ['streak-7'] })
    const tree = await renderArmed('streak-7')

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
    expect(useReferralPromptStore.getState().armedPrompt).toBeNull()
  })

  it('does not render when a milestone-share prompt is armed', async () => {
    const tree = await render()
    await TestRenderer.act(async () => {
      useReferralPromptStore.getState().armMilestoneSharePrompt('share-streak-7')
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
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

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
    expect(findByType(tree, 'ReferralDrawerOpen')).toHaveLength(1)
  })

  it('shows one live Orbit in Feliz and no Orbit line with the guided flows on', async () => {
    enableTestFlags('orbit_guided_flows')
    const tree = await renderArmed('level-3')
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(findByType(tree, 'Sheet')).toHaveLength(1)
    const mascots = tree.root.findAll((node) => typeof node.type === 'string' && (node.props as Record<string, unknown>)['data-orbit-face'] === 'rig')
    expect(mascots).toHaveLength(1)
    expect(mascots[0]!.props['data-orbit-state']).toBe('feliz')
    expect(tree.root.findAll((node) => { const { testID } = node.props as { testID?: unknown }; return typeof testID === 'string' && testID.endsWith('orbit-line') })).toHaveLength(0)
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

    expect(findByType(tree, 'Sheet')).toHaveLength(0)
    expect(findByType(tree, 'ReferralDrawerOpen')).toHaveLength(0)
  })
  it('closes a shown prompt through its native dismissal when the overlay layer suppresses it, and stays closed', async () => {
    const tree = await renderArmed('streak-7')
    await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(500) })
    expect(findByType(tree, 'Sheet')).toHaveLength(1)
    sheetTestControls.defer(true)
    await TestRenderer.act(async () => {
      ;(tree as RenderedTree & { update: (element: React.ReactNode) => void }).update(<ReferralPrompt suppressed />)
      await Promise.resolve()
    })
    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(findByType(tree, 'Sheet')).toHaveLength(1)
    await TestRenderer.act(async () => { sheetTestControls.completeDismissal(); await Promise.resolve() })
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
    expect(useUIStore.getState().openOverlayIds).toEqual([])
    await TestRenderer.act(async () => {
      useReferralPromptStore.getState().armReferralPrompt('level-3')
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(findByType(tree, 'Sheet')).toHaveLength(0)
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
