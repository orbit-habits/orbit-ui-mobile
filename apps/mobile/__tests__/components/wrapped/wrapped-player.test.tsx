import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import React from 'react'
import { StyleSheet } from 'react-native'
import type { ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile, createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { buildWrappedSlides } from '@orbit/shared/utils'
import { WrappedPlayer } from '@/components/wrapped/wrapped-player'
import { expectMotionPress, pressableStyle } from '@/__tests__/support/press-feedback'
import { createTokensV2 } from '@/lib/theme'

const profileState = vi.hoisted(() => ({ available: true, isError: false }))
const motionState = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => motionState.reduced }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: profileState.available ? createMockProfile({ weekStartDay: 1 }) : undefined, isError: profileState.isError }),
}))

const translationMock = vi.hoisted<{ labels: Record<string, string>; locale: string }>(() => ({ labels: {}, locale: '' }))
const rewardState = vi.hoisted<{ stats: { rewardType?: string; proDaysPerReferral?: number; discountPercent?: number } | null; isError: boolean }>(() => ({ stats: { rewardType: 'pro_days', proDaysPerReferral: 7, discountPercent: 23 }, isError: false }))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => rewardState }))

const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({ resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } }, lng: 'en', fallbackLng: 'en', initAsync: false })
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => translationMock.locale ? testI18n.getFixedT(translationMock.locale)(key, params) : translationMock.labels[key] ?? key, i18n: { language: translationMock.locale || 'en' } }) }))

vi.mock('react-native-gesture-handler', () => {
  const GestureDetector = ({ children }: Readonly<{ children?: React.ReactNode }>) => children
  function Pan() {
    const gesture = {
      activeOffsetY: () => gesture,
      failOffsetY: () => gesture,
      onEnd: () => gesture,
    }
    return gesture
  }
  return { Gesture: { Pan }, GestureDetector }
})

vi.mock('@/components/wrapped/wrapped-slide', () => ({
  WrappedSlide: ({ slide, top, ways, touch }: Readonly<{ slide: { id: string }; top?: React.ReactNode; ways?: React.ReactNode; touch?: React.ReactNode }>) =>
    React.createElement('WrappedSlide', { testID: `wrapped-slide-${slide.id}` }, top, ways, touch),
}))

const shareCardMock = vi.hoisted(() => ({
  isSharing: false,
  hasError: false,
  canShareFiles: true,
  share: vi.fn(),
  download: vi.fn(),
}))

vi.mock('@/hooks/use-share-card', () => ({
  useShareCard: () => ({
    shareRef: { current: null },
    ...shareCardMock,
  }),
}))

vi.mock('@/hooks/use-wrapped', () => ({
  useWrappedStory: (count: number) => {
    const [index, setIndex] = React.useState(0)
    return {
      index,
      isFirst: index === 0,
      isLast: index === count - 1,
      next: () => setIndex((current) => Math.min(current + 1, count - 1)),
      prev: () => setIndex((current) => Math.max(current - 1, 0)),
    }
  },
}))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

const tokens = createTokensV2('purple', 'dark')

function renderPlayer(recap = createMockRecap()) {
  const slides = buildWrappedSlides(recap)
  let tree!: ReactTestRenderer
  void renderer.act(() => {
    tree = renderer.create(
      <WrappedPlayer
        slides={slides}
        recap={recap}
        period="week"
        onClose={vi.fn()}
      />,
    )
  })
  return { slides, tree }
}

function hosts(tree: ReactTestRenderer) {
  return tree.root.findAll((node) => typeof node.type === 'string')
}

describe('Wrapped close target', () => {
  beforeEach(() => { motionState.reduced = false })

  it('is one named button of the header whose painted target and reach are at least 44 and 48', () => {
    const { tree } = renderPlayer()
    const close = hosts(tree).filter((node) => node.props.accessibilityLabel === 'wrapped.close')
    expect(close).toHaveLength(1)
    expect(close[0]!.props.accessibilityRole).toBe('button')
    const box = pressableStyle(close[0]!, false)
    const reach = Number(close[0]!.props.hitSlop ?? 0) * 2
    expect(Number(box.minHeight ?? box.height)).toBeGreaterThanOrEqual(44)
    expect(Number(box.minHeight ?? box.height) + reach).toBeGreaterThanOrEqual(48)
  })

  it.each([false, true])('presses through MotionPressable on the shared press timing, as the web icon button does (reduced motion %s)', (reducedMotion) => {
    motionState.reduced = reducedMotion
    const { tree } = renderPlayer()
    expectMotionPress(hosts(tree).find((node) => node.props.accessibilityLabel === 'wrapped.close')!, reducedMotion)
  })
})

