import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { createMockProfile, createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { buildWrappedSlides } from '@orbit/shared/utils'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

const profileState = vi.hoisted<{ weekStartDay: 0 | 1 | undefined; isError: boolean; refetch: ReturnType<typeof vi.fn> }>(() => ({ weekStartDay: 1, isError: false, refetch: vi.fn() }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({
    profile: profileState.weekStartDay === undefined ? undefined : createMockProfile({ weekStartDay: profileState.weekStartDay }),
    isError: profileState.isError,
    refetch: profileState.refetch,
  }),
}))

const localeState = vi.hoisted(() => ({ realLocale: '' }))

vi.mock('next-intl', async (importActual) => {
  const actual = await importActual<typeof import('next-intl')>()
  return {
    ...actual,
    useTranslations: () => (key: string, params?: Record<string, unknown>) => {
      if (localeState.realLocale) {
        const locale = localeState.realLocale
        const translate = actual.createTranslator({ locale, messages: locale === 'en' ? en : ptBR })
        return translate(key as Parameters<typeof translate>[0], params as Record<string, string | number | Date> | undefined)
      }
      return params ? `${key}:${JSON.stringify(params)}` : key
    },
  }
})

vi.mock('@/components/share/share-card', () => ({
  ShareCard: () => <div data-testid="share-card" />,
}))

import { WrappedSlide } from '@/app/(app)/wrapped/_components/wrapped-slide'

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
  index = 0,
) {
  profileState.weekStartDay = weekStartDay ?? undefined
  return render(
    <WrappedSlide
      slide={slide}
      index={index}
      recap={storyRecap}
      period={period}
      captureRef={{ current: null }}
      shareError={false}
      savedFileName={null}
      top={null}
    />,
  )
}

const bars = () => [...document.querySelectorAll<HTMLElement>('[data-scene="seven"]')].map((bar) => bar.style.getPropertyValue('--v'))
const barNames = () => [...document.querySelectorAll('.k-seven small')].map((name) => name.textContent)
const strongest = (messages: typeof en, day: string) => messages.pro.wrapped.strongest.replace('{day}', day).replace('|', ' ')

