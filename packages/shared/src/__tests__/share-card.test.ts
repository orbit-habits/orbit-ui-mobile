import { describe, expect, it } from 'vitest'
import {
  buildRecapRequestUrl,
  buildShareCardStats,
  buildSharePoster,
  buildShareCardWeekday,
  formatCompletionRate,
  isRecapShareEmpty,
  RECAP_SHARE_PERIODS,
  recapPeriodLabelKey,
  parseWrappedRouteSelection,
} from '../utils/share-card'
import { createMockRetrospectiveMetrics } from './factories'

it('uses the strongest weekday and clamps its displayed percentage', () => {
  expect(buildShareCardWeekday([0, 15, 105, 70, 0, 0, 0])).toEqual({
    labelKey: 'dates.daysShort.wednesday', percentage: 100,
  })
})

describe('formatCompletionRate', () => {
  it('rounds to a whole-percent string', () => {
    expect(formatCompletionRate(82.4)).toBe('82%')
    expect(formatCompletionRate(82.6)).toBe('83%')
  })

  it('clamps out-of-range values', () => {
    expect(formatCompletionRate(-5)).toBe('0%')
    expect(formatCompletionRate(140)).toBe('100%')
  })
})

describe('buildRecapRequestUrl', () => {
  it('targets the recap endpoint with the period query', () => {
    expect(buildRecapRequestUrl('week')).toBe('/api/gamification/recap?period=week')
    expect(buildRecapRequestUrl('year')).toBe('/api/gamification/recap?period=year')
  })

  it('targets the carried closed month without changing the selected period', () => {
    expect(buildRecapRequestUrl('month', { year: 2026, month: 8 })).toBe(
      '/api/gamification/recap?period=month&year=2026&month=8',
    )
    expect(parseWrappedRouteSelection('month', '2026', '8')).toEqual({
      period: 'month',
      closedMonth: { year: 2026, month: 8 },
    })
  })

  it('accepts only API-supported closed-month year boundaries', () => {
    expect(parseWrappedRouteSelection('month', '0000', '3')).toEqual({ period: 'month' })
    expect(parseWrappedRouteSelection('month', '0001', '3')).toEqual({
      period: 'month',
      closedMonth: { year: 1, month: 3 },
    })
    expect(parseWrappedRouteSelection('month', '9999', '3')).toEqual({
      period: 'month',
      closedMonth: { year: 9999, month: 3 },
    })
  })

  it.each([
    ['year', '2024', '2'],
    ['month', '2024', '13'],
    ['month', '2024x', '2'],
    ['month', ['2024'], '2'],
  ])('ignores the invalid closed month in %s %s %s', (period, year, month) => {
    expect(parseWrappedRouteSelection(period, year, month)).toEqual({ period })
  })
})

describe('recapPeriodLabelKey', () => {
  it('exposes the three share periods', () => {
    expect(RECAP_SHARE_PERIODS).toEqual(['week', 'month', 'year'])
  })

  it('maps a period to its i18n label key', () => {
    expect(recapPeriodLabelKey('month')).toBe('shareCard.periods.month')
  })
})

describe('buildShareCardStats', () => {
  it('derives an ordered, formatted stat model', () => {
    const stats = buildShareCardStats(
      createMockRetrospectiveMetrics({
        completionRate: 73.5,
        totalCompletions: 40,
        bestStreak: 18,
        activeDays: 5,
      }),
      3,
    )

    expect(stats.map((stat) => stat.labelKey)).toEqual([
      'shareCard.stats.completions',
      'shareCard.stats.bestStreak',
      'shareCard.stats.goalsClosed',
    ])
    expect(stats.map((stat) => stat.value)).toEqual(['40', '18', '3'])
  })

  it('handles all-zero metrics without throwing', () => {
    const stats = buildShareCardStats(
      createMockRetrospectiveMetrics({
        completionRate: 0,
        totalCompletions: 0,
        bestStreak: 0,
        activeDays: 0,
      }),
      0,
    )

    expect(stats.map((stat) => stat.value)).toEqual(['0', '0', '0'])
  })
})

describe('isRecapShareEmpty', () => {
  it('is true only when there are no habit or goal completions', () => {
    expect(
      isRecapShareEmpty(
        createMockRetrospectiveMetrics({ totalCompletions: 0, activeDays: 0 }),
        0,
      ),
    ).toBe(true)
    expect(
      isRecapShareEmpty(
        createMockRetrospectiveMetrics({ totalCompletions: 3, activeDays: 0 }),
        0,
      ),
    ).toBe(false)
    expect(
      isRecapShareEmpty(
        createMockRetrospectiveMetrics({ totalCompletions: 0, activeDays: 2 }),
        0,
      ),
    ).toBe(false)
    expect(
      isRecapShareEmpty(
        createMockRetrospectiveMetrics({ totalCompletions: 0, activeDays: 0 }),
        3,
      ),
    ).toBe(false)
  })
})


describe('buildSharePoster', () => {
  it('puts the streak first, and the rounded rate and the completions at the foot', () => {
    const metrics = createMockRetrospectiveMetrics({ completionRate: 73.5, totalCompletions: 40, currentStreak: 12, bestStreak: 18, activeDays: 5 })
    expect(buildSharePoster(metrics)).toEqual({ kind: 'streak', figure: 12, completionRate: '74%', completions: 40, bestStreak: 18, activeDays: 5 })
  })

  it('tells the active days when the streak is zero, and never a zero streak', () => {
    const metrics = createMockRetrospectiveMetrics({ completionRate: 50, totalCompletions: 3, currentStreak: 0, bestStreak: 2, activeDays: 3 })
    expect(buildSharePoster(metrics)).toEqual({ kind: 'active-days', figure: 3, completionRate: '50%', completions: 3, bestStreak: 2, activeDays: null })
  })
})
