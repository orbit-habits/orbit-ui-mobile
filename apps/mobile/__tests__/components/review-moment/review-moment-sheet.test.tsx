import React from 'react'
import { Platform } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ReviewMomentSheet } from '@/components/review-moment/review-moment-sheet'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { PromptMoment } from '@/components/pro/prompt-moment'

const translateCalls = vi.hoisted(() => [] as [string, Record<string, unknown> | undefined][])

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      translateCalls.push([key, options])
      return key
    },
    i18n: { language: 'en' },
  }),
}))

const sheetUnderTest = vi.hoisted(() => ({ real: false }))

vi.mock('@/components/ui/sheet', async () => {
  const double = await import('@/__tests__/support/sheet-double')
  const real = await vi.importActual<typeof import('@/components/ui/sheet')>('@/components/ui/sheet')
  return {
    ...double,
    Sheet: (props: React.ComponentProps<typeof real.Sheet>) => React.createElement(sheetUnderTest.real ? real.Sheet : double.Sheet, props),
  }
})
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))

vi.mock('@/components/ui/pill-button', () => ({
  PillButton: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('PillButtonStub', { ...props, onPress: props.onClick, accessibilityLabel: props.accessibleName ?? (typeof children === 'string' ? children : undefined) }, children),
}))


vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: undefined }),
}))

