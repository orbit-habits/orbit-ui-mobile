import React, { type ReactElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DialHabit } from '@orbit/shared/contracts/kit'
import { DayDial } from '@/components/kit/day-dial'

/**
 * A shared value of Reanimated that a spring moves. Like `withSpring`, the spring goes on to its own target until `cancelAnimation` or a new value stops it:
 * https://docs.swmansion.com/react-native-reanimated/docs/core/cancelAnimation
 */
interface Turned { value: number; now: number; target: number | null }
const springs = vi.hoisted(() => ({ values: [] as Turned[] }))
vi.mock('react-native-reanimated', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/test-mocks/react-native-reanimated')>(),
  useSharedValue: <Value,>(initial: Value) => {
    const [shared] = React.useState(() => {
      if (typeof initial !== 'number') return { value: initial }
      const turned: Turned = {
        get value() { return turned.now },
        set value(next: number) {
          const written = next as number | { spring: number }
          if (typeof written === 'number') { turned.now = written; turned.target = null } else turned.target = written.spring
        },
        now: initial,
        target: null,
      }
      springs.values.push(turned)
      return turned
    })
    return shared
  },
  withSpring: (spring: number) => ({ spring }),
  cancelAnimation: (shared: Turned) => { if ('target' in shared) shared.target = null },
}))

const habit = (id: string): DialHabit => ({ id, emoji: '', title: id, done: false })
const day = ['read', 'walk', 'water', 'stretch', 'sleep'].map(habit)

let tree: ReactTestRenderer | undefined
const dialOf = (habits: DialHabit[], front: string): ReactElement => (
  <DayDial habits={habits} habitOf={(id) => habits.find((item) => item.id === id)} front={front} onFront={vi.fn()} onOpen={vi.fn()} onToggleParts={vi.fn()} onCheck={vi.fn()} checkLabel={(id) => `log ${id}`} label="Today" />
)
const show = async (habits: DialHabit[], front: string) => { await act(() => { if (tree) tree.update(dialOf(habits, front)); else tree = create(dialOf(habits, front)) }) }
const turning = () => springs.values.filter((shared) => shared.target !== null)
const dial = () => turning()[0]!
const settle = () => { for (const shared of turning()) shared.value = shared.target! }

beforeEach(() => { springs.values.length = 0 })
afterEach(async () => { await act(() => { tree?.unmount() }); tree = undefined })

describe('the dial after a check that takes a habit out of it (mobile)', () => {
  it('stops at the habit in front when the list changes while the dial turns to the next one', async () => {
    await show(day, 'read')
    await show(day, 'water')
    const place = dial()
    expect(place.target).toBe(2)
    place.now = 1.02
    await show(day.filter(({ id }) => id !== 'walk'), 'water')
    settle()
    expect(place.value).toBe(1)
  })

  it('stops at the habit in front after two checks in a row while the dial turns', async () => {
    await show(day, 'read')
    await show(day, 'water')
    const place = dial()
    place.now = 1.6
    await show(day, 'sleep')
    expect(place.target).toBe(4)
    place.now = 2.1
    await show(day.filter(({ id }) => id !== 'walk' && id !== 'stretch'), 'sleep')
    settle()
    expect(place.value).toBe(2)
  })

  it('lets the turn go on when the habit in front keeps its place', async () => {
    await show(day, 'read')
    await show(day, 'water')
    const place = dial()
    place.now = 0.7
    await show([habit('plant'), ...day.filter(({ id }) => id !== 'walk')], 'water')
    expect(place.target).toBe(2)
    settle()
    expect(place.value).toBe(2)
  })
})
