import React, { Profiler, useSyncExternalStore } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TabLayout from '@/app/(tabs)/_layout'

const router = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    pathname: '/',
    layoutRenders: 0,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    go(pathname: string) {
      this.pathname = pathname
      for (const listener of listeners) listener()
    },
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('expo-router', () => {
  const Navigator = ({ children }: { children: React.ReactNode }) => <>{children}</>
  return {
    Tabs: Object.assign(Navigator, { Screen: () => null }),
    usePathname: () => {
      router.layoutRenders += 1
      return useSyncExternalStore(router.subscribe, () => router.pathname)
    },
  }
})

describe('TabLayout renders for each tab switch', () => {
  let tree: ReactTestRenderer
  let commits = 0

  beforeEach(async () => {
    router.pathname = '/'
    await act(() => {
      tree = create(<Profiler id="tabs" onRender={() => { commits += 1 }}><TabLayout /></Profiler>)
    })
  })

  afterEach(async () => {
    await act(() => tree.unmount())
  })

  it.each([
    ['a tab', ['/calendar']],
    ['a tab to the left', ['/profile', '/progress']],
    ['a route above the tabs and back', ['/habits/habit-1', '/']],
  ])('renders the layout once for each change of path to %s', async (_case, paths) => {
    for (const pathname of paths) {
      router.layoutRenders = 0
      commits = 0

      await act(() => router.go(pathname))

      expect({ pathname, renders: router.layoutRenders, commits }).toEqual({ pathname, renders: 1, commits: 1 })
    }
  })
})
