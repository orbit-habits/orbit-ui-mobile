import type { ReactElement } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { focusedPeriodMetricsFixture, focusedPeriodTotalFixture } from '@orbit/shared/test-support/chat-fixtures'
import { MetricsCard } from '@/components/chat/metrics-card'
import { PeriodTotalCard } from '@/components/chat/period-total-card'

// WHY: expo-router needs the native router, which a still render does not have https://docs.expo.dev/router/reference/testing/
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

interface TestNode { findAll(predicate: (node: TestNode) => boolean): TestNode[]; readonly type: unknown; readonly props: Readonly<Record<string, unknown>> }

function textNodes(element: ReactElement): TestNode[] {
  let tree: { root: TestNode } | undefined
  void act(() => { tree = create(element) })
  if (!tree) throw new Error('Period total card did not mount')
  return tree.root.findAll((node) => node.type === Text)
}

function texts(element: ReactElement): string[] {
  return textNodes(element).map((node) => [node.props.children].flat().join(''))
}

describe('a period total', () => {
  it('names the one habit that it counts', () => {
    expect(texts(<PeriodTotalCard card={{ ...focusedPeriodTotalFixture, habitId: '00000000-0000-4000-8000-000000000001', habitTitle: 'Water' }} />)).toContain('Water')
  })

  it('wraps a long habit name instead of cutting it to one line', () => {
    const habitTitle = 'Read 20 pages of a non-fiction book before bed'
    const habitNode = textNodes(<PeriodTotalCard card={{ ...focusedPeriodTotalFixture, habitId: '00000000-0000-4000-8000-000000000001', habitTitle }} />)
      .find((node) => [node.props.children].flat().join('') === habitTitle)
    expect(habitNode).toBeDefined()
    expect(habitNode?.props.numberOfLines).toBeUndefined()
    expect(habitNode?.props.ellipsizeMode).toBeUndefined()
  })


  it('keeps the habit when a refresh draws the total as progress', () => {
    expect(texts(<MetricsCard metricsCard={{ period: 'week', periodMetrics: focusedPeriodMetricsFixture, completionRate: 80, totalCompletions: 12,
      totalScheduled: 10, activeDays: 9, currentStreak: 2, bestStreak: 4, hasData: true, surfaceId: 'progress', habitId: null, habitTitle: 'Water' }} />))
      .not.toContain('chat.metrics.title')
  })
})
