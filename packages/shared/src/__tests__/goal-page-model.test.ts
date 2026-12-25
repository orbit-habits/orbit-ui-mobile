import { describe, expect, it } from 'vitest'
import type { Goal, GoalMetrics } from '../types/goal'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { goalAmounts, goalFigures, goalHabitWords, goalHistoryRows, goalPaceKey } from '../utils'

const t = (key: string, values?: Record<string, string | number>) => values ? `${key}(${Object.values(values).join('|')})` : key

describe('the page of a goal', () => {
  it('says the pace only when the goal has a deadline to measure against', () => {
    expect(['on_track', 'at_risk', 'behind', 'no_deadline', ''].map((trackingStatus) => goalPaceKey({ trackingStatus }))).toEqual(['goals.metrics.onTrack', 'goals.metrics.atRisk', 'goals.metrics.behind', 'goals.progress', 'goals.progress'])
    expect(goalPaceKey(undefined)).toBe('goals.progress')
  })

  it('stops the count of days when the goal is finished or abandoned', () => {
    const metrics = { daysToDeadline: 60, velocityPerDay: 2.5 } as GoalMetrics
    const lead = (status: Goal['status']) => goalFigures({ status } as Goal, metrics, t, 'pt-BR').lead
    expect(lead('Active')).toBe('progressScreen.goals.daysLeft(60)')
    expect(lead('Completed')).toBe('goals.status.completed')
    expect(lead('Abandoned')).toBe('goals.status.abandoned')
  })

  it('says the week and the days in a row of a habit, or only that it belongs to the goal', () => {
    const metrics = { habitAdherence: [{ habitId: 'read', habitTitle: 'Read', weeklyCompletionRate: 71.4, monthlyCompletionRate: 60, currentStreak: 3 }] }
    expect(goalHabitWords('read', metrics, t, 'en')).toEqual({ description: 'goals.metrics.weeklyAdherence(71)', value: 'goals.detail.linkedHabitStreak(3)' })
    expect(goalHabitWords('run', metrics, t, 'en')).toEqual({ description: 'goals.linkedHabits' })
  })

  it('has the text of the week of a habit in both languages', () => {
    expect(en.goals.metrics.weeklyAdherence).toContain('{percent}')
    expect(ptBR.goals.metrics.weeklyAdherence).toContain('{percent}')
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

describe('goalAmounts', () => {
  it.each([['pt-BR', '1.200', '12.500'], ['en', '1,200', '12,500']])('writes the numbers of a goal as %s does', (locale, current, target) => {
    expect(goalAmounts({ currentValue: 1200, targetValue: 12500, unit: 'km' }, locale)).toEqual({ current, target, unit: 'km' })
  })
})

describe('goalFigures', () => {
  it('counts the days left only for a goal that still runs', () => {
    const metrics = { daysToDeadline: 9, velocityPerDay: 1 } as GoalMetrics
    const lead = (status: Goal['status']) => goalFigures({ status, progressPercentage: 10, trackingStatus: 'on_track' } as Goal, metrics, t, 'en').lead
    expect(lead('Active')).toBe('progressScreen.goals.daysLeft(9)')
    expect(lead('Completed')).not.toContain('daysLeft')
  })
})
