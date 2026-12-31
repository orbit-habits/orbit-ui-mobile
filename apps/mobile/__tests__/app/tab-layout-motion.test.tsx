import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import TabLayout from '@/app/(tabs)/_layout'

type Options = Record<string, unknown>
type ScreenOptions = Options | ((props: { route: { name: string } }) => Options)

const state = vi.hoisted((): { pathname: string; options: ScreenOptions } => ({ pathname: '/', options: {} }))

vi.mock('expo-router', () => {
  const Navigator = ({ children, screenOptions }: { children: React.ReactNode; screenOptions: ScreenOptions }) => {
    state.options = screenOptions
    return <>{children}</>
  }
  return { Tabs: Object.assign(Navigator, { Screen: () => null }), usePathname: () => state.pathname }
})

describe('TabLayout', () => {
  it.each(['/', '/habits/habit-1'])('switches directly after a launch on %s, including a quick return', async (start) => {
    state.pathname = start
    let tree: ReactTestRenderer
    await act(() => { tree = create(<TabLayout />) })
    for (const name of ['index', 'calendar', 'index', 'progress', 'profile', 'progress']) {
      state.pathname = name === 'index' ? '/' : `/${name}`
      await act(() => tree.update(<TabLayout />))
      const options = typeof state.options === 'function' ? state.options({ route: { name } }) : state.options
      expect(options.animation).toBe('none')
      expect(options.transitionSpec).toBeUndefined()
      expect(options.sceneStyleInterpolator).toBeUndefined()
      expect(options.sceneStyle).not.toHaveProperty('opacity')
      expect(options.sceneStyle).not.toHaveProperty('transform')
    }
    await act(() => tree.unmount())
  })
})
