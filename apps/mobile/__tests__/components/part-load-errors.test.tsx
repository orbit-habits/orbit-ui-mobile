import React from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { View } from 'react-native'
import { API } from '@orbit/shared/api'
import { createMockGamificationProfile, createMockGoal } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { newHabitDetailClient, renderHabitDetail, server, settle, startHabitDetailApi, stopHabitDetailApi, stubRead, unexpectedRequests, writeRequests } from '@/__tests__/support/habit-detail-api'
import { answerLabel, findAnswers } from '@/__tests__/support/kit-answers'
import { controlName, renderedText } from '@/__tests__/support/react-test-renderer'
import { StepFrame } from '@/__tests__/support/step-frame'
import { useTagStepView } from '@/components/habits/flow-steps/tag-step'
import { ProgressOverviewRoute } from '@/components/progress/progress-overview'
import { useTagSelection } from '@/hooks/use-tag-selection'

vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn(), navigate: vi.fn() }), usePathname: () => '/progress', useIsFocused: () => true, useFocusEffect: () => {} }))

const TODAY = '2026-08-28'
const LOGS = `${API.habits.get('habit-1')}/logs`

const controls = (root: ReactTestInstance, label: string) =>
  root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && controlName(node) === label)
const disabled = (control: ReactTestInstance) => control.props.disabled === true || (control.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled === true
const textIn = (tree: ReactTestRenderer) => renderedText(tree.toJSON())

async function press(control: ReactTestInstance | undefined) {
  expect(control).toBeDefined()
  await act(async () => { await (control!.props.onPress as () => unknown)() })
}

function habitAlone() {
  server.detail = { ...makeHabitDetail(), children: [] }
}

function doneToday() {
  server.dated = [makeHabitScheduleItem({ children: [], hasSubHabits: false, scheduledDates: [TODAY], isLoggedInRange: true, instances: [{ date: TODAY, status: 'Completed', logId: 'log-1' }] })]
  server.logs = [{ id: 'log-1', date: TODAY, value: 1, createdAtUtc: `${TODAY}T08:00:00Z` }] as typeof server.logs
}

beforeEach(() => startHabitDetailApi(`${TODAY}T12:00:00Z`))

afterEach(async () => {
  await stopHabitDetailApi()
  expect(unexpectedRequests).toEqual([])
})

describe('the habit page when its activity does not load', () => {
  it('shows Undo from the day list for a habit done today, and the Undo works', async () => {
    habitAlone()
    doneToday()
    server.failing.add(LOGS)
    const { tree, client } = await renderHabitDetail()

    expect(textIn(tree)).toContain('habits.detail.logsError')
    const undo = controls(tree.root, 'habits.detail.undoLog')[0]
    expect(undo && disabled(undo)).toBe(false)
    expect(controls(tree.root, 'habits.logHabit')).toHaveLength(0)

    await press(undo)
    await settle(client)
    expect(writeRequests()).toEqual([{ method: 'POST', path: '/api/habits/habit-1/log', body: { date: TODAY } }])
  })

  it('keeps the button off and says why when neither the activity nor the day list is known', async () => {
    habitAlone()
    doneToday()
    server.failing.add(LOGS)
    server.failing.add(API.habits.list)
    const { tree } = await renderHabitDetail()

    expect(textIn(tree)).toContain('habits.detail.logsError')
    const log = controls(tree.root, 'habits.logHabit')[0]
    expect(log && disabled(log)).toBe(true)
  })
})

describe('the figures of the habit page', () => {
  it('say that they did not load in place of the dashes, and come back after Try again', async () => {
    habitAlone()
    doneToday()
    server.failing.add(API.habits.metrics('habit-1'))
    const { tree, client } = await renderHabitDetail()

    const card = () => tree.root.findAll((node) => node.props.testID === 'habit-detail-stat-card')[0]!
    expect(renderedText(card())).toContain('habits.detail.metricsError')
    expect(renderedText(card())).not.toContain('habits.detail.currentStreak')
    expect(renderedText(card())).not.toContain('-')

    server.failing.clear()
    await press(controls(card(), 'habits.detail.retry')[0])
    await settle(client)
    expect(renderedText(card())).not.toContain('habits.detail.metricsError')
    expect(renderedText(card())).toContain('habits.detail.currentStreak')
    expect(renderedText(card())).toContain('2')
  })
})

function TagStep() {
  const tags = useTagSelection([])
  const view = useTagStepView({ tags, title: 'Run', description: '', open: true, onContinue: () => {} })
  return <View><StepFrame view={view} /></View>
}

describe('the tag step', () => {
  it('never looks like an account with no tags when the tags do not load, and shows the tags after Try again', async () => {
    server.failing.add(API.tags.list)
    stubRead(API.tags.list, () => Response.json([{ id: 'tag-1', name: 'Health', color: '#22c55e' }]))
    const client = newHabitDetailClient()
    let tree!: ReactTestRenderer
    await act(async () => { tree = create(<QueryClientProvider client={client}><TagStep /></QueryClientProvider>); await Promise.resolve() })
    await settle(client)

    const answers = () => findAnswers(tree.root as never).map(answerLabel)
    expect(textIn(tree)).toContain('habits.flow.tags.loadError')
    expect(answers()).toEqual(['habits.flow.tags.none'])
    expect(tree.root.findAll((node) => String(node.type) === 'TextInput' && node.props.accessibilityLabel === 'habits.form.newTag')).not.toHaveLength(0)

    server.failing.clear()
    await press(controls(tree.root, 'common.retry')[0])
    await settle(client)
    expect(textIn(tree)).not.toContain('habits.flow.tags.loadError')
    expect(answers()).toEqual(['Health', 'habits.flow.tags.none'])
    await act(() => { tree.unmount() })
  })

  it('shows a skeleton and no answers while the first read of the tags runs', async () => {
    let answer!: () => void
    stubRead(API.tags.list, () => new Promise<Response>((resolve) => { answer = () => resolve(Response.json([])) }))
    const client = newHabitDetailClient()
    let tree!: ReactTestRenderer
    await act(async () => { tree = create(<QueryClientProvider client={client}><TagStep /></QueryClientProvider>); await Promise.resolve() })

    expect(findAnswers(tree.root as never)).toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar' && node.props.accessibilityLabel === 'common.loading')).not.toHaveLength(0)
    await act(async () => { answer(); await Promise.resolve() })
    await settle(client)
    expect(findAnswers(tree.root as never).map(answerLabel)).toEqual(['habits.flow.tags.none'])
    expect(textIn(tree)).not.toContain('habits.flow.tags.loadError')
    await act(() => { tree.unmount() })
  })
})

const RETROSPECTIVE = {
  period: 'month', fromCache: false,
  narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
  metrics: { completionRate: 100, totalCompletions: 1, totalScheduled: 1, activeDays: 1, periodDays: 30, currentStreak: 1, bestStreak: 1, badHabitSlips: 0, weeklyConsistency: [1, 0, 0, 0, 0, 0, 0], topHabits: [], needsAttention: [], completionSeries: null },
}

describe('Progress', () => {
  for (const part of ['goals', 'achievements'] as const) {
    it(`says that some numbers did not load when the ${part} fail, keeps the row, and shows the value after Try again`, async () => {
      stubRead(API.habits.retrospective, () => Response.json(RETROSPECTIVE))
      stubRead(API.goals.list, () => Response.json({ items: [createMockGoal({ status: 'Active' })], page: 1, pageSize: 100, totalCount: 1, totalPages: 1 }))
      stubRead(API.gamification.profile, () => Response.json(createMockGamificationProfile()))
      stubRead(API.notifications.list, () => Response.json({ items: [], unreadCount: 0, totalCount: 0 }))
      server.profile = { ...server.profile, canViewGamification: true }
      server.failing.add(part === 'goals' ? API.goals.list : API.gamification.profile)
      const client = newHabitDetailClient()
      let tree!: ReactTestRenderer
      await act(async () => { tree = create(<QueryClientProvider client={client}><ProgressOverviewRoute /></QueryClientProvider>); await Promise.resolve() })
      await settle(client)

      // WHY: the achievements read starts only after the profile arrives, so it can begin after the first settle. https://vitest.dev/api/vi.html#vi-waitfor
      await vi.waitFor(() => expect(textIn(tree)).toContain('progressSun.someFailed'), { timeout: 10_000 })
      expect(controls(tree.root, `progressScreen.sections.${part}`)).not.toHaveLength(0)

      server.failing.clear()
      await press(controls(tree.root, 'common.retry')[0])
      await settle(client)
      expect(textIn(tree)).not.toContain('progressSun.someFailed')
      expect(textIn(tree)).toContain(part === 'goals' ? 'progressSun.goalsValue' : 'progressSun.levelValue')
      await act(() => { tree.unmount() })
    })
  }
})
