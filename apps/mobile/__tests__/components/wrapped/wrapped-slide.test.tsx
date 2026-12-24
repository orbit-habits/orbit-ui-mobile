import React from 'react'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile, createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { buildWrappedSlides } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { WrappedSlide } from '@/components/wrapped/wrapped-slide'

const profileState = vi.hoisted<{ weekStartDay: 0 | 1 | undefined; isError: boolean; refetch: ReturnType<typeof vi.fn> }>(() => ({ weekStartDay: 1, isError: false, refetch: vi.fn() }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: profileState.weekStartDay === undefined ? undefined : createMockProfile({ weekStartDay: profileState.weekStartDay }),
    isError: profileState.isError,
    refetch: profileState.refetch,
  }),
}))

const translationState = vi.hoisted(() => ({ realLocale: '' }))
const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({ resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } }, lng: 'en', fallbackLng: 'en', initAsync: false })

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) => translationState.realLocale
      ? testI18n.getFixedT(translationState.realLocale)(key, params)
      : params ? `${key}:${JSON.stringify(params)}` : key,
    i18n: { language: translationState.realLocale || 'en' },
  }),
}))

vi.mock('@/components/share/share-card', () => ({
  ShareCard: () => React.createElement('ShareCard'),
}))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
const recap = createMockRecap({
  metrics: createMockRetrospectiveMetrics({
    weeklyConsistency: [10, 20, 30, 40, 50, 60, 70],
  }),
})

function renderSlide(
  slide: ReturnType<typeof buildWrappedSlides>[number],
  period: 'week' | 'month' | 'year' = 'week',
  storyRecap = recap,
  weekStartDay: 0 | 1 | null = 1,
  extra: { shareError?: boolean; savedFileName?: string | null } = {},
) {
  profileState.weekStartDay = weekStartDay ?? undefined
  let tree!: ReactTestRenderer
  void renderer.act(() => {
    tree = renderer.create(
      <WrappedSlide
        slide={slide}
        index={0}
        recap={storyRecap}
        period={period}
        shareRef={{ current: null }}
        shareError={extra.shareError ?? false}
        savedFileName={extra.savedFileName ?? null}
        top={null}
      />,
    )
  })
  return tree
}

const hostsOf = (tree: ReactTestRenderer) => tree.root.findAll((node) => typeof node.type === 'string')
const texts = (tree: ReactTestRenderer) => hostsOf(tree).filter((node) => String(node.type) === 'Text').map((node) => node.props.children).flat()
const bars = (tree: ReactTestRenderer) => hostsOf(tree).filter((node) => node.props.accessibilityLabel && node.props.accessible === true && String(node.type) === 'View')

describe('mobile WrappedSlide', () => {
  beforeEach(() => {
    profileState.weekStartDay = 1
    profileState.isError = false
    profileState.refetch.mockReset()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 4, 12))
  })

  afterEach(() => {
    vi.useRealTimers()
    translationState.realLocale = ''
  })

  it.each(['en', 'pt-BR'])('names each weekday bar by its full weekday name and its rate in %s', (locale) => {
    translationState.realLocale = locale
    const messages = locale === 'en' ? en : ptBR
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [100, 80, 60, 40, 20, 10, 0] })
    const labels = bars(tree).map((node) => String(node.props.accessibilityLabel))
    for (const name of Object.values(messages.dates.daysLong)) expect(labels.some((label) => label.startsWith(`${name}: `))).toBe(true)
    expect(hostsOf(tree).filter((node) => node.props.accessibilityRole === 'list')).toHaveLength(1)
  })

  it.each([['en', 0], ['pt-BR', 0], ['en', 100], ['pt-BR', 100]] as const)('marks future weekdays as not yet in %s with future value %i and keeps elapsed zeroes measured', (locale, futureValue) => {
    translationState.realLocale = locale
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    const messages = locale === 'en' ? en : ptBR
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [70, 50, 0, 0, futureValue, futureValue, futureValue] }, 'week', createMockRecap({ metrics: createMockRetrospectiveMetrics({ periodDays: 4 }) }))
    const labels = bars(tree).map((node) => String(node.props.accessibilityLabel))
    for (const name of [messages.dates.daysLong.friday, messages.dates.daysLong.saturday, messages.dates.daysLong.sunday]) {
      expect(labels).toContain(`${name}: ${messages.calendar.dayCell.future}`)
    }
    expect(labels.find((label) => label.startsWith(`${messages.dates.daysLong.thursday}: `))).not.toContain(messages.calendar.dayCell.future)
  })

  it.each([false, true])('withholds weekday claims while the profile is unavailable, error %s', (isError) => {
    profileState.isError = isError
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [100, 0, 0, 0, 0, 0, 0] }, 'week', recap, null)
    expect(hostsOf(tree).filter((node) => node.props.accessibilityRole === 'list')).toHaveLength(0)
    if (isError) {
      expect(hostsOf(tree).filter((node) => node.props.accessibilityRole === 'alert').length).toBeGreaterThan(0)
      const retry = hostsOf(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'wrapped.retry')!
      void renderer.act(() => (retry.props.onPress as () => void)())
      expect(profileState.refetch).toHaveBeenCalledOnce()
    } else {
      expect(texts(tree)).toContain('wrapped.loading')
    }
    void renderer.act(() => tree.update(<></>))
  })

  it.each(['month', 'year'] as const)('keeps all weekday bars available for a %s recap on Thursday', (period) => {
    translationState.realLocale = 'en'
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [10, 20, 30, 40, 50, 60, 70] }, period)
    const names = Object.values(en.dates.daysLong)
    expect(bars(tree).filter((node) => names.some((name) => String(node.props.accessibilityLabel).startsWith(`${name}: `)))).toHaveLength(7)
  })

  it('draws every page of the story with one named title and no empty page', () => {
    for (const slide of buildWrappedSlides(recap)) {
      const tree = renderSlide(slide)
      expect(texts(tree).filter((text) => typeof text === 'string' && text.length > 0).length).toBeGreaterThan(0)
      void renderer.act(() => tree.update(<></>))
    }
  })

  it('renders the share failure state without leaving the final page blank', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    const tree = renderSlide(share, 'week', recap, 1, { shareError: true })
    expect(texts(tree)).toContain('shareCard.shareError')
  })

  it('states the file name after the share card is saved, and nothing before', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    expect(texts(renderSlide(share))).not.toContain('shareCard.saved:{"file":"orbit.png"}')
    expect(texts(renderSlide(share, 'week', recap, 1, { savedFileName: 'orbit.png' }))).toContain('shareCard.saved:{"file":"orbit.png"}')
  })
})
