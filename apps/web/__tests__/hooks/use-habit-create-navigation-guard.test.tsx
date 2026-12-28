import { patchNextAppRouterHistory } from '@/__tests__/support/next-app-router-history'
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  completeHabitCreateNavigation,
  useHabitCreateNavigationGuard,
} from '@/hooks/use-habit-create-navigation-guard'

let nextHistory: ReturnType<typeof patchNextAppRouterHistory>

beforeEach(() => { nextHistory = patchNextAppRouterHistory() })
afterEach(() => nextHistory.restore())

function mountGuard() {
  return renderHook(() => useHabitCreateNavigationGuard({
    active: true,
    dirty: true,
    leaving: false,
    onNavigate: vi.fn(),
    onReturn: vi.fn(),
  }))
}

async function backTo(pathname: string) {
  act(() => history.back())
  await waitFor(() => expect(location.pathname).toBe(pathname))
}

async function forwardTo(pathname: string) {
  await act(async () => {
    await new Promise<void>((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true })
      history.forward()
    })
  })
  expect(location.pathname).toBe(pathname)
}

function BeforeUnloadDuringRender({ event }: Readonly<{ event: Event }>) {
  window.dispatchEvent(event)
  return null
}

describe('habit creation history exits', () => {
  it('returns a copied link from the initial browser entry', async () => {
    expect(history.length).toBe(1)
    history.replaceState(null, '', '/habits/new?from=/search')
    const guard = mountGuard()
    const destination = vi.fn()
    act(() => completeHabitCreateNavigation(destination))
    await waitFor(() => expect(destination).toHaveBeenCalledOnce())
    guard.unmount()
    history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['search', {}], renderedSearch: '' } }, '', '/search')
    await waitFor(() => expect(nextHistory.writes.replaceState).toHaveBeenCalledWith(expect.objectContaining({ __NA: true }), '', '/search'))
  })

  it.each(['direct', 'navigated'])('replaces the base on an approved %s exit after router restoration', async (entry) => {
    if (entry === 'navigated') {
      history.pushState(null, '', '/')
      history.pushState(null, '', '/habits/new?from=%2F')
    } else history.replaceState(null, '', '/habits/new?from=%2F')
    const traversalStates: unknown[] = []
    const recordTraversal = () => traversalStates.push(history.state)
    window.addEventListener('popstate', recordTraversal, true)
    const routerRestores: unknown[] = []
    const restoreRoute = () => routerRestores.push(history.state)
    window.addEventListener('popstate', restoreRoute)
    const guard = mountGuard()
    try {
      expect(history.state).toMatchObject({ orbitHabitCreateGuard: '/habits/new?from=%2F', orbitHabitCreateSentinel: true })
      const destination = vi.fn(() => history.replaceState(null, '', '/'))
      act(() => completeHabitCreateNavigation(destination))
      await waitFor(() => expect(destination).toHaveBeenCalledOnce())
      expect(location.pathname).toBe('/')
      expect(routerRestores).toHaveLength(2)
      expect(traversalStates).toMatchObject([
        { orbitHabitCreateGuard: '/habits/new?from=%2F', orbitHabitCreateSentinel: false },
        { orbitHabitCreateGuard: '/habits/new?from=%2F', orbitHabitCreateSentinel: false },
      ])
      expect(history.state).toMatchObject({ __NA: true })
    } finally {
      guard.unmount()
      window.removeEventListener('popstate', recordTraversal, true)
      window.removeEventListener('popstate', restoreRoute)
    }
  })

  it('keeps the origin behind an approved replaced destination', async () => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    const guard = mountGuard()
    act(() => completeHabitCreateNavigation(() => history.replaceState(null, '', '/calendar')))
    await waitFor(() => expect(location.pathname).toBe('/calendar'))
    guard.unmount()
    await backTo('/search')
    await forwardTo('/calendar')
    await forwardTo('/search')
    expect(history.state).not.toHaveProperty('__PRIVATE_NEXTJS_INTERNALS_TREE')
  })

  it.each(['pushState', 'replaceState'] as const)('lets Next %s commit after the create screen unmounts', async (method) => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    const guard = mountGuard()
    const destination = vi.fn()
    act(() => completeHabitCreateNavigation(destination))
    await waitFor(() => expect(destination).toHaveBeenCalledOnce())
    history.replaceState(history.state, '', location.href)
    nextHistory.writes.pushState.mockClear()
    nextHistory.writes.replaceState.mockClear()
    const routerRestore = vi.fn()
    window.addEventListener('popstate', routerRestore)
    guard.unmount()
    history[method]({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['calendar', {}], renderedSearch: '' } }, '', '/calendar')
    expect(nextHistory.writes[method]).toHaveBeenCalledWith(expect.objectContaining({ __NA: true }), '', '/calendar')
    expect(nextHistory.writes[method === 'pushState' ? 'replaceState' : 'pushState']).not.toHaveBeenCalled()
    expect(location.pathname).toBe('/calendar')
    expect(routerRestore).not.toHaveBeenCalled()
    window.removeEventListener('popstate', routerRestore)
    await backTo(method === 'pushState' ? '/habits/new' : '/search')
    history.pushState(null, '', '/progress')
    await backTo(method === 'pushState' ? '/habits/new' : '/search')
  })

  it.each([1, 3])('reuses its sentinel after %s reload-like remounts before returning', async (remounts) => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    let guard = mountGuard()
    const guardedLength = history.length
    for (let index = 0; index < remounts; index += 1) {
      guard.unmount()
      vi.resetModules()
      const reloaded = await import('@/hooks/use-habit-create-navigation-guard')
      guard = renderHook(() => reloaded.useHabitCreateNavigationGuard({
        active: true, dirty: true, leaving: false, onNavigate: vi.fn(), onReturn: vi.fn(),
      }))
      if (index === remounts - 1) {
        act(() => reloaded.completeHabitCreateNavigation(() => history.replaceState(null, '', '/search')))
      }
    }
    await waitFor(() => expect(location.pathname).toBe('/search'))
    guard.unmount()
    expect(history.length).toBe(guardedLength)
    await backTo('/search')
  })

  it('returns from the base after fragment Back and remount', async () => {
    history.pushState(null, '', '/search')
    history.pushState(null, '', '/habits/new?from=/search')
    let guard = mountGuard()
    const guardedLength = history.length
    location.hash = '#one'
    await waitFor(() => expect(location.hash).toBe('#one'))
    location.hash = '#two'
    await waitFor(() => expect(location.hash).toBe('#two'))
    await act(async () => await new Promise<void>((resolve) => {
      window.addEventListener('popstate', () => resolve(), { once: true })
      history.back()
    }))
    expect(location.hash).toBe('#one')
    guard.unmount()
    guard = mountGuard()
    expect(history.length).toBeGreaterThan(guardedLength)
    act(() => completeHabitCreateNavigation(() => history.replaceState(null, '', '/calendar')))
    await waitFor(() => expect(location.pathname).toBe('/calendar'))
    guard.unmount()
    expect(history.length).toBe(guardedLength)
    await backTo('/search')
    await forwardTo('/calendar')
    await forwardTo('/search')
    expect(history.state).not.toHaveProperty('__PRIVATE_NEXTJS_INTERNALS_TREE')
  })

  it.each(['/habits/new', '/habits/new?from=/search'])('keeps a directly opened copied link usable: %s', async (href) => {
    history.pushState(null, '', '/profile')
    history.pushState(null, '', href)
    const guard = mountGuard()
    act(() => completeHabitCreateNavigation(() => history.replaceState(null, '', '/calendar')))
    await waitFor(() => expect(location.pathname).toBe('/calendar'))
    guard.unmount()
    await backTo('/profile')
  })
})

