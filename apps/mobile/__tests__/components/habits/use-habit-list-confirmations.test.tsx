import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { useHabitListConfirmations } from '@/components/habits/use-habit-list-confirmations'

const TestRenderer = require('react-test-renderer')

const captureException = vi.hoisted(() => vi.fn())

vi.mock('@sentry/react-native', () => ({ captureException }))

describe('useHabitListConfirmations', () => {
  it('reports a failed duplicate to Sentry and closes the confirmation', async () => {
    const failure = new Error('duplicate failed')
    const queries = {
      habitsById: new Map(),
      childrenByParent: new Map(),
      deleteMutation: { mutateAsync: vi.fn() },
      duplicateMutation: { mutateAsync: vi.fn().mockRejectedValue(failure) },
    } as unknown as Parameters<typeof useHabitListConfirmations>[0]
    let confirmations!: ReturnType<typeof useHabitListConfirmations>
    function Harness() {
      confirmations = useHabitListConfirmations(queries)
      return null
    }
    TestRenderer.act(() => { TestRenderer.create(<Harness />) })

    TestRenderer.act(() => confirmations.promptDuplicate(createMockHabit()))
    await TestRenderer.act(() => confirmations.confirmDuplicate())

    expect(captureException).toHaveBeenCalledWith(failure)
    expect(confirmations.habitToDuplicate).toBeNull()
  })
})
