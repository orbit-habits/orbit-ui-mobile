import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { IconButton } from '@/components/ui/icon-button'

const TestRenderer = require('react-test-renderer')
const rewardState = vi.hoisted(() => ({ locale: '', stats: null as { rewardType?: string; proDaysPerReferral?: number; discountPercent?: number } | null, isError: false }))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => rewardState }))
const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({ resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } }, lng: 'en', fallbackLng: 'en', initAsync: false })
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => rewardState.locale ? testI18n.getFixedT(rewardState.locale)(key, params) : params ? `${key}:${JSON.stringify(params)}` : key, i18n: { language: rewardState.locale || 'en' } }) }))
const mocks = vi.hoisted(() => ({
  wrapped: vi.fn(), share: vi.fn(), download: vi.fn(), resetFeedback: vi.fn(), refetch: vi.fn(),
  isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false,
  canShareFiles: true, savedFileName: null as string | null,
}))
vi.mock('@/hooks/use-wrapped', () => ({ useWrapped: (period: string, options: unknown) => {
  mocks.wrapped(period, options)
  return { recap: createMockRecap({ metrics: createMockRetrospectiveMetrics({ activeDays: mocks.isEmpty ? 0 : 5, totalCompletions: mocks.isEmpty ? 0 : 40, completionRate: mocks.isEmpty ? 0 : 73.5 }) }), ...mocks }
} }))
vi.mock('@/hooks/use-share-card', () => ({ useShareCard: () => ({ shareRef: { current: null }, ...mocks }) }))

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
  findByType: (type: unknown) => TestNode
}
type Tree = { root: TestNode; toJSON: () => unknown; update: (element: React.ReactElement) => void }
function renderEntry() {
  let tree!: Tree
  TestRenderer.act(() => { tree = TestRenderer.create(<ShareCardEntryButton variant="button" />) })
  return tree
}
function openSheet(tree: Tree) {
  const entry = tree.root.findByType(PillButton)
  TestRenderer.act(() => { (entry.props.onClick as () => void)() })
}
function action(tree: Tree, label: string) {
  return tree.root.findAll((node) => node.type === PillButton && node.props.children === label)[0]!
}
function feedbackRegions(tree: Tree) {
  return tree.root.findAll((node) => node.type === 'View' && node.props.accessibilityLiveRegion === 'polite')
}
function feedbackTexts(tree: Tree) {
  return feedbackRegions(tree).flatMap((region) => region.findAll((node) => node.type === 'Text'))
}

