import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { HabitRecentTurns } from '@orbit/shared/utils'
import { Pressable } from 'react-native'
import { HabitDetailOrbitLine, useHabitAsk, type HabitAsk } from '@/components/habits/habit-detail-orbit-line'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, values?: Record<string, string | number>) => values?.done === undefined ? key : `${key}:${values.done}/${values.total}` }),
}))

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
type Tree = import('react-test-renderer').ReactTestRenderer

const habit = { id: 'habit-1', title: 'Read' } as NormalizedHabit
const recent = (done: number, unit: HabitRecentTurns['unit'] = 'day', total = 7): HabitRecentTurns => ({ unit, every: 1, done, total })

async function mount(element: React.ReactElement): Promise<Tree> {
  let tree!: Tree
  await renderer.act(async () => { tree = renderer.create(element); await Promise.resolve() })
  return tree
}
const pressAsk = (tree: Tree) => { (tree.root as unknown as { findByProps: (props: object) => { props: { onPress: () => void } } }).findByProps({ testID: 'ask' }).props.onPress() }
const line = (tree: Tree) => JSON.stringify((tree as unknown as { toJSON: () => unknown }).toJSON())
function Ask({ kind }: Readonly<{ kind: HabitAsk }>) {
  const ask = useHabitAsk(habit)
  return <Pressable testID="ask" onPress={() => ask(kind)} />
}

afterEach(() => {
  useChatStore.getState().setDraft('')
  useUIStore.setState({ astraConversationOpen: false })
})

describe('Android habit detail Orbit line', () => {
  it('states how many of the last 7 days the habit was done', async () => {
    const tree = await mount(<HabitDetailOrbitLine habit={habit} recent={recent(5)} />)
    expect(line(tree)).toContain('habits.detail.orbit.turns.day:5/7')
  })

  it('says that the person avoided a habit to avoid, and never that they did it', async () => {
    const tree = await mount(<HabitDetailOrbitLine habit={{ ...habit, isBadHabit: true }} recent={recent(7)} />)
    expect(line(tree)).toContain('habits.detail.orbit.turnsFree.day:7/7')
    expect(line(tree)).not.toContain('habits.detail.orbit.turns.')
  })

  it('never counts a miss: a week with nothing done shows no line and no number', async () => {
    const tree = await mount(<HabitDetailOrbitLine habit={habit} recent={null} />)
    expect(line(tree)).not.toContain('habits.detail.orbit')
  })

  it('holds the place of its line until the turns are known, and says nothing in it', async () => {
    const tree = await mount(<HabitDetailOrbitLine habit={habit} recent={null} keepsRoom />)
    expect(line(tree)).toContain('no-hide-descendants')
    expect(line(tree)).toContain('\u00a0')
    expect(line(tree)).not.toContain('habits.detail.orbit')
  })

  it.each([['review', 'habit-detail:review:habit-1'], ['pause', 'habit-detail:pause:habit-1'], ['rename', 'habit-detail:rename:habit-1']] as const)('opens the Orbit conversation with the %s request about the habit and keeps a typed draft', async (kind, id) => {
    useChatStore.getState().setDraft('')
    const tree = await mount(<Ask kind={kind} />)
    await renderer.act(() => { pressAsk(tree) })
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    expect(useChatStore.getState().draft).not.toBe('')
    useChatStore.getState().setDraft('My draft')
    useChatStore.setState({ contextualSuggestion: null })
    await renderer.act(() => { pressAsk(tree) })
    expect(useChatStore.getState().draft).toBe('My draft')
    expect(useChatStore.getState().contextualSuggestion).toMatchObject({ id })
  })
})
