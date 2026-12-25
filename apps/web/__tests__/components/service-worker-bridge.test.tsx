import { NextIntlClientProvider } from 'next-intl'
import { useChatStore } from '@/stores/chat-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { habitKeys, notificationKeys } from '@orbit/shared/query'

const mockPush = vi.fn()
const desktop = vi.hoisted(() => ({ resume: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/desktop-push', () => ({ resumeDesktopPush: desktop.resume }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))

const mockCaptureException = vi.fn()
vi.mock('@sentry/nextjs', () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}))

import { useUIStore } from '@/stores/ui-store'
import { ServiceWorkerBridge } from '@/components/service-worker-bridge'

function installServiceWorkerContainer(register = vi.fn().mockResolvedValue({})) {
  const container = Object.assign(new EventTarget(), { register })
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: container,
  })
  return container
}

function renderBridge() {
  const queryClient = new QueryClient()
  const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries')
  const view = render(
    <NextIntlClientProvider locale="en"><QueryClientProvider client={queryClient}>
      <ServiceWorkerBridge />
    </QueryClientProvider></NextIntlClientProvider>,
  )
  return { ...view, invalidateQueries }
}

function postFromWorker(container: EventTarget, data: unknown, ports: MessagePort[] = []) {
  act(() => {
    container.dispatchEvent(Object.assign(new Event('message'), { data, ports }))
  })
}

function createReplyPort() {
  const channel = new MessageChannel()
  const receipts: unknown[] = []
  channel.port1.onmessage = (event) => receipts.push(event.data)
  return {
    port: channel.port2,
    receipts: async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      channel.port1.close()
      return receipts
    },
  }
}

