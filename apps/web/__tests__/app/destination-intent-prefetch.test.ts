import { createElement } from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import AppLayout from '@/app/(app)/layout'
import { getQueryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

const mocks = vi.hoisted(() => ({
  router: {
    back: vi.fn(),
    forward: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  },
}))

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useParams: () => ({}),
  useRouter: () => mocks.router,
  useSearchParams: () => new URLSearchParams(),
}))

const destinations = [
  ['/', ptBR.nav.today],
  ['/calendar', ptBR.nav.calendar],
  ['/progress', ptBR.nav.progress],
  ['/profile', ptBR.nav.profile],
] as const

const intents = [
  ['points at', (target: Element) => fireEvent.pointerOver(target)],
  ['touches', (target: Element) => fireEvent.touchStart(target)],
  ['focuses', (target: Element) => fireEvent.focusIn(target)],
] as const

function fullPrefetches() {
  return mocks.router.prefetch.mock.calls.filter(([, options]) => options?.kind === PrefetchKind.FULL)
}

async function renderLayout() {
  const child = createElement(
    'div',
    null,
    createElement('p', null, 'Page content'),
    createElement('a', { href: '/profile?tab=general' }, 'Profile query'),
    createElement('a', { href: '/habits/new' }, 'New habit'),
    createElement('a', { href: '/progress/goals' }, 'Goals'),
    createElement('a', { href: 'https://example.com/calendar' }, 'External calendar'),
    createElement('a', { href: 'https://[' }, 'Broken href'),
  )
  const layoutProps = { children: child }
  const providerProps = {
    locale: 'pt-BR',
    messages: ptBR,
    timeZone: 'UTC',
    children: createElement(AppLayout, layoutProps),
  }
  let view!: ReturnType<typeof render>
  await act(async () => {
    view = render(createElement(NextIntlClientProvider, providerProps))
  })
  return view
}

describe('AppLayout destination intent prefetch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    useAuthStore.setState({ ...useAuthStore.getInitialState(), startExpiryMonitor: () => () => {} })
    useUIStore.setState(useUIStore.getInitialState())
  })

  afterEach(() => {
    cleanup()
    getQueryClient().clear()
    useAuthStore.setState(useAuthStore.getInitialState())
    useUIStore.setState(useUIStore.getInitialState())
    vi.unstubAllGlobals()
  })

  it('waits 3 seconds after load before the automatic prefetch of the four destinations and runs no full prefetch', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await renderLayout()
      expect(mocks.router.prefetch).not.toHaveBeenCalled()
      await act(async () => { await vi.advanceTimersByTimeAsync(2999) })
      expect(mocks.router.prefetch).not.toHaveBeenCalled()
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(mocks.router.prefetch.mock.calls.map(([href]) => href)).toEqual(['/', '/calendar', '/progress', '/profile'])
      expect(fullPrefetches()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('runs the automatic prefetch in an idle callback when the browser has one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const idle = vi.fn((run: () => void) => { run(); return 7 })
    vi.stubGlobal('requestIdleCallback', idle)
    vi.stubGlobal('cancelIdleCallback', vi.fn())
    try {
      await renderLayout()
      await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
      expect(idle).toHaveBeenCalledTimes(1)
      expect(mocks.router.prefetch).toHaveBeenCalledTimes(4)
    } finally {
      vi.useRealTimers()
    }
  })

  it('cancels the automatic prefetch when the layout unmounts before the delay', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const view = await renderLayout()
      view.unmount()
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(mocks.router.prefetch).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(intents)('loads the full route when the user %s a real tab in BottomTabBar', async (_intent, trigger) => {
    const { container } = await renderLayout()
    const tabNav = container.querySelector<HTMLElement>('[data-tab-items]')!
    for (const [href, label] of destinations) {
      mocks.router.prefetch.mockClear()
      trigger(within(tabNav).getByRole('link', { name: label }))
      expect(mocks.router.prefetch).toHaveBeenCalledTimes(1)
      expect(mocks.router.prefetch).toHaveBeenCalledWith(href, { kind: PrefetchKind.FULL })
    }
  })

  it.each(intents)('loads the full route when the user %s a real destination row in the wide sidebar', async (_intent, trigger) => {
    const { container } = await renderLayout()
    const sidebarNav = container.querySelector<HTMLElement>('[data-shell-sidebar] nav')!
    for (const [href, label] of destinations) {
      mocks.router.prefetch.mockClear()
      trigger(within(sidebarNav).getByRole('link', { name: label }))
      expect(mocks.router.prefetch).toHaveBeenCalledTimes(1)
      expect(mocks.router.prefetch).toHaveBeenCalledWith(href, { kind: PrefetchKind.FULL })
    }
  })

  it('keeps the query string of a destination link and resolves a touch target on a text node', async () => {
    await renderLayout()
    mocks.router.prefetch.mockClear()
    const queryLink = screen.getByRole('link', { name: 'Profile query' })
    queryLink.firstChild!.dispatchEvent(new Event('touchstart', { bubbles: true }))
    expect(mocks.router.prefetch).toHaveBeenCalledTimes(1)
    expect(mocks.router.prefetch).toHaveBeenCalledWith('/profile?tab=general', { kind: PrefetchKind.FULL })
  })

  it('runs no full prefetch for hash, subroute, cross-origin, invalid, or non-link targets', async () => {
    const { container } = await renderLayout()
    mocks.router.prefetch.mockClear()
    const targets: Element[] = [
      screen.getByRole('link', { name: ptBR.common.skipToContent }),
      screen.getByRole('link', { name: 'New habit' }),
      screen.getByRole('link', { name: 'Goals' }),
      screen.getByRole('link', { name: 'External calendar' }),
      screen.getByRole('link', { name: 'Broken href' }),
      screen.getByText('Page content'),
      container.querySelector('[data-shell-sidebar-toggle]')!,
    ]
    for (const target of targets) {
      for (const [, trigger] of intents) {
        expect(() => trigger(target)).not.toThrow()
      }
    }
    expect(mocks.router.prefetch).not.toHaveBeenCalled()
  })

  it('removes the document listeners on unmount', async () => {
    await renderLayout()
    cleanup()
    mocks.router.prefetch.mockClear()
    const link = document.createElement('a')
    link.setAttribute('href', '/calendar')
    document.body.append(link)
    for (const [, trigger] of intents) trigger(link)
    link.remove()
    expect(mocks.router.prefetch).not.toHaveBeenCalled()
  })
})
