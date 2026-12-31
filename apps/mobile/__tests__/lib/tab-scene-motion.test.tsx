import React, { Profiler, useSyncExternalStore } from 'react'
import { usePathname } from 'expo-router'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TabLayout from '@/app/(tabs)/_layout'

const router = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    pathname: '/',
    navigatorRenders: 0,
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
  const Navigator = ({ children }: { children: React.ReactNode }) => {
    router.navigatorRenders += 1
    return <>{children}</>
  }
  return {
    Tabs: Object.assign(Navigator, { Screen: () => null }),
    usePathname: () => useSyncExternalStore(router.subscribe, () => router.pathname),
  }
})

function CurrentPath() {
  return usePathname()
}

describe('TabLayout during navigation', () => {
  let tree: ReactTestRenderer
  let commits = 0

  beforeEach(async () => {
    router.pathname = '/'
    router.navigatorRenders = 0
    commits = 0
    await act(() => {
      tree = create(
        <>
          <CurrentPath />
          <Profiler id="tabs" onRender={() => { commits += 1 }}><TabLayout /></Profiler>
        </>,
      )
    })
    expect(tree.toJSON()).toBe('/')
    expect({ renders: router.navigatorRenders, commits }).toEqual({ renders: 1, commits: 1 })
  })

  afterEach(async () => {
    await act(() => tree.unmount())
  })

  it.each([
    ['a tab', ['/calendar']],
    ['a tab to the left', ['/profile', '/progress']],
    ['a route above the tabs and back', ['/habits/habit-1', '/']],
  ])('keeps the initial layout when the path changes to %s', async (_case, paths) => {
    for (const pathname of paths) {
      await act(() => router.go(pathname))

      expect(tree.toJSON()).toBe(pathname)
      expect({ renders: router.navigatorRenders, commits }, pathname).toEqual({ renders: 1, commits: 1 })
    }
  })
})
