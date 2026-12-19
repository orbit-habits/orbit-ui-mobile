import React from 'react'
import { QueryObserver, type QueryKey } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus'
import { queryClient } from '@/lib/query-client'

const TestRenderer = require('react-test-renderer')

const screen = vi.hoisted(() => ({ focus: () => {} }))

vi.mock('expo-router', async () => {
  const { useEffect } = await import('react')
  return {
    useFocusEffect: (onFocus: () => void) => {
      useEffect(() => {
        screen.focus = onFocus
        onFocus()
      }, [onFocus])
    },
  }
})

const SHOWN_QUERY_KEYS = [['shown']]

function Tab() {
  useRefreshOnFocus(SHOWN_QUERY_KEYS)
  return null
}

const settle = () => TestRenderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

describe('useRefreshOnFocus', () => {
  let tree: { unmount: () => void }
  let unsubscribe: (() => void)[]

  function observe(queryKey: QueryKey) {
    const read = vi.fn(() => Promise.resolve('value'))
    const observer = new QueryObserver(queryClient, { queryKey, queryFn: read, staleTime: Infinity })
    unsubscribe.push(observer.subscribe(() => {}))
    return read
  }

  const markStale = () => queryClient.invalidateQueries({ refetchType: 'none' })

  async function mountTab() {
    TestRenderer.act(() => {
      tree = TestRenderer.create(<Tab />)
    })
    await settle()
  }

  async function focusAgain() {
    TestRenderer.act(() => screen.focus())
    await settle()
  }

  beforeEach(() => {
    unsubscribe = []
  })

  afterEach(() => {
    TestRenderer.act(() => tree.unmount())
    unsubscribe.forEach((stop) => stop())
    queryClient.clear()
  })

  it('leaves the first focus to the mount, then reads only the stale data of its keys', async () => {
    const shown = observe(['shown', 'list'])
    const other = observe(['other'])
    await settle()
    await markStale()

    await mountTab()
    expect(shown).toHaveBeenCalledTimes(1)

    await focusAgain()
    expect(shown).toHaveBeenCalledTimes(2)
    expect(other).toHaveBeenCalledTimes(1)

    await focusAgain()
    expect(shown).toHaveBeenCalledTimes(2)
  })

  it('keeps a read that is in flight instead of a second request', async () => {
    const shown = observe(['shown'])
    await settle()
    await mountTab()
    let finish: (value: string) => void = () => {}
    shown.mockImplementationOnce(() => new Promise<string>((resolve) => { finish = resolve }))
    await markStale()
    void queryClient.refetchQueries({ queryKey: ['shown'] })

    await focusAgain()

    expect(shown).toHaveBeenCalledTimes(2)
    finish('new value')
    await settle()
    expect(queryClient.getQueryData(['shown'])).toBe('new value')
  })
})
