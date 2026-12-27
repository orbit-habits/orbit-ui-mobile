import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateField } from '@/components/ui/date-field'
import { ToolPill } from '@/components/kit/tool-pill'
import { SkipToDaySheet } from '@/components/habits/skip-to-day-sheet'

const account = vi.hoisted((): { timeZone: string | undefined } => ({ timeZone: 'UTC' }))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { weekStartDay: 0, timeZone: account.timeZone } }),
}))

const TestRenderer = require('react-test-renderer') as {
  act: (callback: () => void) => void
  create: (element: React.ReactElement) => import('react-test-renderer').ReactTestRenderer
}

describe('SkipToDaySheet (mobile)', () => {
  beforeEach(() => {
    account.timeZone = 'UTC'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('computes minDate as tomorrow in the account time zone even when ahead of the device', () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00Z'), toFake: ['Date'] })
    account.timeZone = 'Pacific/Kiritimati'

    let tree!: import('react-test-renderer').ReactTestRenderer
    TestRenderer.act(() => {
      tree = TestRenderer.create(
        <SkipToDaySheet
          open
          onClose={vi.fn()}
          onSkipNextOccurrence={vi.fn()}
          onSkipToDate={vi.fn()}
        />,
      )
    })

    const dateField = tree.root.findAllByType(DateField)[0]!
    expect(dateField.props.minDate).toBe('2026-12-26')
    TestRenderer.act(() => tree.unmount())
  })

  it('closes and triggers Next occurrence or the chosen day', () => {
    const onClose = vi.fn()
    const onSkipNextOccurrence = vi.fn()
    const onSkipToDate = vi.fn()

    let tree!: import('react-test-renderer').ReactTestRenderer
    TestRenderer.act(() => {
      tree = TestRenderer.create(
        <SkipToDaySheet
          open
          onClose={onClose}
          onSkipNextOccurrence={onSkipNextOccurrence}
          onSkipToDate={onSkipToDate}
        />,
      )
    })

    TestRenderer.act(() => {
      ;(tree.root.findAllByType(ToolPill)[0]!.props.onPress as () => void)()
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSkipNextOccurrence).toHaveBeenCalledTimes(1)

    TestRenderer.act(() => {
      ;(tree.root.findAllByType(DateField)[0]!.props.onChange as (toDate: string) => void)('2026-12-28')
    })
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onSkipToDate).toHaveBeenCalledWith('2026-12-28')

    TestRenderer.act(() => tree.unmount())
  })
})