describe('Share progress sheet', () => {
  beforeEach(() => {
    vi.clearAllMocks(); rewardState.locale = ''; rewardState.stats = null; rewardState.isError = false
    Object.assign(mocks, { isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false, canShareFiles: true, savedFileName: null })
  })

  it('shows only the active feedback line and clears it', () => {
    const tree = renderEntry()
    openSheet(tree)
    expect(feedbackTexts(tree)).toHaveLength(0)
    for (const feedback of [
      { hasError: true, savedFileName: null },
      { hasError: false, savedFileName: 'orbit-recap.png' },
      { hasError: true, savedFileName: 'orbit-recap.png' },
      { hasError: false, savedFileName: null },
    ]) {
      Object.assign(mocks, feedback)
      TestRenderer.act(() => { tree.update(<ShareCardEntryButton variant="button" />) })
      const active = feedback.hasError || Boolean(feedback.savedFileName)
      const messages = feedbackTexts(tree)
      expect(messages).toHaveLength(active ? 1 : 0)
      if (active) expect(messages[0]!.props.children).toContain(feedback.hasError ? 'shareCard.shareError' : 'shareCard.saved')
    }
  })

  it('opens on demand, renders the restored figures, and switches periods', () => {
    const tree = renderEntry()
    expect(mocks.wrapped).not.toHaveBeenCalled()
    openSheet(tree)
    const text = JSON.stringify(tree.toJSON())
    expect(text).toContain('shareCard.stats.activeDays')
    expect(text).toContain('74%')
    expect(mocks.wrapped).toHaveBeenLastCalledWith('week', { enabled: true })
    expect(tree.root.findByType(Answers).props.label).toBe('shareCard.periodQuestion')
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'moment-overlay')[0]!.props.accessibilityLabel).toBe('shareCard.periodQuestion')
    TestRenderer.act(() => { (tree.root.findByType(Answers).props.onChange as (period: string) => void)('month') })
    expect(mocks.wrapped).toHaveBeenLastCalledWith('month', { enabled: true })
    expect(mocks.resetFeedback).toHaveBeenCalledOnce()
  })

  it('passes the recap link to native sharing and downloads the image', () => {
    const tree = renderEntry()
    openSheet(tree)
    TestRenderer.act(() => { (action(tree, 'shareCard.share').props.onClick as () => void)() })
    expect(mocks.share).toHaveBeenCalledWith({ shareTitle: 'shareCard.shareTitle', shareText: 'referral.share.neutral:{}', url: createMockRecap().shareDeepLink })
    TestRenderer.act(() => { (action(tree, 'shareCard.download').props.onClick as () => void)() })
    expect(mocks.download).toHaveBeenCalledOnce()
  })

  it('withholds export while the card loads', () => {
    mocks.isLoading = true
    const tree = renderEntry()
    openSheet(tree)
    expect(tree.root.findAll((node) => node.props.testID === 'share-card')).toHaveLength(0)
    expect(action(tree, 'shareCard.download').props.disabled).toBe(true)
    expect(action(tree, 'shareCard.share').props.disabled).toBe(true)
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar').length).toBeGreaterThan(0)
  })

  it.each([['isError', 'shareCard.error'], ['isEmpty', 'shareCard.empty']] as const)('has the periods and no way to export during %s', (state, sentence) => {
    mocks[state] = true
    const tree = renderEntry()
    openSheet(tree)
    const page = JSON.stringify(tree.toJSON())
    expect(tree.root.findAll((node) => node.props.testID === 'share-card')).toHaveLength(0)
    expect(page).toContain(sentence)
    expect(page).toContain('shareCard.periods.month')
    expect(page).not.toContain('shareCard.download')
    expect(page).not.toContain('"shareCard.share"')
    if (state === 'isEmpty') return
    TestRenderer.act(() => { (action(tree, 'common.retry').props.onClick as () => void)() })
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('disables export and period selection while capturing', () => {
    mocks.isSharing = true
    const tree = renderEntry()
    openSheet(tree)
    expect(action(tree, 'shareCard.download').props.disabled).toBe(true)
    expect(action(tree, 'shareCard.share').props.disabled).toBe(true)
    expect((tree.root.findByType(Answers).props.options as { disabled: boolean }[]).map((option) => option.disabled)).toEqual([true, true, true])
  })

  it('keeps download available without native file sharing', () => {
    mocks.canShareFiles = false
    const tree = renderEntry()
    openSheet(tree)
    expect(tree.root.findAll((node) => node.type === IconButton && node.props.label === 'shareCard.share')).toHaveLength(0)
    expect(action(tree, 'shareCard.download').props.disabled).toBe(false)
  })

  it('announces export errors and save confirmation', () => {
    const tree = renderEntry()
    openSheet(tree)
    const regions = feedbackRegions(tree)
    expect(regions).toHaveLength(2)
    expect(regions[0]!.props.accessibilityRole).toBe('alert')
    expect(feedbackTexts(tree)).toHaveLength(0)
    mocks.hasError = true
    TestRenderer.act(() => { tree.update(<ShareCardEntryButton variant="button" />) })
    expect(feedbackRegions(tree)).toEqual(regions)
    const error = regions[0]!.findAll((node) => node.type === 'Text')
    expect(error).toHaveLength(1)
    expect(error[0]!.props.children).toBe('shareCard.shareError')
    mocks.hasError = false
    mocks.savedFileName = 'orbit-recap.png'
    TestRenderer.act(() => { tree.update(<ShareCardEntryButton variant="button" />) })
    expect(feedbackRegions(tree)).toEqual(regions)
    expect(regions[0]!.findAll((node) => node.type === 'Text')).toHaveLength(0)
    const saved = regions[1]!.findAll((node) => node.type === 'Text')
    expect(saved).toHaveLength(1)
    expect(saved[0]!.props.children).toContain('shareCard.saved')
    expect(saved[0]!.props.children).toContain('orbit-recap.png')
  })
  it.each(referralCopyCases)('sends the exact approved $locale invitation for $stats.rewardType', ({ locale, stats, invitation }) => {
    rewardState.locale = locale
    rewardState.stats = stats
    const tree = renderEntry()
    openSheet(tree)
    expect(JSON.stringify(tree.toJSON())).not.toContain(invitation)
    TestRenderer.act(() => { (action(tree, (locale === 'en' ? en : ptBR).shareCard.share).props.onClick as () => void)() })
    expect(mocks.share).toHaveBeenLastCalledWith({ shareTitle: (locale === 'en' ? en : ptBR).shareCard.shareTitle, shareText: invitation, url: createMockRecap().shareDeepLink })
  })

  it.each([false, true])('shares a neutral invitation while optional reward data is unavailable, error %s', (isError) => {
    rewardState.locale = 'en'
    rewardState.isError = isError
    const tree = renderEntry()
    openSheet(tree)
    TestRenderer.act(() => { (action(tree, en.shareCard.share).props.onClick as () => void)() })
    expect(mocks.share).toHaveBeenLastCalledWith({ shareTitle: en.shareCard.shareTitle, shareText: 'Join me on Orbit.', url: createMockRecap().shareDeepLink })
    expect(action(tree, en.shareCard.download).props.disabled).toBe(false)
  })

})
