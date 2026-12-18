import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { useHabitListConfirmations } from '@/components/habits/use-habit-list-confirmations'

const captureException = vi.hoisted(() => vi.fn())

vi.mock('@sentry/nextjs', () => ({ captureException }))

describe('useHabitListConfirmations', () => {
  it('reports a failed duplicate to Sentry and closes the confirmation', async () => {
    const failure = new Error('duplicate failed')
    const queries = {
      habitsById: new Map(),
      childrenByParent: new Map(),
      deleteHabitMut: { mutateAsync: vi.fn() },
      duplicateHabitMut: { mutateAsync: vi.fn().mockRejectedValue(failure) },
    } as unknown as Parameters<typeof useHabitListConfirmations>[0]
    const { result } = renderHook(() => useHabitListConfirmations(queries))

    act(() => result.current.promptDuplicate(createMockHabit()))
    await act(() => result.current.confirmDuplicate())

    expect(captureException).toHaveBeenCalledWith(failure)
    expect(result.current.habitToDuplicate).toBeNull()
  })
})