const reviewReminder = vi.hoisted(() => ({
  isEligible: true,
  dismiss: vi.fn(),
  requestReview: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('@/hooks/use-review-reminder', () => ({
  useReviewReminder: () => ({
    isEligible: reviewReminder.isEligible,
    dismiss: reviewReminder.dismiss,
    requestReview: reviewReminder.requestReview,
  }),
}))

const TestRenderer = require('react-test-renderer')


type RenderedNode = {
  type: unknown
  props: Record<string, unknown>
  children?: unknown[]
}
type RenderedTree = {
  root: { findAll: (predicate: (node: RenderedNode) => boolean) => RenderedNode[] }
  toJSON: () => unknown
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

describe('ReviewMomentSheet (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetStores()
    reviewReminder.isEligible = true
    sheetUnderTest.real = false
    reviewReminder.dismiss.mockClear()
    reviewReminder.requestReview.mockClear()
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
      currentTree = TestRenderer.create(<ReviewMomentSheet suppressed={false} />)
      await Promise.resolve()
    })
    return currentTree!
  }

  async function armReview(milestoneKey: string) {
    await TestRenderer.act(async () => {
      useEngagementPromptStore.getState().armReviewPrompt(milestoneKey)
      await Promise.resolve()
    })
  }

  async function settle(ms = 500) {
    await TestRenderer.act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  it('renders nothing when no review moment is armed', async () => {
    const tree = await render()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('renders nothing when a milestone-share prompt is armed (kind isolation)', async () => {
    const tree = await render()
    await TestRenderer.act(async () => {
      useEngagementPromptStore.getState().armMilestoneSharePrompt('share-streak-7')
      await Promise.resolve()
    })
    await settle(1000)

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('shows the streak variant after the settle delay and burns the shared cooldown', async () => {
    const tree = await render()
    await armReview('review-streak-7')
    expect(findByType(tree, PromptMoment)).toHaveLength(0)

    await settle()

    expect(findByType(tree, PromptMoment)).toHaveLength(1)
    expect(JSON.stringify(tree.toJSON())).toContain('reviewMoment.streakTitle')
    expect(useEngagementPromptStore.getState().promptedMilestoneKeys).toContain(
      'review-streak-7',
    )
    expect(useEngagementPromptStore.getState().lastPromptedAtIso).not.toBeNull()
  })

  it('offers Rate first and Not now after it', async () => {
    const tree = await render()
    await armReview('review-streak-7')
    await settle()

    expect(findByType(tree, 'PillButtonStub').map((node) => node.props.accessibilityLabel)).toEqual(['reviewMoment.cta', 'reviewMoment.notNow'])
  })

  it('uses a ghost pill for Not now', async () => {
    const tree = await render()
    await armReview('review-streak-7')
    await settle()
    const quiet = tree.root.findAll((node: any) =>
      typeof node.type === 'string' && node.props.accessibilityLabel === 'reviewMoment.notNow')[0]!
    expect(quiet.props.variant).toBe('ghost')
  })

  it('shows the level variant for a level key', async () => {
    const tree = await render()
    await armReview('review-level-5')
    await settle()

    expect(findByType(tree, PromptMoment)).toHaveLength(1)
    expect(JSON.stringify(tree.toJSON())).toContain('reviewMoment.levelTitle')
  })

  it.each([
    { key: 'review-streak-7', title: 'reviewMoment.streakTitle', body: 'reviewMoment.streakBody' },
    { key: 'review-level-5', title: 'reviewMoment.levelTitle', body: 'reviewMoment.levelBody' },
  ])('names the moment by its title and holds its sentence for $key', async ({ key, title, body }) => {
    const tree = await render()
    await armReview(key)
    await settle()

    const [moment] = findByType(tree, PromptMoment)
    expect(moment!.props.title).toBe(title)
    expect(moment!.props.sentence).toBe(body)
    const overlay = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'moment-overlay')
    expect(overlay.map((node) => node.props.accessibilityLabel)).toEqual([title])
  })

  it.each([
    { platform: 'ios', store: 'appStore' },
    { platform: 'android', store: 'googlePlay' },
  ])('names the $store store in the body on $platform', async ({ platform, store }) => {
    const original = Platform.OS
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform })
    try {
      translateCalls.length = 0
      for (const key of ['review-streak-7', 'review-level-5']) {
        resetStores()
        const tree = await render()
        await armReview(key)
        await settle()
        expect(findByType(tree, PromptMoment)).toHaveLength(1)
        TestRenderer.act(() => tree.unmount())
        currentTree = null
      }
      const bodies = translateCalls.filter(([key]) => key === 'reviewMoment.streakBody' || key === 'reviewMoment.levelBody')
      expect(bodies.map(([key]) => key)).toEqual(expect.arrayContaining(['reviewMoment.streakBody', 'reviewMoment.levelBody']))
      expect(bodies.every(([, options]) => options?.store === store)).toBe(true)
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: original })
    }
  })

  it('stays hidden while a celebration is in flight', async () => {
    useUIStore.getState().enqueueCelebration('level-up', { level: 5 })
    const tree = await render()
    await armReview('review-level-5')
    await settle(1000)

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('waits for an open sheet before offering a review moment', async () => {
    useUIStore.getState().registerOpenOverlay('already-open')
    const tree = await render()
    await armReview('review-streak-7')
    await settle()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)

    await TestRenderer.act(async () => {
      useUIStore.getState().unregisterOpenOverlay('already-open')
      await Promise.resolve()
    })
    await settle()
    expect(findByType(tree, PromptMoment)).toHaveLength(1)
  })

  it('stays hidden and clears the arm when the key was already prompted', async () => {
    useEngagementPromptStore.setState({ promptedMilestoneKeys: ['review-streak-7'] })
    const tree = await render()
    await armReview('review-streak-7')
    await settle(1000)

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
  })

  it('stays hidden and clears the arm when the user is not eligible', async () => {
    reviewReminder.isEligible = false
    const tree = await render()
    await armReview('review-streak-7')
    await settle(1000)

    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(useEngagementPromptStore.getState().armedPrompt).toBeNull()
  })

  it('snoozes on "not now" and closes the sheet', async () => {
    const tree = await render()
    await armReview('review-streak-7')
    await settle()

    const notNow = tree.root.findAll(
      (node) =>
        node.props.accessibilityLabel === 'reviewMoment.notNow' &&
        typeof node.props.onPress === 'function',
    )
    expect(notNow.length).toBeGreaterThan(0)

    await TestRenderer.act(async () => {
      ;(notNow[0]!.props.onPress as () => void)()
      await Promise.resolve()
    })

    expect(reviewReminder.dismiss).toHaveBeenCalledTimes(1)
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })

  it('snoozes when the owner leaves through the close control or Android back', async () => {
    const tree = await render()
    await armReview('review-streak-7')
    await settle()

    const hosts = (label: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === label)
    const close = hosts('common.close')
    expect(close).toHaveLength(1)
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)

    await TestRenderer.act(async () => {
      ;(close[0]!.props.onPress as () => void)()
      await vi.advanceTimersByTimeAsync(1000)
    })

    expect(reviewReminder.dismiss).toHaveBeenCalledTimes(1)
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
    expect(hosts('common.close')).toHaveLength(0)
    expect(hosts('reviewMoment.streakTitle')).toHaveLength(0)
    expect(useUIStore.getState().openOverlayIds).toEqual([])
  })

  it('requests the native review on the CTA without snoozing', async () => {
    const tree = await render()
    await armReview('review-streak-7')
    await settle()

    const cta = findByType(tree, 'PillButtonStub').filter((node) => node.props.variant !== 'ghost')
    expect(cta).toHaveLength(1)

    await TestRenderer.act(async () => {
      ;(cta[0]!.props.onClick as () => void)()
      await Promise.resolve()
    })

    expect(reviewReminder.requestReview).toHaveBeenCalledTimes(1)
    expect(reviewReminder.dismiss).not.toHaveBeenCalled()
    expect(findByType(tree, PromptMoment)).toHaveLength(0)
  })
})