describe('WrappedSlide', () => {
  beforeEach(() => {
    profileState.weekStartDay = 1
    profileState.isError = false
    profileState.refetch.mockReset()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 4, 12))
  })

  afterEach(() => {
    vi.useRealTimers()
    localeState.realLocale = ''
  })

  it.each(['en', 'pt-BR'])('names the strongest day by its full weekday name in %s', (locale) => {
    localeState.realLocale = locale
    const messages = locale === 'en' ? en : ptBR
    for (const [index, weekday] of Object.keys(messages.dates.daysLong).entries()) {
      const weeklyConsistency = Array.from({ length: 7 }, (_, day) => day === index ? 100 : 0)
      const view = renderSlide({ id: 'consistency', weeklyConsistency })
      const fullName = messages.dates.daysLong[weekday as keyof typeof messages.dates.daysLong]
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(strongest(messages, fullName))
      view.unmount()
    }
  })

  it.each([['en', 0], ['pt-BR', 0], ['en', 100], ['pt-BR', 100]] as const)('draws future weekdays empty in %s with future value %i and keeps elapsed zeroes measured', (locale, futureValue) => {
    localeState.realLocale = locale
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    const messages = locale === 'en' ? en : ptBR
    renderSlide(
      { id: 'consistency', weeklyConsistency: [70, 50, 0, 0, futureValue, futureValue, futureValue] },
      'week',
      createMockRecap({ metrics: createMockRetrospectiveMetrics({ periodDays: 4 }) }),
    )
    expect(bars()).toEqual(['70', '50', '0', '0', '0', '0', '0'])
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(strongest(messages, messages.dates.daysLong.monday))
  })

  it.each(([
    [0, 'Thursday', 5, [20, 20, 0, 20, null, null, 100]],
    [1, 'Thursday', 4, [20, 20, 0, 20, null, null, null]],
    [0, 'Sunday', 1, [null, null, null, null, null, null, 100]],
    [1, 'Sunday', 7, [20, 20, 0, 20, 0, 0, 100]],
  ] as const).flatMap(([weekStartDay, accountDay, periodDays, expected]) =>
    [false, true].map((deviceDateMismatch) => ({ weekStartDay, accountDay, periodDays, expected, deviceDateMismatch })),
  ))('uses the returned $weekStartDay-start window on $accountDay with device mismatch $deviceDateMismatch', ({ weekStartDay, accountDay, periodDays, expected, deviceDateMismatch }) => {
    localeState.realLocale = 'en'
    vi.setSystemTime(new Date(2026, 9, deviceDateMismatch ? 5 : accountDay === 'Thursday' ? 1 : 4, 12))
    const storyRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({
        periodDays,
        weeklyConsistency: [20, 20, 0, 20, 0, 0, 100],
      }),
    })
    const slide = buildWrappedSlides(storyRecap).find((entry) => entry.id === 'consistency')!
    renderSlide(slide, 'week', storyRecap, weekStartDay)
    expect(barNames()).toEqual(Object.values(en.dates.daysShort))
    expect(bars()).toEqual(expected.map((value) => String(value ?? 0)))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      weekStartDay === 1 && accountDay === 'Thursday'
        ? en.wrapped.slides.consistency.even
        : strongest(en, en.dates.daysLong.sunday),
    )
  })

  it.each([false, true])('withholds weekday claims while the profile is unavailable, error %s', (isError) => {
    profileState.isError = isError
    renderSlide({ id: 'consistency', weeklyConsistency: [100, 0, 0, 0, 0, 0, 0] }, 'week', recap, null)
    expect(screen.queryByRole('list', { name: 'wrapped.slides.consistency.title' })).toBeNull()
    expect(bars()).toEqual([])
    expect(document.querySelector('.k-hot')).toBeNull()
    if (isError) {
      expect(screen.getByText('wrapped.error')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'wrapped.retry' })).toBeInTheDocument()
    } else {
      expect(screen.getByRole('status')).toHaveTextContent('wrapped.loading')
    }
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('wrapped.slides.consistency.title')
  })

  it.each(['month', 'year'] as const)('keeps all weekday averages available for a %s recap on Thursday', (period) => {
    vi.setSystemTime(new Date(2026, 9, 1, 12))
    renderSlide({ id: 'consistency', weeklyConsistency: [100, 50, 0, 0, 0, 0, 0] }, period)
    expect(bars()).toEqual(['100', '50', '0', '0', '0', '0', '0'])
    expect(document.querySelector('.k-hot')).toHaveTextContent('dates.daysShort.monday')
  })

  it('shows the completions as one figure with its label and caption', () => {
    const completions = buildWrappedSlides(recap).find((slide) => slide.id === 'completions')!
    const { container } = renderSlide(completions)
    expect(container.querySelector('strong.k-figure')).toHaveTextContent(String((completions as { totalCompletions: number }).totalCompletions))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('wrapped.slides.completions.label')
    expect(screen.getByText('wrapped.slides.completions.caption')).toBeInTheDocument()
  })

  it.each([
    ['en', 0, 'Your next log starts a new streak.'],
    ['en', 1, 'Your current streak is 1 day.'],
    ['en', 5, 'Your current streak is 5 days.'],
    ['pt-BR', 0, 'Seu próximo registro começa uma nova sequência.'],
    ['pt-BR', 1, 'Sua sequência atual é de 1 dia.'],
    ['pt-BR', 5, 'Sua sequência atual é de 5 dias.'],
  ])('renders the %s current streak caption at %i', (locale, count, caption) => {
    localeState.realLocale = locale
    const { container } = renderSlide({ id: 'streak', bestStreak: 8, currentStreak: count })
    expect(screen.getByText(caption)).toBeInTheDocument()
    expect(container.querySelector('strong.k-figure')).toHaveTextContent('8')
  })

  it('gives every page one heading and puts the paper of the odd pages on the moment tone', () => {
    const slides = buildWrappedSlides(recap)
    for (const [index, slide] of slides.entries()) {
      const view = renderSlide(slide, 'week', recap, 1, index)
      expect(screen.getAllByRole('heading', { level: 1 }), slide.id).toHaveLength(1)
      expect(screen.getByTestId(`wrapped-slide-${slide.id}`).closest('[data-screen="moment"]'), slide.id).toHaveAttribute('data-paper', index % 2 === 1 ? 'moment' : 'page')
      view.unmount()
    }
  })

  it('names the top habit with its rate, and the share page with its title', () => {
    const habit = { name: 'Read', emoji: null, completionRate: 50, completedCount: 5, scheduledCount: 10 }
    renderSlide({ id: 'topHabit', habit })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Read/)
    expect(screen.getByText(/wrapped\.slides\.topHabit\.caption/)).toBeInTheDocument()
  })

  it('renders the positive goal count with its title and caption', () => {
    const goals = buildWrappedSlides({ ...recap, goalCompletions: 4 }).find((slide) => slide.id === 'goals')!
    renderSlide(goals)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('pro.wrapped.goals:{"count":4}')
    expect(screen.getByText('wrapped.slides.goals.some:{"count":4}')).toBeInTheDocument()
  })

  it('renders the zero goal title with no caption', () => {
    const goals = buildWrappedSlides({ ...recap, goalCompletions: 0 }).find((slide) => slide.id === 'goals')!
    renderSlide(goals)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('wrapped.slides.goals.zero')
    expect(screen.queryByText(/wrapped\.slides\.goals\.some/)).not.toBeInTheDocument()
  })

  it('renders the weekday average as Monday-first bars with short names and one named group', () => {
    const consistency = buildWrappedSlides(recap).find((slide) => slide.id === 'consistency')!
    renderSlide(consistency)
    const group = screen.getByRole('list', { name: 'wrapped.slides.consistency.title' })
    expect(within(group).getAllByRole('listitem')).toHaveLength(7)
    expect(within(group).getByRole('listitem', { name: /dates\.daysLong\.monday/ })).toBeInTheDocument()
    expect(barNames()).toEqual(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((weekday) => `dates.daysShort.${weekday}`))
    expect(bars()).toEqual(['10', '20', '30', '40', '50', '60', '70'])
  })

  it('names only the strongest weekday when one maximum stands alone', () => {
    const comparisonRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [0, 20, 0, 0, 60, 0, 0] }),
    })
    const consistency = buildWrappedSlides(comparisonRecap).find((slide) => slide.id === 'consistency')!
    renderSlide(consistency)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('pro.wrapped.strongest:{"day":"dates.daysLong.friday"}')
    expect(document.querySelectorAll('.k-hot')).toHaveLength(1)
    expect(document.querySelector('.k-hot')).toHaveTextContent('dates.daysShort.friday')
    expect(screen.getByText('wrapped.slides.consistency.note')).toBeInTheDocument()
  })

  it('explains that no logged weekday is too thin to compare', () => {
    const thinRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [0, 0, 0, 0, 0, 0, 0] }),
    })
    renderSlide(buildWrappedSlides(thinRecap).find((slide) => slide.id === 'consistency')!)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('wrapped.slides.consistency.thin')
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveTextContent('pro.wrapped.strongest')
  })

  it('explains equal logged weekdays without naming one as strongest', () => {
    const evenRecap = createMockRecap({
      metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [50, 50, 0, 0, 0, 0, 0] }),
    })
    renderSlide(buildWrappedSlides(evenRecap).find((slide) => slide.id === 'consistency')!)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('wrapped.slides.consistency.even')
    expect(document.querySelector('.k-hot')).toBeNull()
  })

  it('renders the share failure state without leaving the final page blank', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    render(
      <WrappedSlide slide={share} index={7} recap={recap} period="week" captureRef={{ current: null }} shareError savedFileName={null} top={null} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('shareCard.shareError')
    expect(screen.getByTestId('share-card')).toBeInTheDocument()
  })

  it('states the file name after the share card is saved', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    render(
      <WrappedSlide slide={share} index={7} recap={recap} period="week" captureRef={{ current: null }} shareError={false} savedFileName="orbit-recap.png" top={null} />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('shareCard.saved:{"file":"orbit-recap.png"}')
  })

  it('keeps the share card out of sight and the page free of notices before anything happens', () => {
    const share = buildWrappedSlides(recap).find((slide) => slide.id === 'share')!
    renderSlide(share)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByTestId('share-card').parentElement).toHaveAttribute('aria-hidden', 'true')
  })
})
