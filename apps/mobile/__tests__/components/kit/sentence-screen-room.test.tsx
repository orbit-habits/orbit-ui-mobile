import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Text } from 'react-native'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SceneHostContext } from '@/components/scene'
import { SentenceScreen } from '@/components/kit/screens'
import { __setScrollToImpl } from '../../../test-mocks/react-native'

const TestRenderer = require('react-test-renderer')

type Node = { type: unknown; props: Record<string, any>; findAll: (predicate: (node: Node) => boolean) => Node[] }

const SCENE = { act: 'hello', options: { target: 'sky' } } as const

async function render(host: { show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn>; moved: () => void }, scene: SceneSpec = SCENE) {
  let tree!: { root: Node }
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(
      <SceneHostContext.Provider value={host as never}>
        <SentenceScreen title="Goal" sentence={<Text>Which habits count?</Text>} scene={scene} desk={<Text>desk</Text>} />
      </SceneHostContext.Provider>,
    )
    await Promise.resolve()
  })
  return tree
}

const host = () => ({ show: vi.fn(), hide: vi.fn(), moved: vi.fn() })

describe('SentenceScreen room', () => {
  it('scrolls the words to their end when their content or their room changes', async () => {
    const scrolled: number[] = []
    __setScrollToImpl(({ y }: { y?: number }) => { scrolled.push(y ?? 0) })
    const tree = await render(host())
    const words = tree.root.findAll((node) => typeof node.props.onContentSizeChange === 'function' && typeof node.props.onLayout === 'function')[0]!
    TestRenderer.act(() => { words.props.onLayout({ nativeEvent: { layout: { height: 200 } } }) })
    TestRenderer.act(() => { words.props.onContentSizeChange(300, 900) })
    expect(scrolled.at(-1)).toBe(700)
    TestRenderer.act(() => { words.props.onLayout({ nativeEvent: { layout: { height: 300 } } }) })
    expect(scrolled.at(-1)).toBe(600)
  })

  it('shows no Orbit under 44 points of sky, and shows it again when the room returns', async () => {
    const orbit = host()
    const tree = await render(orbit)
    const sky = () => tree.root.findAll((node) => node.props.testID === 'sky' && typeof node.props.onLayout === 'function')[0]!
    expect(orbit.show).toHaveBeenCalled()
    orbit.show.mockClear()
    orbit.hide.mockClear()
    TestRenderer.act(() => { sky().props.onLayout({ nativeEvent: { layout: { height: 30 } } }) })
    expect(orbit.hide).toHaveBeenCalled()
    expect(orbit.show).not.toHaveBeenCalled()
    TestRenderer.act(() => { sky().props.onLayout({ nativeEvent: { layout: { height: 70 } } }) })
    expect(orbit.show).toHaveBeenCalled()
  })

  it('keeps the object over each answer when the sky has no room for Orbit', async () => {
    const orbit = host()
    const glass = { act: 'thing', options: { target: 'thing', name: 'glass' } } as const
    const tree = await render(orbit, { act: 'system', options: { target: 'sky', with: [glass] } })
    TestRenderer.act(() => { tree.root.findAll((node) => node.props.testID === 'sky' && typeof node.props.onLayout === 'function')[0]!.props.onLayout({ nativeEvent: { layout: { height: 30 } } }) })
    expect(orbit.show.mock.calls.at(-1)![1].spec).toMatchObject({ act: 'thing', options: { target: 'thing', name: 'glass' } })
  })
})
