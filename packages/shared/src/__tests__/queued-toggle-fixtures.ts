import type { QueryClient } from '@tanstack/query-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeHabits } from '../utils'
import type { NormalizedHabit } from '../types/habit'
import { stubHabitServer } from './concurrent-habit-writes-fixtures'

export const QUEUED_TOGGLE_DAY = '2026-09-12'

export interface QueuedTogglePlatform {
  getClient: () => QueryClient
  act: (action: () => Promise<void>) => Promise<void>
  /** Mounts the real log hook and the real parent prompt queue. */
  mount: () => Promise<(habit: NormalizedHabit, intent: 'log' | 'unlog') => Promise<void>>
}

/** Taps on one habit while its log is in flight, against a slow fake API. */
export function describeQueuedToggle(platform: QueuedTogglePlatform): void {
  describe('a second tap during a log', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${QUEUED_TOGGLE_DAY}T12:00:00Z`)) })
    afterEach(() => { platform.getClient().clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

    async function start(failing = '') {
      const { server, readList } = stubHabitServer(platform.getClient(), 'a', { a: 150 }, failing)
      const toggle = await platform.mount()
      const habit = () => normalizeHabits(readList() ?? []).get('a')!
      return {
        server, shown: () => habit().isCompleted, written: () => server.items()[0]!.isCompleted,
        tap: (intent: 'log' | 'unlog') => platform.act(async () => { void toggle(habit(), intent); await vi.advanceTimersByTimeAsync(0) }),
        advance: (ms: number) => platform.act(async () => { await vi.advanceTimersByTimeAsync(ms) }),
      }
    }

    it.each([50, 180])('shows a second tap after %i ms at once and ends unlogged', async (delay) => {
      const { server, shown, written, tap, advance } = await start()
      await tap('log')
      await advance(delay)
      await tap('unlog')
      expect(shown()).toBe(false)
      await advance(1000)
      expect([shown(), written(), server.logWrites]).toEqual([false, false, 2])
    })

    it('sends one write when the third tap returns to the first', async () => {
      const { server, shown, written, tap, advance } = await start()
      await tap('log')
      await tap('unlog')
      await tap('log')
      expect(shown()).toBe(true)
      await advance(1000)
      expect([shown(), written(), server.logWrites]).toEqual([true, true, 1])
    })

    it('drops the second tap when the first write fails', async () => {
      const { server, shown, written, tap, advance } = await start('a')
      await tap('log')
      await tap('unlog')
      await advance(1000)
      expect([shown(), written(), server.logWrites]).toEqual([false, false, 1])
    })

    it.each([['log', 'unlog', 0], ['unlog', 'log', 1]] as const)('rolls back to the first %s when the second write, %s, fails', async (first, second, earlierWrites) => {
      const { server, shown, written, tap, advance } = await start()
      if (earlierWrites) { await tap('log'); await advance(1000) }
      await tap(first)
      await tap(second)
      await advance(200)
      server.failing = 'a'
      await advance(1000)
      expect([shown(), written(), server.logWrites]).toEqual([first === 'log', first === 'log', earlierWrites + 2])
    })
  })
}
