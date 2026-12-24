import { describe, expect, it } from 'vitest'
import { goalHabitWords, goalHistoryRows, goalPaceKey } from '../utils'

const t = (key: string, values?: Record<string, string | number>) => values ? `${key}(${Object.values(values).join('|')})` : key

describe('the page of a goal', () => {
  it('says the pace only when the goal has a deadline to measure against', () => {
    expect(['on_track', 'at_risk', 'behind', 'no_deadline', ''].map((trackingStatus) => goalPaceKey({ trackingStatus }))).toEqual(['goals.metrics.onTrack', 'goals.metrics.atRisk', 'goals.metrics.behind', 'goals.progress', 'goals.progress'])
    expect(goalPaceKey(undefined)).toBe('goals.progress')
  })

  it('says the week and the days in a row of a habit, or only that it belongs to the goal', () => {
    const metrics = { habitAdherence: [{ habitId: 'read', habitTitle: 'Read', weeklyCompletionRate: 71.4, monthlyCompletionRate: 60, currentStreak: 3 }] }
    expect(goalHabitWords('read', metrics, t, 'en')).toEqual({ description: 'goals.metrics.weeklyAdherence(71)', value: 'goals.detail.linkedHabitStreak(3)' })
    expect(goalHabitWords('run', metrics, t, 'en')).toEqual({ description: 'goals.linkedHabits' })
  })

  it('writes each change with its size, its day, its note and where the goal stood', () => {
    const goal = { targetValue: 12.5, unit: 'km', progressHistory: [
      { value: 3.2, previousValue: 1, note: 'Ran by the river', createdAtUtc: '2026-12-04T12:00:00Z' },
      { value: 1, previousValue: 2, note: null, createdAtUtc: '2026-12-02T12:00:00Z' },
    ] }
    const [first, second] = goalHistoryRows(goal, 'pt-BR')
    expect(first).toMatchObject({ title: '+2,2 km', description: '4 de dezembro · Ran by the river', value: '3,2 / 12,5' })
    expect(second).toMatchObject({ title: '-1 km', description: '2 de dezembro', value: '1 / 12,5' })
  })
})