describe.each(['render', 'browser task'])('habit creation unload during %s', (dispatchContext) => {
  it.each([
    { state: 'dirty', dirty: true, leaving: false },
    { state: 'clean', dirty: false, leaving: false },
    { state: 'leaving dirty', dirty: true, leaving: true },
    { state: 'leaving clean', dirty: false, leaving: true },
  ])('never asks the browser beforeunload prompt in $state state because the draft persists', ({ dirty, leaving }) => {
    const guard = renderHook((state) => useHabitCreateNavigationGuard({
      active: true,
      ...state,
      onNavigate: vi.fn(),
      onReturn: vi.fn(),
    }), { initialProps: { dirty: !dirty, leaving: !leaving } })
    guard.rerender({ dirty, leaving })
    const event = new Event('beforeunload', { cancelable: true })
    const errors: unknown[] = []
    const onError = (error: ErrorEvent) => {
      errors.push(error.error)
      error.preventDefault()
    }
    window.addEventListener('error', onError)
    try {
      expect(() => {
        if (dispatchContext === 'render') render(<BeforeUnloadDuringRender event={event} />)
        else window.dispatchEvent(event)
      }).not.toThrow()
      expect(errors).toEqual([])
      expect(event.defaultPrevented).toBe(false)
    } finally {
      window.removeEventListener('error', onError)
      guard.unmount()
    }
  })
})
