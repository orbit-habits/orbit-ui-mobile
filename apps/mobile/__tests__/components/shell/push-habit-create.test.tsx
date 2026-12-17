import React, { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HABIT_CREATE_OVERLAY_ID, buildHabitCreateHref } from '@orbit/shared/utils'
import { PushHabitCreate } from '@/components/shell/push-habit-create'
import { useUIStore } from '@/stores/ui-store'

const TestRenderer: typeof import('react-test-renderer') = require('react-test-renderer')
const navigation = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: navigation.push }) }))

beforeEach(() => {
  vi.clearAllMocks()
  useUIStore.setState(useUIStore.getInitialState())
})

async function mount(element: React.ReactElement) {
  let tree!: import('react-test-renderer').ReactTestRenderer
  await TestRenderer.act(() => { tree = TestRenderer.create(<StrictMode>{element}</StrictMode>) })
  return tree
}

const requestCreate = () => useUIStore.getState().setShowCreateModal(true)

describe('Create navigation owned by the root layout', () => {
  it.each([false, true])('pushes once inside the request, with the selected date and conversation origin %s, and never raises the flag', async (conversation) => {
    const tree = await mount(<PushHabitCreate pathname="/" date="2026-09-05" />)
    expect(navigation.push).not.toHaveBeenCalled()
    useUIStore.setState({ astraConversationOpen: conversation })
    const raised = vi.fn()
    const unsubscribe = useUIStore.subscribe((state) => { if (state.showCreateModal) raised() })
    requestCreate()
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(buildHabitCreateHref({ from: '/', date: '2026-09-05', conversation }))
    expect(raised).not.toHaveBeenCalled()
    unsubscribe()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(useUIStore.getState().openOverlayIds).toContain(HABIT_CREATE_OVERLAY_ID)
    await TestRenderer.act(() => tree.update(<></>))
  })

  it('pushes on a request made before it mounts', async () => {
    requestCreate()
    const tree = await mount(<PushHabitCreate pathname="/" date="2026-09-05" />)
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(buildHabitCreateHref({ from: '/', date: '2026-09-05' }))
    await TestRenderer.act(() => tree.update(<></>))
  })

  it('keeps a request raised after it unmounts, with no push', async () => {
    const tree = await mount(<PushHabitCreate pathname="/" date={null} />)
    await TestRenderer.act(() => tree.update(<></>))
    requestCreate()
    expect(navigation.push).not.toHaveBeenCalled()
    expect(useUIStore.getState().showCreateModal).toBe(true)
  })

  it('leaves an unseeded entry without a date', async () => {
    requestCreate()
    const tree = await mount(<PushHabitCreate pathname="/" date={null} />)
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith('/habits/new?from=%2F')
    await TestRenderer.act(() => tree.update(<></>))
  })
})