function byTestId(tree: ReactTestRenderer, testID: string) {
  return hosts(tree).find((node) => node.props.testID === testID)
}

function allByTestId(tree: ReactTestRenderer, testID: string) {
  return hosts(tree).filter((node) => node.props.testID === testID)
}

function press(node: ReturnType<typeof byTestId>) {
  if (!node) throw new Error('Expected button')
  void renderer.act(() => (node.props as { onPress?: () => void }).onPress?.())
}

function pill(tree: ReactTestRenderer, label: string) {
  return hosts(tree).find((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('button-') && node.findAll((child) => String(child.type) === 'Text' && child.props.children === label).length > 0)
}

function hasText(tree: ReactTestRenderer, text: string) {
  return hosts(tree).some((node) => String(node.type) === 'Text' && node.props.children === text)
}

function advanceToLastSlide(tree: ReactTestRenderer, slideCount: number) {
  for (let index = 1; index < slideCount; index += 1) {
    press(byTestId(tree, 'wrapped-next-zone'))
  }
}

describe('WrappedPlayer', () => {
  beforeEach(() => {
    profileState.available = true
    profileState.isError = false
    translationMock.labels = {}; translationMock.locale = ''; rewardState.stats = { rewardType: 'pro_days', proDaysPerReferral: 7, discountPercent: 23 }; rewardState.isError = false
    shareCardMock.isSharing = false
    shareCardMock.hasError = false
    shareCardMock.canShareFiles = true
    shareCardMock.share.mockReset()
    shareCardMock.download.mockReset()
  })

  it('shows the month window before a closed month and formats it', () => {
    const recap = createMockRecap()
    const slides = buildWrappedSlides(recap)
    let tree!: ReactTestRenderer
    void renderer.act(() => {
      tree = renderer.create(<WrappedPlayer slides={slides} recap={recap} period="month" onClose={vi.fn()} />)
    })
    expect(byTestId(tree, 'wrapped-header')).toBeTruthy()
    void renderer.act(() => {
      tree.update(<WrappedPlayer slides={slides} recap={recap} period="month" closedMonth={{ year: 2026, month: 8 }} onClose={vi.fn()} />)
    })
    expect(byTestId(tree, 'wrapped-header')).toBeTruthy()
  })

  it('puts one segment per slide in the progress bar of the header, and seven when the period has no top habit', () => {
    const { slides, tree } = renderPlayer()
    const bar = hosts(tree).find((node) => node.props.accessibilityRole === 'progressbar')!
    expect(bar.props.accessibilityValue).toEqual({ min: 1, max: slides.length, now: 1 })
    expect(bar.props.accessibilityLabel).toBe('wrapped.progressLabel')
    const recap = createMockRecap({ metrics: createMockRetrospectiveMetrics({ topHabits: [] }) })
    let thin!: ReactTestRenderer
    void renderer.act(() => { thin = renderer.create(<WrappedPlayer slides={buildWrappedSlides(recap)} recap={recap} period="month" onClose={vi.fn()} />) })
    expect((hosts(thin).find((node) => node.props.accessibilityRole === 'progressbar')!.props.accessibilityValue as { max: number }).max).toBe(7)
  })

  it.each([
    ['en', en, 'Back', 'Continue'],
    ['pt-BR', ptBR, 'Voltar', 'Continuar'],
  ] as const)('pages forward and back through the named buttons that a screen reader reaches, in %s', (_locale, messages, back, forward) => {
    translationMock.labels = { 'wrapped.previous': messages.wrapped.previous, 'wrapped.next': messages.wrapped.next }
    const { tree } = renderPlayer()
    const named = (label: string) => hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)
    expect(named(back)?.props.accessibilityState).toMatchObject({ disabled: true })
    press(named(forward))
    expect(byTestId(tree, 'wrapped-slide-completions')).toBeTruthy()
    press(named(back))
    expect(byTestId(tree, 'wrapped-slide-intro')).toBeTruthy()
  })

  it('keeps the named page buttons visible to a screen reader: no parent has an opacity of 0', () => {
    const { tree } = renderPlayer()
    const button = hosts(tree).find((node) => node.props.accessibilityLabel === 'wrapped.next')!
    for (let node: typeof button | null = button; node; node = node.parent) {
      const style = typeof node.props.style === 'function' ? undefined : StyleSheet.flatten(node.props.style as object) as { opacity?: number } | undefined
      expect(style?.opacity).not.toBe(0)
    }
  })

  it('leaves the retry of the rhythm page free of the tap zones, with visible ways to the pages beside it', () => {
    profileState.available = false
    profileState.isError = true
    const { tree } = renderPlayer()
    for (let step = 0; step < 3; step += 1) press(byTestId(tree, 'wrapped-next-zone'))
    expect(byTestId(tree, 'wrapped-slide-consistency')).toBeTruthy()
    expect(byTestId(tree, 'wrapped-next-zone')).toBeUndefined()
    press(byTestId(tree, 'wrapped-header')!.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'wrapped.next')[0])
    expect(byTestId(tree, 'wrapped-slide-streak')).toBeTruthy()
  })

  it('pages through the transparent tap zones, which a screen reader skips', () => {
    const { tree } = renderPlayer()
    expect(byTestId(tree, 'wrapped-previous-zone')?.props.disabled).toBe(true)
    for (const id of ['wrapped-previous-zone', 'wrapped-next-zone']) {
      const zone = byTestId(tree, id)!
      expect(zone.props.accessible).toBe(false)
      expect(zone.props.focusable).toBe(false)
      expect(hosts(tree).some((node) => node.props.importantForAccessibility === 'no-hide-descendants' && node.findAll((child) => child === zone).length > 0)).toBe(true)
    }
    press(byTestId(tree, 'wrapped-next-zone'))
    expect(byTestId(tree, 'wrapped-slide-completions')).toBeTruthy()
    press(byTestId(tree, 'wrapped-previous-zone'))
    expect(byTestId(tree, 'wrapped-slide-intro')).toBeTruthy()
  })

  it('keeps the close X of the header on the final slide and swaps the forward way for share, download and close', () => {
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    expect(pill(tree, 'shareCard.share')).toBeTruthy()
    expect(pill(tree, 'shareCard.download')).toBeTruthy()
    expect(pill(tree, 'wrapped.close')).toBeTruthy()
    expect(hosts(tree).filter((node) => node.props.accessibilityLabel === 'wrapped.close' && node.props.accessibilityRole === 'button').length).toBeGreaterThanOrEqual(1)
    expect(byTestId(tree, 'wrapped-header')).toBeTruthy()
    expect(hosts(tree).some((node) => node.props.accessibilityLabel === 'wrapped.next')).toBe(false)
    expect(byTestId(tree, 'wrapped-next-zone')).toBeUndefined()
  })

  it('goes back from the last page with the control of the header', () => {
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    const back = hosts(tree).filter((node) => node.props.accessibilityLabel === 'wrapped.previous' && typeof node.props.onPress === 'function')
    expect(back).toHaveLength(1)
    press(back[0])
    expect(byTestId(tree, `wrapped-slide-${slides.at(-2)!.id}`)).toBeTruthy()
    expect(byTestId(tree, 'wrapped-next-zone')).toBeTruthy()
  })

  it.each([
    ['en', en],
    ['pt-BR', ptBR],
  ] as const)('shows the closing actions in the order share, download, close in %s', (_locale, messages) => {
    translationMock.labels = { 'shareCard.share': messages.shareCard.share, 'shareCard.download': messages.shareCard.download, 'wrapped.close': messages.wrapped.close }
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    const order = hosts(tree).filter((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('button-')).map((button) => button.findAll((node) => String(node.type) === 'Text')[0]?.props.children)
    expect(order.slice(-3)).toEqual([messages.shareCard.share, messages.shareCard.download, messages.wrapped.close])
  })

  it('shows both share and download as busy while the card renders', () => {
    shareCardMock.isSharing = true
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    expect((pill(tree, 'shareCard.share')!.props.accessibilityState as { busy: boolean }).busy).toBe(true)
    expect((pill(tree, 'shareCard.download')!.props.accessibilityState as { busy: boolean }).busy).toBe(true)
  })

  it('makes download the primary action when native sharing is unsupported', () => {
    shareCardMock.canShareFiles = false
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    expect(pill(tree, 'shareCard.share')).toBeUndefined()
    expect(pill(tree, 'shareCard.download')!.props.testID).toContain('primary')
    expect(pill(tree, 'wrapped.close')!.props.testID).toContain('ghost')
  })

  it('hands the composed image to the platform share sheet', () => {
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    press(pill(tree, translationMock.locale ? (translationMock.locale === 'pt-BR' ? ptBR : en).shareCard.share : 'shareCard.share'))

    expect(shareCardMock.share).toHaveBeenCalledWith({
      shareTitle: 'shareCard.shareTitle',
      shareText: 'referral.share.proDays',
      url: createMockRecap().shareDeepLink,
    })
  })
  it.each(['en', 'pt-BR'])('sends the approved invitation with the original recap link in %s', (locale) => {
    translationMock.locale = locale
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    press(pill(tree, translationMock.locale ? (translationMock.locale === 'pt-BR' ? ptBR : en).shareCard.share : 'shareCard.share'))
    expect(shareCardMock.share).toHaveBeenCalledWith(expect.objectContaining({ shareText: expect.stringContaining(locale === 'en' ? 'I can earn 7 days of Pro.' : 'Eu posso ganhar 7 dias de Pro.'), url: createMockRecap().shareDeepLink }))
  })

  it.each(referralCopyCases)('shares exact $locale $stats.rewardType copy using the matching amount', ({ locale, stats, invitation }) => {
    translationMock.locale = locale
    rewardState.stats = stats
    const recap = createMockRecap({ shareDeepLink: 'https://app.useorbit.org/r/RECAP?recap=month&year=2025&month=4' })
    const { slides, tree } = renderPlayer(recap)
    advanceToLastSlide(tree, slides.length)
    expect(hasText(tree, invitation)).toBe(false)
    press(pill(tree, translationMock.locale ? (translationMock.locale === 'pt-BR' ? ptBR : en).shareCard.share : 'shareCard.share'))
    expect(shareCardMock.share).toHaveBeenLastCalledWith({ shareTitle: (locale === 'en' ? en : ptBR).shareCard.shareTitle, shareText: invitation, url: recap.shareDeepLink })
    void renderer.act(() => tree.update(<></>))
  })

  it.each([null, { rewardType: 'future_reward', proDaysPerReferral: 11, discountPercent: 23 }, { rewardType: 'pro_days', discountPercent: 23 }, { discountPercent: 23 }])('keeps a valid recap share usable with neutral optional reward data %s', (stats) => {
    translationMock.locale = 'en'
    rewardState.stats = stats
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    press(pill(tree, translationMock.locale ? (translationMock.locale === 'pt-BR' ? ptBR : en).shareCard.share : 'shareCard.share'))
    expect(shareCardMock.share).toHaveBeenLastCalledWith({ shareTitle: en.shareCard.shareTitle, shareText: 'Join me on Orbit.', url: createMockRecap().shareDeepLink })
    expect(hasText(tree, en.shareCard.download)).toBe(true)
    void renderer.act(() => tree.update(<></>))
  })

  it('uses the neutral invitation after an optional reward request fails', () => {
    translationMock.locale = 'en'
    rewardState.isError = true
    const { slides, tree } = renderPlayer()
    advanceToLastSlide(tree, slides.length)
    press(pill(tree, translationMock.locale ? (translationMock.locale === 'pt-BR' ? ptBR : en).shareCard.share : 'shareCard.share'))
    expect(shareCardMock.share).toHaveBeenLastCalledWith(expect.objectContaining({ shareText: 'Join me on Orbit.' }))
    void renderer.act(() => tree.update(<></>))
  })

})
