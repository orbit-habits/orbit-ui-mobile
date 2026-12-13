import { afterEach, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { TurnstileBridge } from '@/app/turnstile-bridge/turnstile-bridge'
import TurnstileBridgePage from '@/app/turnstile-bridge/page'
import { neutralColors } from '@orbit/shared/theme'

const widget = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }))

vi.mock('@/components/auth/turnstile-widget', () => ({
  TurnstileWidget: (props: Record<string, unknown>) => {
    widget.props = props
    return null
  },
}))

afterEach(() => {
  delete window.ReactNativeWebView
  widget.props = null
})

it('posts widget state, tokens, failures and script stages through the native bridge', () => {
  const postMessage = vi.fn()
  window.ReactNativeWebView = { postMessage }
  const { container } = render(<TurnstileBridge siteKey="mobile-site-key" theme="light" language="pt-BR" />)
  expect(widget.props?.siteKey).toBe('mobile-site-key')
  expect(widget.props?.language).toBe('pt-BR')
  expect(widget.props?.theme).toBe('light')
  expect(widget.props?.resetKey).toBe(0)
  expect(widget.props?.quiet).toBe(true)
  expect(container.firstElementChild).toHaveStyle({ backgroundColor: neutralColors.light.bg, colorScheme: 'light' })
  expect(container.firstElementChild).toHaveStyle({ '--fg-2': neutralColors.light.fg2 })
  expect(container.firstElementChild).toHaveStyle({ alignItems: 'stretch' })

  const onStateChange = widget.props?.onStateChange as (state: string) => void
  const onToken = widget.props?.onToken as (token: string | null) => void
  const onFailure = widget.props?.onFailure as (failure: { kind: string; code?: string }) => void
  const onScriptStage = widget.props?.onScriptStage as (stage: string) => void
  const onTimeout = widget.props?.onTimeout as () => void
  onStateChange('expired')
  onToken(null)
  onToken('new-token')
  onFailure({ kind: 'challenge', code: '600010' })
  onFailure({ kind: 'script' })
  onFailure({ kind: 'unsupported' })
  onScriptStage('script_started')
  onScriptStage('script_loaded')
  onTimeout()
  expect(postMessage.mock.calls.map(([message]) => JSON.parse(message as string))).toEqual([
    { state: 'expired' },
    { token: null },
    { token: 'new-token' },
    { failure: { kind: 'challenge', code: '600010' } },
    { failure: { kind: 'script' } },
    { failure: { kind: 'unsupported' } },
    { stage: 'script_started' },
    { stage: 'script_loaded' },
    { timeout: true },
  ])
})

it('fills its native frame exactly so the bridge document never scrolls inside it', () => {
  const { container } = render(<TurnstileBridge siteKey="mobile-site-key" theme="dark" />)
  const frame = container.firstElementChild as HTMLElement
  expect(frame.style.height).toBe('100dvh')
  expect(frame.style.minHeight).toBe('')
  expect(frame.style.overflow).toBe('hidden')
})

it('renders the bridge only when a site key is supplied', async () => {
  expect(await TurnstileBridgePage({ searchParams: Promise.resolve({}) })).toBeNull()
  const page = await TurnstileBridgePage({ searchParams: Promise.resolve({ siteKey: 'site-key', theme: 'light' }) })
  expect(page?.props.siteKey).toBe('site-key')
  expect(page?.props.theme).toBe('light')
  const unknownTheme = await TurnstileBridgePage({ searchParams: Promise.resolve({ siteKey: 'site-key', theme: 'unknown' }) })
  expect(unknownTheme?.props.theme).toBe('dark')
  expect(unknownTheme?.props.language).toBeUndefined()
  const portuguese = await TurnstileBridgePage({ searchParams: Promise.resolve({ siteKey: 'site-key', language: 'pt-BR' }) })
  expect(portuguese?.props.language).toBe('pt-BR')
  const unsupported = await TurnstileBridgePage({ searchParams: Promise.resolve({ siteKey: 'site-key', language: 'fr' }) })
  expect(unsupported?.props.language).toBeUndefined()
})
