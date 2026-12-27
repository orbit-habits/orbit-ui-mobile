import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { StyleSheet } from 'react-native'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import type { Rect } from '@orbit/scene'
import { OrbitDoor } from '@/components/scene/orbit-door'
import { useUIStore } from '@/stores/ui-store'

let tree: ReactTestRenderer
const place = { left: 100, top: 40, width: 80, height: 60 }

beforeEach(() => { useUIStore.setState(useUIStore.getInitialState()) })
afterEach(async () => { await act(() => tree.unmount()) })

async function mount(at: Rect | null) { await act(() => { tree = create(<OrbitDoor place={{ value: at } as never} />) }) }
function doors() { return tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === 'conversation-entry-button') }
function seat() {
  const door = doors()[0]!
  let node = door.parent
  while (node && !(StyleSheet.flatten(node.props.style) as { transform?: unknown } | undefined)?.transform) node = node.parent
  return StyleSheet.flatten(node!.props.style) as { width: number; height: number; transform: Record<string, number>[] }
}

it('opens the conversation from the place of Orbit, and goes away with it', async () => {
  await mount(place)
  expect(doors()[0]!.props.accessibilityLabel).toBe('shell.conversationEntry.open')
  expect(seat()).toMatchObject({ width: 80, height: 60, transform: [{ translateX: 100 }, { translateY: 40 }] })
  await act(() => { (doors()[0]!.props.onPress as () => void)() })
  expect(useUIStore.getState().aiConversationOpen).toBe(true)
  expect(doors()).toHaveLength(0)
})

it('keeps the minimum touch target round a small Orbit, with the same center', async () => {
  await mount({ left: 100, top: 100, width: 20, height: 20 })
  expect(seat()).toMatchObject({ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, transform: [{ translateX: 110 - TOUCH_TARGET_MIN / 2 }, { translateY: 110 - TOUCH_TARGET_MIN / 2 }] })
})

it('puts the press away from the screen while the scene has no place for Orbit', async () => {
  await mount(null)
  expect(seat().transform[0]!.translateX).toBeLessThan(-1000)
})

it('draws nothing while a sheet, the select mode or the conversation is open', async () => {
  useUIStore.setState({ openOverlayIds: ['sheet:x'] })
  await mount(place)
  expect(doors()).toHaveLength(0)
})
