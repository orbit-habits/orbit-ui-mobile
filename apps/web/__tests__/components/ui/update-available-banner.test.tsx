import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Profiler, useLayoutEffect } from 'react'
import { act, render, screen, fireEvent } from '@testing-library/react'

vi.mock('next-intl', () => ({
  useTranslations: () => mocks.translate,
}))

const mocks = vi.hoisted(() => ({
  translate: (key: string, _values?: Record<string, string>) => key,
}))

const reloadMock = vi.fn()
const originalLocation = globalThis.location

import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { apiFetch } from '@/lib/api-fetch'
import { useVersionGateStore } from '@/stores/version-gate-store'

function CaptureBannerMount({ onMount }: Readonly<{ onMount: (text: string) => void }>) {
  useLayoutEffect(() => { onMount(screen.getByRole('status').textContent) }, [onMount])
  return <UpdateAvailableBanner />
}

describe('UpdateAvailableBanner', () => {
  beforeEach(() => {
    useVersionGateStore.setState(useVersionGateStore.getInitialState())
    reloadMock.mockReset()
    mocks.translate = (key: string) => key
    Object.defineProperty(globalThis, 'location', {
      value: { ...originalLocation, reload: reloadMock },
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('mounts an empty live region even when the reload state already exists', async () => {
    useVersionGateStore.getState().requireReload('appUpdated')
    const snapshot = vi.fn()
    render(<CaptureBannerMount onMount={snapshot} />)
    expect(snapshot).toHaveBeenCalledWith('')
    await act(async () => {})
    expect(screen.getByRole('status')).toHaveTextContent('errors.api.appUpdated')
  })

  it('does not render again when the store changes a field it does not read', async () => {
    const onRender = vi.fn()
    render(<Profiler id="banner" onRender={onRender}><UpdateAvailableBanner /></Profiler>)
    await act(async () => {})
    onRender.mockClear()

    act(() => useVersionGateStore.setState({ minVersion: '1.5.0' }))

    expect(onRender).toHaveBeenCalledTimes(0)
  })

  it('keeps only an empty live region when no upgrade is required', async () => {
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    expect(screen.getByRole('status')).not.toHaveAttribute('data-update-banner')
  })

  it.each([
    ['a failed Server Action', () => useVersionGateStore.getState().requireReload('appUpdated'), 'errors.api.appUpdated'],
    ['a 426 response', () => useVersionGateStore.getState().markUpgradeRequired('1.5.0'), 'forceUpdate.banner'],
  ])('announces %s through a live region that was already mounted and empty', async (_trigger, trigger, message) => {
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()

    act(trigger)

    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent(message)
  })

  it('renders the banner when an upgrade is required', async () => {
    useVersionGateStore.getState().markUpgradeRequired('1.5.0')
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByText('forceUpdate.banner')).toBeInTheDocument()
    const face = screen.getByRole('status').querySelector('[data-asset="orbit-mascot"]')!
    expect(face).toHaveAttribute('data-orbit-state', 'parado')
    expect(face).toHaveAttribute('width', '48')
    expect(face.nextElementSibling).toHaveTextContent('forceUpdate.banner')
    expect(screen.getByRole('button', { name: 'versionUpdate.laterCta' })).toBeInTheDocument()
  })

  it.each([
    ['en', en, null],
    ['pt-BR', ptBR, null],
    ['en', en, '1.5.0'],
    ['pt-BR', ptBR, '1.5.0'],
  ] as const)('says each thing once in %s (case %#)', async (locale, messages, minVersion) => {
    const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
    const translate = createTranslator({ locale, messages })
    mocks.translate = (key, values) => translate(key as Parameters<typeof translate>[0], values)
    useVersionGateStore.getState().markUpgradeRequired(minVersion)
    render(<UpdateAvailableBanner />)
    await act(async () => {})

    const notice = screen.getByRole('status')
    const versionLabel = locale === 'en' ? `Version ${minVersion}` : `Versão ${minVersion}`
    expect(notice.textContent).toBe(
      messages.forceUpdate.banner + (minVersion ? versionLabel : '') +
      messages.versionUpdate.laterCta,
    )
    expect(screen.getByRole('button', { name: messages.forceUpdate.refresh })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: messages.forceUpdate.refresh }))
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it('reloads the page when the refresh CTA is clicked', async () => {
    useVersionGateStore.getState().markUpgradeRequired('1.5.0')
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'forceUpdate.refresh' }))
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    { locale: 'en', messages: en, reason: 'appUpdated' },
    { locale: 'pt-BR', messages: ptBR, reason: 'appUpdated' },
    { locale: 'en', messages: en, reason: 'accountChanged' },
    { locale: 'pt-BR', messages: ptBR, reason: 'accountChanged' },
  ] as const)('shows $reason guidance and one reload action in $locale', async ({ locale, messages, reason }) => {
    const { createTranslator } = await vi.importActual<typeof import('next-intl')>('next-intl')
    const translate = createTranslator({ locale, messages })
    mocks.translate = (key, values) => translate(key as Parameters<typeof translate>[0], values)
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    act(() => useVersionGateStore.getState().requireReload(reason))

    expect(screen.getByRole('status')).toHaveTextContent(messages.errors.api[reason])
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: messages.errors.api.reload }))
    expect(reloadMock).toHaveBeenCalledTimes(1)
  })

  it('hides when the dismiss button is clicked', async () => {
    useVersionGateStore.getState().markUpgradeRequired('1.5.0')
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'versionUpdate.laterCta' }))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('shows guidance again when a fresh 426 arrives after Later', async () => {
    useVersionGateStore.getState().markUpgradeRequired(null)
    render(<UpdateAvailableBanner />)
    await act(async () => {})
    const region = screen.getByRole('status')
    fireEvent.click(screen.getByRole('button', { name: 'versionUpdate.laterCta' }))
    expect(region).toBeEmptyDOMElement()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 426 })))
    await act(async () => {
      await expect(apiFetch('/api/habits')).rejects.toMatchObject({ status: 426 })
    })
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toHaveTextContent('forceUpdate.banner')
    expect(screen.getByRole('button', { name: 'forceUpdate.refresh' })).toBeEnabled()
  })

  it('protects the brand line and leaves reload guidance translatable', async () => {
    useVersionGateStore.getState().markUpgradeRequired('1.5.0')
    const { container } = render(<UpdateAvailableBanner />)
    await act(async () => {})
    expect(container.querySelector('[data-update-banner] p')).toHaveAttribute('translate', 'no')

    act(() => useVersionGateStore.getState().requireReload('accountChanged'))
    expect(container.querySelector('[data-update-banner] p')).not.toHaveAttribute('translate')
  })

  it('renders after apiFetch records a 426 response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 426,
      json: () => Promise.resolve({ minVersion: '1.5.0' }),
    }))

    await expect(apiFetch('/api/habits')).rejects.toMatchObject({ status: 426 })
    render(<UpdateAvailableBanner />)
    await act(async () => {})

    expect(screen.getByRole('status')).toHaveAttribute('data-update-banner')
  })
})
