import { entranceOf } from '@/__tests__/support/entrance'
import { PersonalText } from '@/components/ui/personal-text'
import React from 'react'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { StyleSheet } from 'react-native'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import type { ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile, createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { buildWrappedSlides } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { WrappedSlide } from '@/components/wrapped/wrapped-slide'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import {
  reanimatedTestState,
  withDelayCalls,
  withTimingCalls,
} from '@/test-mocks/react-native-reanimated'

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
const tokens = new Proxy({}, { get: () => '#111111' }) as Parameters<typeof WrappedSlide>[0]['tokens']

function renderSlide(
  slide: ReturnType<typeof buildWrappedSlides>[number],
  period: 'week' | 'month' | 'year' = 'week',
  storyRecap = recap,
  weekStartDay: 0 | 1 | null = 1,
) {
  profileState.weekStartDay = weekStartDay ?? undefined
  let tree!: ReactTestRenderer
  void renderer.act(() => {
    tree = renderer.create(
      <WrappedSlide
        slide={slide}
        recap={storyRecap}
        period={period}
        tokens={tokens}
        shareRef={{ current: null }}
        shareError={false}
        savedFileName={null}
      />,
    )
  })
  return tree
}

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
    reanimatedTestState.reducedMotion = false
    translationState.realLocale = ''
    withDelayCalls.length = 0
    withTimingCalls.length = 0
  })

  it.each(['en', 'pt-BR'])('uses full weekday names in the %s sentence', (locale) => {
    translationState.realLocale = locale
    const messages = locale === 'en' ? en : ptBR
    for (const [index, weekday] of Object.keys(messages.dates.daysLong).entries()) {
      const weeklyConsistency = Array.from({ length: 7 }, (_, day) => day === index ? 100 : 0)
      const tree = renderSlide({ id: 'consistency', weeklyConsistency })
      const fullName = messages.dates.daysLong[weekday as keyof typeof messages.dates.daysLong]
      const sentence = messages.wrapped.slides.consistency.summary.replace('{strong}', fullName)
      expect(tree.root.findAll((node) => node.props.children === sentence).length).toBeGreaterThan(0)
      void renderer.act(() => tree.update(<></>))
    }
  })

  it.each([['en', 0], ['pt-BR', 0], ['en', 100], ['pt-BR', 100]] as const)('marks future weekdays as not yet in %s with future value %i and keeps elapsed zeroes measured', (locale, futureValue) => {
    translationState.realLocale = locale
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    const messages = locale === 'en' ? en : ptBR
    const tree = renderSlide(
      { id: 'consistency', weeklyConsistency: [70, 50, 0, 0, futureValue, futureValue, futureValue] },
      'week',
      createMockRecap({ metrics: createMockRetrospectiveMetrics({ periodDays: 4 }) }),
    )
    const columns = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'image')
    for (const [index, weekday] of ['friday', 'saturday', 'sunday'].entries()) {
      expect(columns[index + 4]!.props.accessibilityLabel).toBe(
        `${messages.wrapped.slides.consistency.title}. ${messages.dates.daysShort[weekday as 'friday' | 'saturday' | 'sunday']}: ${messages.calendar.dayCell.future}`,
      )
      expect(columns[index + 4]!.findAll((node) => node.props.children === '0')).toHaveLength(0)
    }
    expect(columns[3]!.props.accessibilityLabel).toContain(`${messages.dates.daysShort.thursday}: 0`)
    expect(columns[3]!.findAll((node) => node.props.children === '0').length).toBeGreaterThan(0)
    const sentence = messages.wrapped.slides.consistency.summary.replace('{strong}', messages.dates.daysLong.monday)
    expect(tree.root.findAll((node) => node.props.children === sentence).length).toBeGreaterThan(0)
  })

  it.each(([
    [0, 'Thursday', 5, [20, 20, 0, 20, null, null, 100]],
    [1, 'Thursday', 4, [20, 20, 0, 20, null, null, null]],
    [0, 'Sunday', 1, [null, null, null, null, null, null, 100]],
    [1, 'Sunday', 7, [20, 20, 0, 20, 0, 0, 100]],
  ] as const).flatMap(([weekStartDay, accountDay, periodDays, expected]) =>
    [false, true].map((deviceDateMismatch) => ({ weekStartDay, accountDay, periodDays, expected, deviceDateMismatch })),
  ))('uses the returned $weekStartDay-start window on $accountDay with device mismatch $deviceDateMismatch', ({ weekStartDay, accountDay, periodDays, expected, deviceDateMismatch }) => {
    translationState.realLocale = 'en'
    vi.setSystemTime(new Date(2026, 9, deviceDateMismatch ? 5 : accountDay === 'Thursday' ? 1 : 4, 12))
    const storyRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({
        periodDays,
        weeklyConsistency: [20, 20, 0, 20, 0, 0, 100],
      }),
    })
    const slide = buildWrappedSlides(storyRecap).find((entry) => entry.id === 'consistency')!
    const tree = renderSlide(slide, 'week', storyRecap, weekStartDay)
    const columns = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'image')
    const weekdays = Object.values(en.dates.daysShort)
    expect(columns.map((column) => column.props.accessibilityLabel)).toEqual(
      expected.map((value, index) => `${en.wrapped.slides.consistency.title}. ${weekdays[index]}: ${value === null ? en.calendar.dayCell.future : value}`),
    )
    const sentence = weekStartDay === 1 && accountDay === 'Thursday'
      ? en.wrapped.slides.consistency.even
      : en.wrapped.slides.consistency.summary.replace('{strong}', en.dates.daysLong.sunday)
    expect(tree.root.findAll((node) => node.props.children === sentence).length).toBeGreaterThan(0)
    void renderer.act(() => tree.update(<></>))
  })

  it.each([false, true])('withholds weekday claims while the profile is unavailable, error %s', (isError) => {
    profileState.isError = isError
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [100, 0, 0, 0, 0, 0, 0] }, 'week', recap, null)
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'image')).toHaveLength(0)
    expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'orbit-mascot')).toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.children === 'wrapped.slides.consistency.thin')).toHaveLength(0)
    if (isError) {
      expect(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'alert').length).toBeGreaterThan(0)
      const retry = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'wrapped.retry')[0]!
      void renderer.act(() => (retry.props.onPress as () => void)())
      expect(profileState.refetch).toHaveBeenCalledOnce()
    } else {
      const loading = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'progressbar')[0]!
      expect(loading.props.accessibilityLabel).toBe('wrapped.loading')
      expect(loading.props.accessibilityState).toMatchObject({ busy: true })
    }
    void renderer.act(() => tree.update(<></>))
  })

  it('states the consistency error with Orbit in Parado under orbit_guided_flows, and retry reads the profile again', () => {
    enableTestFlags('orbit_guided_flows')
    profileState.isError = true
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [100, 0, 0, 0, 0, 0, 0] }, 'week', recap, null)
    const hosts = tree.root.findAll((node) => typeof node.type === 'string')

    const orbit = hosts.filter((node) => node.props.testID === 'orbit-mascot')
    expect(orbit).toHaveLength(1)
    expect(orbit[0]!.props).toMatchObject({ 'data-orbit-state': 'parado', width: 96 })
    const alert = hosts.filter((node) => node.props.accessibilityRole === 'alert')
    expect(alert).toHaveLength(1)
    expect(alert[0]!.props.accessibilityLabel).toBe('wrapped.error')
    expect(hosts.filter((node) => node.props.accessibilityRole === 'image')).toHaveLength(0)
    const retry = hosts.find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'wrapped.retry')!
    void renderer.act(() => (retry.props.onPress as () => void)())
    expect(profileState.refetch).toHaveBeenCalledOnce()
    void renderer.act(() => tree.update(<></>))
  })

  it.each(['month', 'year'] as const)('keeps all weekday averages available for a %s recap on Thursday', (period) => {
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    const tree = renderSlide({ id: 'consistency', weeklyConsistency: [100, 50, 0, 0, 0, 0, 0] }, period)
    const columns = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'image')
    expect(columns[4]!.props.accessibilityLabel).toContain('dates.daysShort.friday: 0')
  })

  it.each([412, 1024])('renders the drawn intro title size at %ipx', (width) => {
    __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
    const tree = renderSlide(buildWrappedSlides(recap).find((slide) => slide.id === 'intro')!)
    const title = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'wrapped-figure')[0]!
    expect(StyleSheet.flatten(title.props.style)).toMatchObject({ fontSize: width >= 1024 ? 44 : 34 })
  })

  it('uses the leading edge and 60px figure for completions without a page eyebrow', () => {
    const completions = buildWrappedSlides(recap).find((slide) => slide.id === 'completions')!
    const tree = renderSlide(completions)
    const page = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'wrapped-slide-completions')[0]!
    const figure = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'wrapped-figure')[0]!
    expect(StyleSheet.flatten(page.props.style)).toMatchObject({ alignItems: 'flex-start', paddingHorizontal: 16 })
    expect(StyleSheet.flatten(figure.props.style)).toMatchObject({ fontSize: 60 })
    expect(StyleSheet.flatten(figure.props.style)).not.toHaveProperty('textAlign', 'center')
    expect(tree.root.findAll((node) => node.props.children === 'wrapped.slides.completions.eyebrow')).toHaveLength(0)
  })

  it.each([
    ['en', 0, 'Your next log starts a new streak.'],
    ['en', 1, 'Your current streak is 1 day.'],
    ['en', 5, 'Your current streak is 5 days.'],
    ['pt-BR', 0, 'Seu próximo registro começa uma nova sequência.'],
    ['pt-BR', 1, 'Sua sequência atual é de 1 dia.'],
    ['pt-BR', 5, 'Sua sequência atual é de 5 dias.'],
  ])('renders the %s current streak caption at %i', (locale, count, caption) => {
    translationState.realLocale = locale
    const tree = renderSlide({ id: 'streak', bestStreak: 8, currentStreak: count })
    expect(tree.root.findAll((node) => node.props.children === caption).length).toBeGreaterThan(0)
  })

  it('puts the intro mark before its title and uses the 28px weekday and share titles', () => {
    const slides = buildWrappedSlides(recap)
    const intro = renderSlide(slides.find((slide) => slide.id === 'intro')!)
    const introParts = intro.root.findAll((node) => typeof node.type === 'string' && String(node.props.nativeID).startsWith('wrapped-motion-part-'))
    expect(introParts[0]?.props.nativeID).toBe('wrapped-motion-part-0')
    expect((introParts[0]?.props.children as React.ReactElement).type).toBe(OrbitMascot)
    expect(introParts[1]?.props.children).toBe('wrapped.slides.intro.week')
    expect(introParts[1]?.props.accessibilityRole).toBe('header')
    const weekday = renderSlide(slides.find((slide) => slide.id === 'consistency')!)
    const weekdayTitle = weekday.root.findAll((node) => node.props.children === 'wrapped.slides.consistency.title' && typeof node.type === 'string')[0]!
    expect(StyleSheet.flatten(weekdayTitle.props.style)).toMatchObject({ fontSize: 28 })
    expect(weekdayTitle.props.accessibilityRole).toBe('header')
    const share = renderSlide(slides.find((slide) => slide.id === 'share')!)
    const shareTitle = share.root.findAll((node) => node.props.children === 'wrapped.slides.share.title' && typeof node.type === 'string')[0]!
    expect(StyleSheet.flatten(shareTitle.props.style)).toMatchObject({ fontSize: 28 })
    expect(shareTitle.props.accessibilityRole).toBe('header')
  })

  it('shows an 88px well with the habit initial when emoji is absent', () => {
    const tree = renderSlide({ id: 'topHabit', habit: { name: 'Read', emoji: null, completionRate: 50, completedCount: 5, scheduledCount: 10 } })
    const well = tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'wrapped-figure')[0]!
    expect(StyleSheet.flatten(well.props.style)).toMatchObject({ width: 88, height: 88 })
    expect(tree.root.findAll((node) => node.props.children === 'R').length).toBeGreaterThan(0)
    expect(tree.root.findAll((node) => node.props.children === '⭐')).toHaveLength(0)
  })

  it('renders the positive goal count with its specific label and caption', () => {
    const recapWithGoalCompletions = { ...recap, goalCompletions: 4 }
    const goals = buildWrappedSlides(recapWithGoalCompletions).find((slide) => slide.id === 'goals')!
    const tree = renderSlide(goals)
    const figure = tree.root.findAll((node) => node.props.testID === 'wrapped-figure')[0]!

    expect(figure.props.children).toBe(4)
    expect(tree.root.findAll((node) => node.props.children === 'shareCard.stats.goalsClosed')[0]).toBeTruthy()
    expect(
      tree.root.findAll((node) => node.props.children === 'wrapped.slides.goals.some:{"count":4}')[0],
    ).toBeTruthy()
  })

  it('renders the zero goal caption under the specific label', () => {
    const recapWithNoGoalCompletions = { ...recap, goalCompletions: 0 }
    const goals = buildWrappedSlides(recapWithNoGoalCompletions).find((slide) => slide.id === 'goals')!
    const tree = renderSlide(goals)

    expect(tree.root.findAll((node) => node.props.children === 'shareCard.stats.goalsClosed')[0]).toBeTruthy()
    expect(tree.root.findAll((node) => node.props.children === 'wrapped.slides.goals.zero')[0]).toBeTruthy()
    expect(
      tree.root.findAll((node) =>
        typeof node.props.children === 'string' && node.props.children.startsWith('wrapped.slides.goals.some')),
    ).toHaveLength(0)
  })

  it('keeps the top habit emoji visible but out of the accessibility announcement', () => {
    const topHabit = buildWrappedSlides(recap).find((slide) => slide.id === 'topHabit')!
    const tree = renderSlide(topHabit)
    const parts = tree.root.findAll((node) =>
      typeof node.type === 'string' && String(node.props.nativeID).startsWith('wrapped-motion-part-'))

    expect(parts.map((part) => part.props.nativeID)).toEqual([
      'wrapped-motion-part-0', 'wrapped-motion-part-1', 'wrapped-motion-part-2', 'wrapped-motion-part-3',
    ])
    expect(parts.slice(1).map((part, index) => index === 0 ? part.findAll((node) => node.type === PersonalText)[0]!.props.children : part.props.children)).toEqual([
      topHabit.habit.name,
      'wrapped.slides.topHabit.label',
      'wrapped.slides.topHabit.caption:{"rate":"95%"}',
    ])
    expect(parts[0]!.props.importantForAccessibility).toBe('no-hide-descendants')
    expect(parts[0]!.props.accessibilityElementsHidden).toBe(true)
    expect(parts[1]!.findAll((node) => node.type === PersonalText)[0]!.props.accessibilityRole).toBe('header')
    expect(tree.root.findAll((node) => node.props.children === topHabit.habit.emoji).length).toBeGreaterThan(0)
    expect(parts.filter((part) => part.props.importantForAccessibility !== 'no-hide-descendants')
      .map((part) => part.props.nativeID === 'wrapped-motion-part-1' ? part.findAll((node) => node.type === PersonalText)[0]!.props.children : part.props.children)).toEqual([
      topHabit.habit.name,
      'wrapped.slides.topHabit.label',
      'wrapped.slides.topHabit.caption:{"rate":"95%"}',
    ])
  })

  it('renders the weekday average as Monday-first Columns with initials and no date copy', () => {
    const consistency = buildWrappedSlides(recap).find((slide) => slide.id === 'consistency')!
    const tree = renderSlide(consistency)
    const columns = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'image')
    expect(columns.map((column) => column.props.accessibilityLabel)).toEqual([
      'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    ].map((weekday, index) => `wrapped.slides.consistency.title. dates.daysShort.${weekday}: ${(index + 1) * 10}`))
  })

  it('names only the strongest weekday when one maximum stands alone', () => {
    const comparisonRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [0, 20, 0, 0, 60, 0, 0] }),
    })
    const consistency = buildWrappedSlides(comparisonRecap).find((slide) => slide.id === 'consistency')!
    const tree = renderSlide(consistency)

    expect(
      tree.root.findAll((node) =>
        node.props.children ===
        'wrapped.slides.consistency.summary:{"strong":"dates.daysLong.friday"}')[0],
    ).toBeTruthy()
    expect(
      tree.root.findAll((node) =>
        typeof node.props.children === 'string' && node.props.children.startsWith('wrapped.slides.consistency.summary') && node.props.children.includes('dates.daysLong.tuesday')),
    ).toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.children === 'wrapped.slides.consistency.note')[0]).toBeTruthy()
  })

  it('explains that no logged weekday is too thin to compare', () => {
    const thinRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [0, 0, 0, 0, 0, 0, 0] }),
    })
    const consistency = buildWrappedSlides(thinRecap).find((slide) => slide.id === 'consistency')!
    const tree = renderSlide(consistency)

    expect(tree.root.findAll((node) => node.props.children === 'wrapped.slides.consistency.thin')[0]).toBeTruthy()
    expect(
      tree.root.findAll((node) =>
        typeof node.props.children === 'string' &&
        node.props.children.startsWith('wrapped.slides.consistency.summary')),
    ).toHaveLength(0)
  })

  it('explains equal logged weekdays without naming one as strongest and quietest', () => {
    const evenRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [50, 50, 0, 0, 0, 0, 0] }),
    })
    const consistency = buildWrappedSlides(evenRecap).find((slide) => slide.id === 'consistency')!
    const tree = renderSlide(consistency)

    expect(
      tree.root.findAll((node) => node.props.children === 'wrapped.slides.consistency.even')[0],
    ).toBeTruthy()
    expect(
      tree.root.findAll((node) =>
        typeof node.props.children === 'string' &&
        node.props.children.startsWith('wrapped.slides.consistency.summary')),
    ).toHaveLength(0)
  })

  it('gives every page exactly one focal figure', () => {
    for (const slide of buildWrappedSlides(recap)) {
      const tree = renderSlide(slide)
      expect(
        tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'wrapped-figure'),
        slide.id,
      ).toHaveLength(1)
      tree.update(<></>)
    }
  })
  it('renders the share failure state without leaving the final page blank', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    let tree!: ReactTestRenderer
    void renderer.act(() => {
      tree = renderer.create(
        <WrappedSlide
          slide={share}
          recap={recap}
          period="week"
          tokens={tokens}
          shareRef={{ current: null }}
          shareError
          savedFileName={null}
        />,
      )
    })

    expect(
      tree.root.findAll(
        (node) => typeof node.type === 'string' && node.props.accessibilityRole === 'alert',
      ),
    ).toHaveLength(1)
    expect(tree.root.findAll((node) => String(node.type) === 'ShareCard')).toHaveLength(1)
  })

  it('states the file name after the share card is saved', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    let tree!: ReactTestRenderer
    void renderer.act(() => {
      tree = renderer.create(
        <WrappedSlide
          slide={share}
          recap={recap}
          period="week"
          tokens={tokens}
          shareRef={{ current: null }}
          shareError={false}
          savedFileName="orbit-recap.png"
        />,
      )
    })

    const status = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLiveRegion === 'polite',
    )
    expect(status).toHaveLength(1)
    expect(status[0]!.props.children).toBe('shareCard.saved:{"file":"orbit-recap.png"}')
  })

  it('keeps an empty save status mounted before a file is saved', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    const tree = renderSlide(share)

    const status = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.accessibilityLiveRegion === 'polite',
    )
    expect(status).toHaveLength(1)
    expect(status[0]!.props.children).toBe('')
  })

  it('starts every page part 16px low on the shared timing scale, and each part can be read at once', () => {
    const intro = buildWrappedSlides(recap).find((slide) => slide.id === 'intro')!
    const tree = renderSlide(intro)
    const parts = tree.root.findAll((node) => (
      typeof node.type === 'string' && String(node.props.nativeID).startsWith('wrapped-motion-part-')
    ))

    expect(parts).toHaveLength(3)
    for (const [index, part] of parts.entries()) {
      expect(entranceOf(part)).toMatchObject({ shiftY: 16, duration: 280, delay: index * 40 })
    }
  })

  it('sweeps the streak ring exactly once on each page arrival', () => {
    const streak = buildWrappedSlides(recap).find((slide) => slide.id === 'streak')!
    const firstArrival = renderSlide(streak)

    expect(firstArrival.root.findAll((node) => node.props.testID === 'wrapped-streak-ring')).toHaveLength(2)
    const sweeps = () => withDelayCalls.filter((call) => call.value === 0)
    expect(sweeps()).toEqual([{ delayMs: 40, value: 0 }])
    expect(withTimingCalls.filter((call) => call.value === 0)).toMatchObject([{ config: { duration: 280 } }])
    firstArrival.update(<></>)
    const secondArrival = renderSlide(streak)
    expect(secondArrival.root.findAll((node) => node.props.testID === 'wrapped-streak-ring')).toHaveLength(2)
    expect(sweeps()).toEqual([
      { delayMs: 40, value: 0 },
      { delayMs: 40, value: 0 },
    ])
  })

  it('animates page entry with transform and opacity only', () => {
    const intro = buildWrappedSlides(recap).find((slide) => slide.id === 'intro')!
    const tree = renderSlide(intro)

    const parts = tree.root.findAll((node) => (
      typeof node.type === 'string' && String(node.props.nativeID).startsWith('wrapped-motion-part-')
    ))
    expect(parts.length).toBeGreaterThan(0)
    for (const part of parts) {
      const moved = (part.props.style as object[]).at(-1)!
      expect(new Set(Object.keys(moved))).toEqual(new Set(['opacity', 'transform']))
    }
  })

  it('renders the reduced-motion page at its final state without rise, stagger, or sweep', () => {
    reanimatedTestState.reducedMotion = true
    const streak = buildWrappedSlides(recap).find((slide) => slide.id === 'streak')!
    const tree = renderSlide(streak)
    const parts = tree.root.findAll((node) => (
      typeof node.type === 'string' && String(node.props.nativeID).startsWith('wrapped-motion-part-')
    ))

    expect(parts.length).toBeGreaterThan(0)
    for (const part of parts) {
      expect(entranceOf(part)).toBeUndefined()
      expect((part.props.style as object[]).at(-1)).toEqual({ opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] })
    }
    const ring = tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === 'wrapped-streak-ring',
    )[0]!
    expect((ring.props.animatedProps as { strokeDashoffset: number }).strokeDashoffset).toBe(0)
    expect(withTimingCalls).toHaveLength(0)
    expect(withDelayCalls).toHaveLength(0)
  })
})
