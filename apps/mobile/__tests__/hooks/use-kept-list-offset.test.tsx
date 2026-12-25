import React from 'react'
import type { LayoutChangeEvent } from 'react-native'
import { afterEach, describe, expect, it } from 'vitest'
import { OrbitScreenFocus } from '@/components/ui/orbit-screen-focus'
import { useKeptListOffset } from '@/hooks/use-kept-list-offset'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')

const layout = (height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height } } }) as LayoutChangeEvent

let tree: import('react-test-renderer').ReactTestRenderer | null = null

async function mountList() {
  const scrolls: number[] = []
  let list: ReturnType<typeof useKeptListOffset> | null = null
  const scrollTo = (offset: number) => { scrolls.push(offset) }
  function List() {
    list = useKeptListOffset(scrollTo)
    return null
  }
  const render = (focused: boolean) => <OrbitScreenFocus focused={focused}><List /></OrbitScreenFocus>
  await TestRenderer.act(() => { tree = TestRenderer.create(render(true)) })
  return {
    scrolls,
    list: () => list!,
    focus: async (focused: boolean) => { await TestRenderer.act(() => tree!.update(render(focused))) },
  }
}

afterEach(async () => {
  const current = tree
  tree = null
  if (current) await TestRenderer.act(() => current.unmount())
})

describe('useKeptListOffset', () => {
  it('puts the list back where the person left it once the bars come back after a covering screen', async () => {
    const screen = await mountList()
    screen.list().onLayout(layout(480))
    screen.list().onScroll(400)
    await screen.focus(false)
    screen.list().onLayout(layout(560))
    screen.list().onScroll(320)
    await screen.focus(true)
    expect(screen.scrolls).toEqual([])
    screen.list().onLayout(layout(480))
    expect(screen.scrolls).toEqual([400])
    screen.list().onLayout(layout(470))
    screen.list().onLayout(layout(480))
    expect(screen.scrolls).toEqual([400])
  })

  it('puts the list back at the focus when the bars are already back', async () => {
    const screen = await mountList()
    screen.list().onLayout(layout(480))
    screen.list().onScroll(250)
    await screen.focus(false)
    await screen.focus(true)
    expect(screen.scrolls).toEqual([250])
  })

  it('leaves the list where the person drags it', async () => {
    const screen = await mountList()
    screen.list().onLayout(layout(480))
    screen.list().onScroll(400)
    await screen.focus(false)
    screen.list().onLayout(layout(560))
    await screen.focus(true)
    screen.list().onScrollBeginDrag()
    screen.list().onLayout(layout(480))
    expect(screen.scrolls).toEqual([])
  })
})
