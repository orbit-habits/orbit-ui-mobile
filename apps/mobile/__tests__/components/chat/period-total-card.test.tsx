import type { ReactElement } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import { focusedPeriodTotalFixture } from '@orbit/shared/test-support/chat-fixtures'
import { PeriodTotalCard } from '@/components/chat/period-total-card'

// WHY: expo-router needs the native router, which a still render does not have https://docs.expo.dev/router/reference/testing/
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}))

interface TestNode { findAll(predicate: (node: TestNode) => boolean): TestNode[]; readonly type: unknown; readonly props: Readonly<Record<string, unknown>> }

function texts(element: ReactElement): string[] {
  let tree: { root: TestNode } | undefined
  void act(() => { tree = create(element) })
  if (!tree) throw new Error('Period total card did not mount')
  return tree.root.findAll((node) => node.type === Text).map((node) => [node.props.children].flat().join(''))
}

describe('a period total', () => {
  it('names the one habit that it counts', () => {
    expect(texts(<PeriodTotalCard card={{ ...focusedPeriodTotalFixture, habitId: '00000000-0000-4000-8000-000000000001', habitTitle: 'Water' }} />)).toContain('Water')
  })

})