describe('ServiceWorkerBridge', () => {
  beforeEach(() => {
    useUIStore.setState({ astraConversationOpen: false })
    useChatStore.setState({ messages: [], proactiveOutcomes: {} })
    mockPush.mockReset()
    mockCaptureException.mockReset()
    window.history.replaceState(null, '', '/')
  })

  afterEach(() => {
    vi.useRealTimers()
    desktop.resume.mockClear()
    Reflect.deleteProperty(document, 'visibilityState')
    Reflect.deleteProperty(navigator, 'serviceWorker')
    Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
  })

  it('renews while the desktop window remains hidden and stops its timer on unmount', async () => {
    vi.useFakeTimers()
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke: vi.fn() } })
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    const { unmount } = renderBridge()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const initialCalls = desktop.resume.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60 * 1000) })
    expect(desktop.resume.mock.calls.length).toBe(initialCalls + 1)
    unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60 * 1000) })
    expect(desktop.resume.mock.calls.length).toBe(initialCalls + 1)
  })

  it('resumes native registration and refreshes the inbox without registering Web Push inside the shell', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke: vi.fn() } })
    const container = installServiceWorkerContainer()
    const { invalidateQueries } = renderBridge()
    await vi.waitFor(() => expect(desktop.resume).toHaveBeenCalled())
    expect(container.register).not.toHaveBeenCalled()
    act(() => { window.dispatchEvent(new CustomEvent('orbit-desktop-push')) })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: notificationKeys.lists() })
  })

  it('refreshes habits after native Done without navigating', () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke: vi.fn() } })
    const { invalidateQueries } = renderBridge()
    act(() => { window.dispatchEvent(new CustomEvent('orbit-desktop-reminder-done')) })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.all })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: notificationKeys.lists() })
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('passes the account language to the shell and updates it when the language changes', async () => {
    Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: { invoke: vi.fn() } })
    const { rerender } = renderBridge()
    await act(async () => { await vi.dynamicImportSettled() })
    expect(desktop.resume).toHaveBeenCalledWith(null, 'en')
    desktop.resume.mockClear()
    rerender(<NextIntlClientProvider locale="pt-BR"><QueryClientProvider client={new QueryClient()}><ServiceWorkerBridge /></QueryClientProvider></NextIntlClientProvider>)
    await act(async () => { await vi.dynamicImportSettled() })
    expect(desktop.resume).toHaveBeenCalledWith(null, 'pt-BR')
  })

  it('registers the push worker once for the whole origin', () => {
    const container = installServiceWorkerContainer()

    renderBridge()

    expect(container.register).toHaveBeenCalledTimes(1)
    expect(container.register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    })
  })

  it('renders without a service worker API', () => {
    expect('serviceWorker' in navigator).toBe(false)

    expect(() => renderBridge()).not.toThrow()
  })

  it('reports a failed registration instead of dropping it', async () => {
    const failure = new TypeError('Failed to register a ServiceWorker')
    installServiceWorkerContainer(vi.fn().mockRejectedValue(failure))

    renderBridge()

    await vi.waitFor(() => expect(mockCaptureException).toHaveBeenCalledWith(failure))
  })

  it('routes a notification click through the shared destination rule', () => {
    const container = installServiceWorkerContainer()
    renderBridge()

    postFromWorker(container, { type: 'orbit:notification-click', url: '/chat' })
    postFromWorker(container, { type: 'orbit:notification-click', url: '/progress' })

    expect(mockPush.mock.calls).toEqual([['/?orbit=proactive'], ['/progress']])
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(useChatStore.getState().messages).toEqual([])
  })

  it.each([
    ['/streak?source=push#freezes', '/progress/streak?source=push#freezes'],
    ['/progress/streak', '/progress/streak'],
    ['/progress/goals', '/progress/goals'],
    ['/progress/achievements', '/progress/achievements'],
    ['/goals?status=Active', '/progress/goals?status=Active'],
    ['/achievements?earned=latest', '/progress/achievements?earned=latest'],
  ])('routes the section push %s with its carried state', (url, destination) => {
    const container = installServiceWorkerContainer()
    renderBridge()
    postFromWorker(container, { type: 'orbit:notification-click', url })
    expect(mockPush).toHaveBeenCalledWith(destination)
  })

  it('confirms a notification click on the worker reply port, so the worker does not reload the window', async () => {
    const container = installServiceWorkerContainer()
    renderBridge()
    const reply = createReplyPort()

    postFromWorker(container, { type: 'orbit:notification-click', url: '/chat' }, [reply.port])

    expect(mockPush).toHaveBeenCalledWith('/?orbit=proactive')
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(useChatStore.getState().messages).toEqual([])
    expect(await reply.receipts()).toEqual([{ type: 'orbit:notification-click-received' }])
  })

  it('confirms a click the shared rule rejects, since the launch link would be rejected the same way', async () => {
    const container = installServiceWorkerContainer()
    renderBridge()
    const reply = createReplyPort()

    postFromWorker(container, { type: 'orbit:notification-click', url: '//evil.example' }, [reply.port])

    expect(mockPush).not.toHaveBeenCalled()
    expect(await reply.receipts()).toEqual([{ type: 'orbit:notification-click-received' }])
  })

  it.each(['/social/x', '//evil.example', 'https://evil.example', 42])(
    'does not navigate for a rejected url %s',
    (url) => {
      const container = installServiceWorkerContainer()
      renderBridge()

      postFromWorker(container, { type: 'orbit:notification-click', url })

      expect(mockPush).not.toHaveBeenCalled()
    },
  )

  it('ignores messages that are not from the push worker contract', () => {
    const container = installServiceWorkerContainer()
    const { invalidateQueries } = renderBridge()

    postFromWorker(container, null)
    postFromWorker(container, 'orbit:push-received')
    postFromWorker(container, { type: 'other', url: '/chat' })

    expect(mockPush).not.toHaveBeenCalled()
    expect(invalidateQueries).not.toHaveBeenCalled()
  })

  it('refreshes habit next times after notification Done without navigating', () => {
    const container = installServiceWorkerContainer()
    const { invalidateQueries } = renderBridge()
    postFromWorker(container, { type: 'orbit:reminder-done' })
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.all })
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('refreshes the notification list when a push arrives', () => {
    const container = installServiceWorkerContainer()
    const { invalidateQueries } = renderBridge()

    postFromWorker(container, { type: 'orbit:push-received' })

    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: notificationKeys.lists() })
  })

  it('stops listening after unmount', () => {
    const container = installServiceWorkerContainer()
    const { unmount, invalidateQueries } = renderBridge()

    unmount()
    postFromWorker(container, { type: 'orbit:push-received' })
    postFromWorker(container, { type: 'orbit:notification-click', url: '/chat' })

    expect(invalidateQueries).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('opens the destination a new window was launched for, then clears it from the address bar', () => {
    installServiceWorkerContainer()
    window.history.replaceState(null, '', '/?date=2026-09-29&notificationUrl=%2Fprofile')

    renderBridge()

    expect(mockPush).toHaveBeenCalledWith('/profile')
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('?date=2026-09-29')
  })

  it('routes a conversation notification through the authenticated Astra entry', () => {
    installServiceWorkerContainer()
    window.history.replaceState(null, '', '/?notificationUrl=%2Fchat')
    renderBridge()
    expect(mockPush).toHaveBeenCalledWith('/?orbit=proactive')
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(useChatStore.getState().messages).toEqual([])
  })

  it('keeps the Astra launch intent in the route through anonymous onboarding and sign-in', () => {
    installServiceWorkerContainer()
    window.history.replaceState(null, '', '/onboarding?notificationUrl=%2Fchat')
    renderBridge()
    expect(mockPush).toHaveBeenCalledWith('/?orbit=proactive')
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(useChatStore.getState().messages).toEqual([])
  })

  it('stays on the origin for a crafted launch link and still clears it', () => {
    installServiceWorkerContainer()
    window.history.replaceState(null, '', '/?notificationUrl=%2F%2Fevil.example')

    renderBridge()

    expect(mockPush).not.toHaveBeenCalled()
    expect(window.location.href).toBe(`${window.location.origin}/`)
  })
})
