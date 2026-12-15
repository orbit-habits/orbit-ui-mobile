import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRoot } from 'react-dom/client'
import { addBreadcrumb, captureMessage } from '@sentry/nextjs'
import { TURNSTILE_CHALLENGE_HEIGHT, TURNSTILE_LOAD_DEADLINE_MS } from '@orbit/shared/hooks/turnstile-token-core'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import { TurnstileWidget } from '@/components/auth/turnstile-widget'

vi.mock('@sentry/nextjs', () => ({ addBreadcrumb: vi.fn(), captureMessage: vi.fn() }))
const appLocale = vi.hoisted(() => ({ value: 'en' }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => appLocale.value }))
const reducedMotion = vi.hoisted(() => ({ value: false }))
vi.mock('motion/react', async (importOriginal) => ({
  ...await importOriginal<typeof import('motion/react')>(),
  useReducedMotion: () => reducedMotion.value,
}))

afterEach(() => {
  delete (window as Window & { turnstile?: unknown }).turnstile
  document.documentElement.style.removeProperty('color-scheme')
  document.documentElement.style.removeProperty('font-size')
  appLocale.value = 'en'
  reducedMotion.value = false
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('renders the challenge in the language Orbit shows, not the browser language', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'widget-1')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
  appLocale.value = 'pt-BR'
  const { unmount } = render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1))
  expect(renderWidget.mock.calls[0]![1]).toMatchObject({ language: 'pt-br' })
  unmount()

  render(<TurnstileWidget siteKey="site-key" resetKey={0} language="en" onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(2))
  expect(renderWidget.mock.calls[1]![1]).toMatchObject({ language: 'en' })
})

it('clears failed and expired tokens and offers retry', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'widget-1')
  const reset = vi.fn()
  const remove = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove }
  const onToken = vi.fn()
  const { rerender } = render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={onToken} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1))

  const callbacks = renderWidget.mock.calls[0]![1] as {
    callback: (token: string) => void
    'error-callback': (code: string) => boolean
    'expired-callback': () => void
  }
  act(() => callbacks.callback('fresh-token'))
  expect(onToken).toHaveBeenLastCalledWith('fresh-token')

  rerender(<TurnstileWidget siteKey="site-key" resetKey={1} onToken={onToken} />)
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('auth.turnstileLoading'))
  expect(reset).toHaveBeenCalledWith('widget-1')

  act(() => callbacks['expired-callback']())
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(screen.getByRole('alert')).toHaveTextContent('auth.turnstileExpired')
  fireEvent.click(screen.getByRole('button', { name: 'auth.turnstileRetry' }))
  expect(reset).toHaveBeenCalledWith('widget-1')

  act(() => { callbacks['error-callback']('110200') })
  expect(screen.getByRole('alert')).toHaveTextContent('auth.turnstileFailed')
})

it('renders the challenge once when the form mounts the widget with a new reset key after the script loaded', async () => {
  const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false
  const renderWidget = vi.fn((..._args: unknown[]) => `widget-${renderWidget.mock.calls.length}`)
  const remove = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  onTestFinished(() => {
    root.unmount()
    host.remove()
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment
  })

  root.render(<TurnstileWidget key={1} siteKey="site-key" resetKey={1} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(renderWidget, 'the mount renders one challenge').toHaveBeenCalledOnce()
  expect(remove, 'the mount does not remove the challenge it rendered').not.toHaveBeenCalled()
})

it('keeps the active challenge when callbacks change and delivers to the latest callback', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'widget-1')
  const remove = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove }
  const firstToken = vi.fn()
  const nextToken = vi.fn()
  const firstState = vi.fn()
  const nextState = vi.fn()
  const { rerender } = render(
    <TurnstileWidget siteKey="site-key" resetKey={0} onToken={firstToken} onStateChange={firstState} />,
  )
  await waitFor(() => expect(renderWidget).toHaveBeenCalledTimes(1))
  const callbacks = renderWidget.mock.calls[0]![1] as { callback: (token: string) => void }

  rerender(
    <TurnstileWidget siteKey="site-key" resetKey={0} onToken={nextToken} onStateChange={nextState} />,
  )
  expect(remove).not.toHaveBeenCalled()
  expect(renderWidget).toHaveBeenCalledTimes(1)

  act(() => callbacks.callback('fresh-token'))
  expect(nextToken).toHaveBeenCalledWith('fresh-token')
  expect(nextState).toHaveBeenCalledWith('solved')
  expect(firstToken).not.toHaveBeenCalled()
  expect(firstState).not.toHaveBeenCalled()
})

it('keeps onboarding verification managed and reports failure without extra copy', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'onboarding-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(renderWidget.mock.calls[0]![1]).toMatchObject({ appearance: 'interaction-only' })
  expect(screen.queryByRole('status')).toBeNull()
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  act(() => { callbacks['error-callback']('110200') })
  expect(onStateChange).toHaveBeenCalledWith('failed')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText('auth.turnstileFailed')).toBeNull()
})

it('removes the invisible quiet widget from the form gap flow', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'layout-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const { container } = render(<form style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
    <input name="email" />
    <TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} />
    <button type="submit">Continue</button>
  </form>)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { callback: (token: string) => void }
  act(() => callbacks.callback('fresh-token'))
  const widget = container.querySelector('form')!.children[1]!
  expect(getComputedStyle(widget).position).toBe('absolute')
})

it('closes the slot and takes away the column gap when nothing shows, and opens it while something shows', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'slot-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />)
  const read = () => {
    const slot = screen.getByTestId('turnstile-slot')
    return { rows: slot.style.gridTemplateRows, marginBlockStart: slot.style.marginBlockStart, minHeight: slot.style.minHeight, height: slot.style.height, challenge: getComputedStyle(screen.getByTestId('turnstile-challenge')).height }
  }
  const open = { rows: '1fr', marginBlockStart: '0px', minHeight: '', height: '', challenge: '0px' }
  const closed = { ...open, rows: '0fr', marginBlockStart: '-24px' }
  expect(read(), 'idle').toEqual(closed)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(screen.getByTestId('turnstile-challenge')).toContainElement(renderWidget.mock.calls[0]![0] as HTMLElement)
  const callbacks = renderWidget.mock.calls[0]![1] as ChallengeCallbacks
  expect(read(), 'loading shows the wait skeleton').toEqual(open)
  expect(document.querySelector('[data-turnstile-wait]')!.className).not.toContain('sr-only')
  act(() => callbacks['before-interactive-callback']())
  expect(read(), 'interactive shows the challenge').toEqual({ ...open, challenge: `${TURNSTILE_CHALLENGE_HEIGHT}px` })
  act(() => callbacks['after-interactive-callback']())
  expect(read(), 'loading after the tap').toEqual(open)
  act(() => callbacks.callback('fresh-token'))
  expect(read(), 'solved with no space and no gap').toEqual(closed)
  expect(document.querySelector('[data-turnstile-wait]'), 'no skeleton in the flow after the pass').toBeNull()
  act(() => callbacks['expired-callback']())
  expect(read(), 'expired shows the message with Retry').toEqual(open)
  expect(screen.getByRole('button', { name: 'auth.turnstileRetry' })).toBeInTheDocument()
  act(() => { callbacks['error-callback']('110200') })
  expect(read(), 'failed shows the message with Retry').toEqual(open)
})

it('animates the slot between 0fr and 1fr with the shared base timing and settles on transition end', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'slot-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />)
  const slot = screen.getByTestId('turnstile-slot')
  const body = screen.getByTestId('turnstile-slot-body')
  const state = () => ({ rows: slot.style.gridTemplateRows, margin: slot.style.marginBlockStart, minHeight: body.style.minHeight, overflow: body.parentElement!.style.overflow })
  const timing = `${motionDurations.base}ms cubic-bezier(${motionEasings.standard.join(', ')})`
  expect(state()).toEqual({ rows: '0fr', margin: '-24px', minHeight: '', overflow: 'hidden' })
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(slot.style.transition).toBe(`grid-template-rows ${timing}, margin-block-start ${timing}`)
  expect(state()).toEqual({ rows: '1fr', margin: '0px', minHeight: `${TURNSTILE_CHALLENGE_HEIGHT}px`, overflow: 'hidden' })
  fireEvent.transitionEnd(slot)
  expect(state()).toEqual({ rows: '1fr', margin: '0px', minHeight: `${TURNSTILE_CHALLENGE_HEIGHT}px`, overflow: '' })
  act(() => (renderWidget.mock.calls[0]![1] as ChallengeCallbacks).callback('fresh-token'))
  expect(state()).toEqual({ rows: '0fr', margin: '-24px', minHeight: `${TURNSTILE_CHALLENGE_HEIGHT}px`, overflow: 'hidden' })
  fireEvent.transitionEnd(slot)
  expect(state()).toEqual({ rows: '0fr', margin: '-24px', minHeight: '', overflow: 'hidden' })
})

it('sets the open and closed slot values at once when reduced motion is on', async () => {
  reducedMotion.value = true
  const renderWidget = vi.fn((..._args: unknown[]) => 'slot-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />)
  const slot = screen.getByTestId('turnstile-slot')
  const body = screen.getByTestId('turnstile-slot-body')
  const state = () => ({ transition: slot.style.transition, rows: slot.style.gridTemplateRows, margin: slot.style.marginBlockStart, minHeight: body.style.minHeight, overflow: body.parentElement!.style.overflow })
  expect(state()).toEqual({ transition: 'none', rows: '0fr', margin: '-24px', minHeight: '', overflow: 'hidden' })
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(state()).toEqual({ transition: 'none', rows: '1fr', margin: '0px', minHeight: `${TURNSTILE_CHALLENGE_HEIGHT}px`, overflow: '' })
  act(() => (renderWidget.mock.calls[0]![1] as ChallengeCallbacks).callback('fresh-token'))
  expect(state()).toEqual({ transition: 'none', rows: '0fr', margin: '-24px', minHeight: '', overflow: 'hidden' })
})

it('keeps the failed message row inside the slot with no fixed height, no clip and no minimum on the slot, including at font scale 2 after the animation ends', async () => {
  document.documentElement.style.fontSize = '200%'
  const renderWidget = vi.fn((..._args: unknown[]) => 'slot-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  act(() => { (renderWidget.mock.calls[0]![1] as ChallengeCallbacks)['error-callback']('110200') })
  const slot = screen.getByTestId('turnstile-slot')
  fireEvent.transitionEnd(slot)
  const alert = screen.getByRole('alert')
  for (let node: HTMLElement | null = alert; node && slot.contains(node); node = node.parentElement) {
    expect({ height: node.style.height, maxHeight: node.style.maxHeight, overflow: node.style.overflow, overflowY: node.style.overflowY }).toEqual({ height: '', maxHeight: '', overflow: '', overflowY: '' })
  }
  expect({ minHeight: slot.style.minHeight, rows: slot.style.gridTemplateRows, bodyMin: screen.getByTestId('turnstile-slot-body').style.minHeight, inside: slot.contains(alert) })
    .toEqual({ minHeight: '', rows: '1fr', bodyMin: `${TURNSTILE_CHALLENGE_HEIGHT}px`, inside: true })
  expect(alert.className).not.toContain('sr-only')
})

it('keeps focus on the active field when the slot opens and closes', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'slot-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const onBlur = vi.fn()
  render(<form><input aria-label="Email" onBlur={onBlur} /><TurnstileWidget siteKey="site-key" resetKey={0} stackGap={24} onToken={vi.fn()} /></form>)
  const field = screen.getByLabelText('Email')
  field.focus()
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const slot = screen.getByTestId('turnstile-slot')
  const callbacks = renderWidget.mock.calls[0]![1] as ChallengeCallbacks
  fireEvent.transitionEnd(slot)
  for (const step of [() => callbacks['before-interactive-callback'](), () => callbacks.callback('fresh-token'), () => { callbacks['error-callback']('110200') }]) {
    act(step)
    expect(document.activeElement).toBe(field)
    fireEvent.transitionEnd(slot)
    expect(document.activeElement).toBe(field)
  }
  expect(onBlur).not.toHaveBeenCalled()
})

it('restores visible challenge space and collapses it again', async () => {
  let resize = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect = disconnect
  })
  const renderWidget = vi.fn((..._args: unknown[]) => 'resizing-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const { container, unmount } = render(<TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const challenge = renderWidget.mock.calls[0]![0] as HTMLElement
  let height = 65
  vi.spyOn(challenge, 'getBoundingClientRect').mockImplementation(() => ({ height }) as DOMRect)
  act(() => resize())
  expect(getComputedStyle(container.firstElementChild!).position).toBe('static')
  height = 0
  act(() => resize())
  expect(getComputedStyle(container.firstElementChild!).position).toBe('absolute')
  unmount()
  expect(disconnect).toHaveBeenCalledOnce()
})

it.each([false, true])('renders a full-width challenge that only shows when interaction is needed, quiet %s', async (quiet) => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'options-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} quiet={quiet} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(renderWidget.mock.calls[0]![1]).toMatchObject({ size: 'flexible', appearance: 'interaction-only' })
})

it.each(['light', 'dark'] as const)('follows the %s theme the page rendered when the caller omits theme', async (pageTheme) => {
  document.documentElement.style.setProperty('color-scheme', pageTheme)
  const renderWidget = vi.fn((..._args: unknown[]) => 'theme-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(renderWidget.mock.calls[0]![1]).toMatchObject({ theme: pageTheme })
})

it('keeps the explicit theme of the caller over the page theme', async () => {
  document.documentElement.style.setProperty('color-scheme', 'light')
  const renderWidget = vi.fn((..._args: unknown[]) => 'explicit-theme-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} theme="dark" onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(renderWidget.mock.calls[0]![1]).toMatchObject({ theme: 'dark' })
})

it('hides the quiet challenge after it passes and shows it again when it needs a new pass', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'success-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const challenge = renderWidget.mock.calls[0]![0] as HTMLElement
  const callbacks = renderWidget.mock.calls[0]![1] as {
    callback: (token: string) => void
    'expired-callback': () => void
  }
  expect(getComputedStyle(challenge).display).not.toBe('none')
  act(() => callbacks.callback('fresh-token'))
  expect(getComputedStyle(challenge).display).toBe('none')
  act(() => callbacks['expired-callback']())
  expect(getComputedStyle(challenge).display).not.toBe('none')
})

it('shows the loading sentence only while no challenge waits for the person', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'interactive-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  expect(screen.getByRole('status')).toHaveTextContent('auth.turnstileLoading')
  const callbacks = renderWidget.mock.calls[0]![1] as {
    'before-interactive-callback': () => void
    'after-interactive-callback': () => void
  }
  act(() => callbacks['before-interactive-callback']())
  expect(screen.getByRole('status')).toHaveTextContent('')
  act(() => callbacks['after-interactive-callback']())
  expect(screen.getByRole('status')).toHaveTextContent('auth.turnstileLoading')
})

it('keeps checking while the widget runs a failed challenge again and reports the failure after two more runs fail', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'retried-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onToken = vi.fn()
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={onToken} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as {
    'error-callback': (code: string) => boolean
    'before-interactive-callback': () => void
  }

  act(() => { expect(callbacks['error-callback']('600010')).toBe(true) })
  expect(onStateChange).toHaveBeenLastCalledWith('loading')
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(screen.getByRole('status')).toHaveTextContent('auth.turnstileLoading')
  expect(screen.queryByRole('button', { name: 'auth.turnstileRetry' })).toBeNull()

  act(() => callbacks['before-interactive-callback']())
  expect(onStateChange).toHaveBeenLastCalledWith('interactive')
  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('loading')

  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  expect(screen.getByRole('alert')).toHaveTextContent('auth.turnstileFailed')
  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')

  fireEvent.click(screen.getByRole('button', { name: 'auth.turnstileRetry' }))
  expect(reset).toHaveBeenCalledWith('retried-widget')
  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('loading')
  expect(renderWidget.mock.calls[0]![1]).toMatchObject({ retry: 'never' })
})

it('runs a challenge frame that failed to load again itself, because Turnstile reports 200500 without a retry', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'frame-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })

  for (const run of [1, 2]) {
    act(() => { callbacks['error-callback']('200500') })
    expect(onStateChange).toHaveBeenLastCalledWith('loading')
    act(() => { vi.advanceTimersByTime(1999) })
    expect(reset).toHaveBeenCalledTimes(run - 1)
    act(() => { vi.advanceTimersByTime(1) })
    expect(reset).toHaveBeenLastCalledWith('frame-widget')
    expect(reset).toHaveBeenCalledTimes(run)
  }

  act(() => { callbacks['error-callback']('200500') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  expect(screen.getByRole('alert')).toHaveTextContent('auth.turnstileFailed')
  act(() => { vi.runAllTimers() })
  expect(reset).toHaveBeenCalledTimes(2)

  fireEvent.click(screen.getByRole('button', { name: 'auth.turnstileRetry' }))
  expect(reset).toHaveBeenCalledTimes(3)
  act(() => { callbacks['error-callback']('200500') })
  expect(onStateChange).toHaveBeenLastCalledWith('loading')
  act(() => { vi.advanceTimersByTime(2000) })
  expect(reset).toHaveBeenCalledTimes(4)
})

it.each(['200100', '110200'])('reports at once the failure %s that Cloudflare marks as not retried', async (code) => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'final-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  act(() => { callbacks['error-callback'](code) })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  expect(screen.getByRole('alert')).toHaveTextContent('auth.turnstileFailed')
})

it('runs nothing more after the last allowed run fails before the wait for it ends', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'limit-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })

  act(() => { callbacks['error-callback']('600010') })
  act(() => { vi.advanceTimersByTime(2000) })
  act(() => { callbacks['error-callback']('600010') })
  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  act(() => { vi.runAllTimers() })
  expect(reset).toHaveBeenCalledTimes(1)
})

it('runs nothing more after a failure that Cloudflare marks as not retried follows a retried failure', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'final-after-retry-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })

  act(() => { callbacks['error-callback']('600010') })
  act(() => { callbacks['error-callback']('200100') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  act(() => { vi.runAllTimers() })
  expect(reset).not.toHaveBeenCalled()
})

it('gives a failure after a pass two automatic runs again', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'passed-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onStateChange = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} onStateChange={onStateChange} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as {
    callback: (token: string) => void
    'error-callback': (code: string) => boolean
  }
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })

  for (const run of [1, 2, 3, 4]) {
    if (run === 3) act(() => callbacks.callback('fresh-token'))
    act(() => { callbacks['error-callback']('600010') })
    expect(onStateChange).toHaveBeenLastCalledWith('loading')
    act(() => { vi.advanceTimersByTime(2000) })
    expect(reset).toHaveBeenCalledTimes(run)
  }
  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
})

it('stops a waiting automatic run and gives two runs again when the form asks for a new challenge', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'reset-key-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onToken = vi.fn()
  const onStateChange = vi.fn()
  const { rerender } = render(
    <TurnstileWidget siteKey="site-key" resetKey={0} onToken={onToken} onStateChange={onStateChange} />,
  )
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })

  act(() => { callbacks['error-callback']('600010') })
  rerender(<TurnstileWidget siteKey="site-key" resetKey={1} onToken={onToken} onStateChange={onStateChange} />)
  expect(reset).toHaveBeenCalledTimes(1)
  act(() => { vi.advanceTimersByTime(2000) })
  expect(reset).toHaveBeenCalledTimes(1)

  for (const run of [2, 3]) {
    act(() => { callbacks['error-callback']('600010') })
    expect(onStateChange).toHaveBeenLastCalledWith('loading')
    act(() => { vi.advanceTimersByTime(2000) })
    expect(reset).toHaveBeenCalledTimes(run)
  }
  act(() => { callbacks['error-callback']('600010') })
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
})

it('draws the wait as a skeleton in the box of the check, with its sentence kept, and never as text alone', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'waiting-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const { container } = render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('auth.turnstileLoading'))
  const wait = container.querySelector<HTMLElement>('[data-turnstile-wait]')!
  expect(wait.style.height).toBe(`${TURNSTILE_CHALLENGE_HEIGHT}px`)
  expect(wait.querySelector('[data-slot="skeleton-face"] [data-variant="fill"]')).not.toBeNull()
  expect(wait).toContainElement(screen.getByRole('status'))
  expect(container.querySelector('.animate-spin')).toBeNull()

  const callbacks = renderWidget.mock.calls[0]![1] as ChallengeCallbacks
  act(() => callbacks['before-interactive-callback']())
  expect(container.querySelector('[data-turnstile-wait]'), 'the challenge takes the box, so the wait leaves it').toBeNull()
  expect(screen.getByRole('status')).toHaveTextContent('')
  act(() => callbacks['after-interactive-callback']())
  expect(container.querySelector('[data-turnstile-wait] [data-slot="skeleton-face"]'), 'the run after the tap waits in the same skeleton').not.toBeNull()

  act(() => callbacks.callback('fresh-token'))
  expect(container.querySelector('[data-slot="skeleton-face"]')).toBeNull()
})

function reportedFailures() {
  return vi.mocked(captureMessage).mock.calls.map(([message, context]) => {
    const { tags, fingerprint } = context as { tags: Record<string, unknown>; fingerprint: string[] }
    return { message, ...tags, fingerprint }
  })
}

it('sends one Sentry event for each different challenge failure of a load on web sign-in, and again after Retry', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderWidget = vi.fn((..._args: unknown[]) => 'reported-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  const challenge = (code: string) => ({ message: 'turnstile_load_failed', operation: 'turnstile_load', kind: 'challenge', host: 'challenges.cloudflare.com',
    status_code: null, code, fingerprint: ['turnstile_load_failed', 'challenge', code] })

  act(() => { callbacks['error-callback']('600010') })
  act(() => { callbacks['error-callback']('600010') })
  expect(reportedFailures(), 'a failure that the widget runs again waits for the final result').toEqual([])
  act(() => { callbacks['error-callback']('110200') })
  expect(reportedFailures()).toEqual([challenge('600010'), challenge('110200')])
  expect(JSON.stringify(vi.mocked(captureMessage).mock.calls)).not.toContain('site-key')

  fireEvent.click(screen.getByRole('button', { name: 'auth.turnstileRetry' }))
  act(() => { callbacks['error-callback']('110200') })
  expect(reportedFailures()).toEqual([challenge('600010'), challenge('110200'), challenge('110200')])
})

it.each(['300010', '600010'])('sends no Sentry event for a %s challenge failure that the next run passes, and one event for a failure that every run repeats', async (code) => {
  vi.mocked(captureMessage).mockClear()
  const renderWidget = vi.fn((..._args: unknown[]) => 'passed-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as ChallengeCallbacks

  act(() => { callbacks['error-callback'](code) })
  act(() => callbacks.callback('passed-token'))
  expect(reportedFailures()).toEqual([])

  for (let run = 0; run < 3; run += 1) act(() => { callbacks['error-callback'](code) })
  expect(reportedFailures()).toEqual([{ message: 'turnstile_load_failed', operation: 'turnstile_load', kind: 'challenge', host: 'challenges.cloudflare.com',
    status_code: null, code, fingerprint: ['turnstile_load_failed', 'challenge', code] }])
})

it('sends the held challenge failures when the widget unmounts or the form asks for a new challenge before the check ends', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderWidget = vi.fn((..._args: unknown[]) => 'unmounted-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const view = render(<TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const first = renderWidget.mock.calls[0]![1] as ChallengeCallbacks
  act(() => { first['error-callback']('300010') })
  expect(reportedFailures()).toEqual([])
  view.rerender(<TurnstileWidget siteKey="site-key" resetKey={1} quiet onToken={vi.fn()} />)
  expect(reportedFailures().map((event) => event.fingerprint[2]), 'a new challenge ends the load').toEqual(['300010'])

  act(() => { first['error-callback']('600010') })
  view.unmount()
  expect(reportedFailures().map((event) => event.fingerprint[2])).toEqual(['300010', '600010'])
})

it('gives each failure to the caller in place of Sentry when the caller reports it, as the native bridge does', async () => {
  vi.mocked(captureMessage).mockClear()
  const renderWidget = vi.fn((..._args: unknown[]) => 'bridge-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  const onFailure = vi.fn()
  render(<TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} onFailure={onFailure} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const callbacks = renderWidget.mock.calls[0]![1] as { 'error-callback': (code: string) => boolean }
  act(() => { callbacks['error-callback']('600010') })
  act(() => { callbacks['error-callback']('600010') })
  act(() => { callbacks['error-callback']('110200') })
  expect(onFailure.mock.calls, 'the caller holds the failures, so each one reaches it at once').toEqual([
    [{ kind: 'challenge', code: '600010' }], [{ kind: 'challenge', code: '600010' }], [{ kind: 'challenge', code: '110200' }]])
  expect(captureMessage).not.toHaveBeenCalled()
})

it('keeps the clipped Cloudflare frame out of the tab order and the accessibility tree in every state but the challenge, and hides the passed frame', async () => {
  const renderWidget = vi.fn((..._args: unknown[]) => 'inert-widget')
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() }
  render(<TurnstileWidget siteKey="site-key" resetKey={0} onToken={vi.fn()} />)
  await waitFor(() => expect(renderWidget).toHaveBeenCalledOnce())
  const container = renderWidget.mock.calls[0]![0] as HTMLElement
  const callbacks = renderWidget.mock.calls[0]![1] as ChallengeCallbacks
  const read = () => {
    const frame = screen.getByTestId('turnstile-challenge')
    return { inert: frame.hasAttribute('inert'), ariaHidden: frame.getAttribute('aria-hidden'), display: getComputedStyle(container).display }
  }
  const hidden = { inert: true, ariaHidden: 'true', display: 'block' }

  expect(read(), 'loading').toEqual(hidden)
  act(() => callbacks['before-interactive-callback']())
  expect(read(), 'interactive').toEqual({ inert: false, ariaHidden: null, display: 'block' })
  act(() => callbacks['after-interactive-callback']())
  expect(read(), 'loading after the tap').toEqual(hidden)
  act(() => callbacks.callback('fresh-token'))
  expect(read(), 'solved').toEqual({ ...hidden, display: 'none' })
  act(() => callbacks['expired-callback']())
  expect(read(), 'expired').toEqual(hidden)
  act(() => { callbacks['error-callback']('110200') })
  expect(read(), 'failed').toEqual(hidden)
})

type ChallengeCallbacks = {
  callback: (token: string) => void
  'error-callback': (code: string) => boolean
  'expired-callback': () => void
  'before-interactive-callback': () => void
  'after-interactive-callback': () => void
  'timeout-callback': () => void
  'unsupported-callback': () => void
}

async function renderWithFakeClock(quietBridge = false) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  onTestFinished(() => { vi.useRealTimers() })
  vi.mocked(captureMessage).mockClear()
  const renderWidget = vi.fn((..._args: unknown[]) => 'timed-widget')
  const reset = vi.fn()
  ;(window as Window & { turnstile?: unknown }).turnstile = { render: renderWidget, reset, remove: vi.fn() }
  const onToken = vi.fn()
  const onStateChange = vi.fn()
  const onFailure = vi.fn()
  const onTimeout = vi.fn()
  const { rerender } = render(quietBridge
    ? <TurnstileWidget siteKey="site-key" resetKey={0} quiet onToken={onToken} onStateChange={onStateChange} onFailure={onFailure} onTimeout={onTimeout} />
    : <TurnstileWidget siteKey="site-key" resetKey={0} onToken={onToken} onStateChange={onStateChange} />)
  await act(async () => { await Promise.resolve() })
  expect(renderWidget, 'the loaded script renders the challenge').toHaveBeenCalledOnce()
  return { callbacks: renderWidget.mock.calls[0]![1] as ChallengeCallbacks, reset, onToken, onStateChange, onFailure, onTimeout, rerender }
}

function shownSentences() {
  return { status: screen.getByRole('status').textContent, alert: screen.getByRole('alert').textContent }
}

function advance(milliseconds: number) {
  act(() => { vi.advanceTimersByTime(milliseconds) })
}

const loadingSentence = { status: 'auth.turnstileLoading', alert: '' }
const failedSentence = { status: '', alert: 'auth.turnstileFailed' }
const deadlineEvent = () => ({ message: 'turnstile_load_failed', operation: 'turnstile_load', kind: 'run_deadline', host: 'challenges.cloudflare.com',
  status_code: null, code: null, fingerprint: ['turnstile_load_failed', 'run_deadline', ''] })

it('gives the check 60 s after the tap of the person, then shows the failure and Retry when Cloudflare gives no callback', async () => {
  const { callbacks, onToken, onStateChange } = await renderWithFakeClock()
  act(() => callbacks['before-interactive-callback']())
  advance(3 * TURNSTILE_LOAD_DEADLINE_MS)
  expect(shownSentences(), 'a challenge that waits for the person has no deadline').toEqual({ status: '', alert: '' })

  act(() => callbacks['after-interactive-callback']())
  advance(TURNSTILE_LOAD_DEADLINE_MS - 1)
  expect(shownSentences()).toEqual(loadingSentence)
  expect(screen.queryByRole('button', { name: 'auth.turnstileRetry' })).toBeNull()
  advance(1)
  expect(shownSentences()).toEqual(failedSentence)
  expect(screen.getByRole('button', { name: 'auth.turnstileRetry' })).toBeInTheDocument()
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(reportedFailures()).toEqual([deadlineEvent()])
  expect(JSON.stringify(vi.mocked(captureMessage).mock.calls)).not.toContain('site-key')
})

it('keeps a check that runs its challenge again: each automatic run starts the 60 s again, and a run that then gives no callback fails 60 s later', async () => {
  const { callbacks, reset } = await renderWithFakeClock()
  const firstRunMs = 38_000
  advance(firstRunMs)
  act(() => { expect(callbacks['error-callback']('300010')).toBe(true) })
  advance(TURNSTILE_LOAD_DEADLINE_MS - firstRunMs)
  expect(shownSentences(), 'at 60 s after the mount the second run still has time').toEqual(loadingSentence)
  expect(reset, 'the second run started 2 s after the error').toHaveBeenCalledTimes(1)

  advance(firstRunMs - 1)
  expect(shownSentences(), 'the second run has 60 s from the error of the first run').toEqual(loadingSentence)
  advance(1)
  expect(shownSentences(), 'a second run that gives no callback for 60 s fails').toEqual(failedSentence)
  expect(screen.getByRole('button', { name: 'auth.turnstileRetry' })).toBeInTheDocument()
  expect(reportedFailures()).toMatchObject([{ kind: 'challenge', code: '300010' }, { kind: 'run_deadline', code: null }])
})

it('shows the failure 60 s after the script loaded when the first run gives no callback, and Retry starts a new 60 s', async () => {
  const { reset, onStateChange } = await renderWithFakeClock()
  advance(TURNSTILE_LOAD_DEADLINE_MS - 1)
  expect(shownSentences()).toEqual(loadingSentence)
  advance(1)
  expect(shownSentences()).toEqual(failedSentence)
  expect(reportedFailures()).toEqual([deadlineEvent()])

  fireEvent.click(screen.getByRole('button', { name: 'auth.turnstileRetry' }))
  expect(reset).toHaveBeenCalledWith('timed-widget')
  expect(shownSentences()).toEqual(loadingSentence)
  advance(TURNSTILE_LOAD_DEADLINE_MS - 1)
  expect(shownSentences(), 'the run after Retry has the full deadline').toEqual(loadingSentence)
  advance(1)
  expect(shownSentences(), 'Retry starts a new deadline').toEqual(failedSentence)
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  expect(reportedFailures(), 'Retry starts a new load, so the deadline is one event again').toEqual([deadlineEvent(), deadlineEvent()])
})

it('starts the 60 s of a run again when the form asks for a new challenge', async () => {
  const { reset, onToken, onStateChange, rerender } = await renderWithFakeClock()
  advance(TURNSTILE_LOAD_DEADLINE_MS - 1)
  expect(shownSentences()).toEqual(loadingSentence)
  await act(async () => { rerender(<TurnstileWidget siteKey="site-key" resetKey={1} onToken={onToken} onStateChange={onStateChange} />) })
  expect(reset, 'the new reset key runs the challenge again').toHaveBeenCalledWith('timed-widget')
  advance(1)
  expect(shownSentences(), 'the run of the new challenge does not keep the time of the old run').toEqual(loadingSentence)
  advance(TURNSTILE_LOAD_DEADLINE_MS - 2)
  expect(shownSentences()).toEqual(loadingSentence)
  advance(1)
  expect(shownSentences(), 'the run of the new challenge fails 60 s after the new reset key').toEqual(failedSentence)
  expect(reportedFailures()).toEqual([deadlineEvent()])
})

it('sends the script load deadline and the run deadline as two kinds, so Sentry groups them apart', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  onTestFinished(() => { vi.useRealTimers() })
  vi.mocked(captureMessage).mockClear()
  delete (window as Window & { turnstile?: unknown }).turnstile
  vi.resetModules()
  const { TurnstileWidget: FreshWidget } = await import('@/components/auth/turnstile-widget')
  const onFailure = vi.fn()
  const view = render(<FreshWidget siteKey="site-key" resetKey={0} quiet onToken={vi.fn()} onFailure={onFailure} />)
  advance(TURNSTILE_LOAD_DEADLINE_MS)
  expect(onFailure.mock.calls, 'the bridge gets the script load deadline as its own kind').toEqual([[{ kind: 'script_deadline' }]])
  view.unmount()

  await renderWithFakeClock()
  advance(TURNSTILE_LOAD_DEADLINE_MS)
  expect(reportedFailures()).toEqual([deadlineEvent()])
})

it('ends the deadline when the check passes after the tap', async () => {
  const { callbacks, onStateChange } = await renderWithFakeClock()
  act(() => callbacks['before-interactive-callback']())
  act(() => callbacks['after-interactive-callback']())
  advance(TURNSTILE_LOAD_DEADLINE_MS - 1)
  act(() => callbacks.callback('fresh-token'))
  advance(3 * TURNSTILE_LOAD_DEADLINE_MS)
  expect(shownSentences()).toEqual({ status: '', alert: '' })
  expect(onStateChange).toHaveBeenLastCalledWith('solved')
  expect(captureMessage).not.toHaveBeenCalled()
})

it('starts no deadline in the quiet widget, because the app and onboarding own that time', async () => {
  const { callbacks, onStateChange, onFailure } = await renderWithFakeClock(true)
  advance(3 * TURNSTILE_LOAD_DEADLINE_MS)
  act(() => callbacks['before-interactive-callback']())
  act(() => callbacks['after-interactive-callback']())
  advance(3 * TURNSTILE_LOAD_DEADLINE_MS)
  expect(onStateChange.mock.calls.map(([state]) => state)).toEqual(['interactive', 'loading'])
  expect(onFailure).not.toHaveBeenCalled()
  expect(captureMessage).not.toHaveBeenCalled()
})

it('wires every documented render callback of the widget, including unsupported-callback and timeout-callback', async () => {
  const { callbacks } = await renderWithFakeClock()
  const names = [
    'after-interactive-callback', 'before-interactive-callback', 'callback',
    'error-callback', 'expired-callback', 'timeout-callback', 'unsupported-callback',
  ] as const
  expect(Object.keys(callbacks).filter((key) => key === 'callback' || key.endsWith('-callback')).sort((left, right) => left.localeCompare(right))).toEqual([...names])
  for (const name of names) expect(typeof callbacks[name], name).toBe('function')
})

it('fails at once on unsupported-callback with one unsupported Sentry event and no 60 s wait, and forwards the kind to a bridge caller', async () => {
  const { callbacks, onToken, onStateChange } = await renderWithFakeClock()
  act(() => callbacks['unsupported-callback']())
  expect(shownSentences()).toEqual(failedSentence)
  expect(screen.getByRole('button', { name: 'auth.turnstileRetry' })).toBeInTheDocument()
  expect(onStateChange).toHaveBeenLastCalledWith('failed')
  expect(onToken).toHaveBeenLastCalledWith(null)
  expect(reportedFailures()).toEqual([{
    message: 'turnstile_load_failed', operation: 'turnstile_load', kind: 'unsupported', host: 'challenges.cloudflare.com',
    status_code: null, code: null, fingerprint: ['turnstile_load_failed', 'unsupported', ''],
  }])
  expect(JSON.stringify(vi.mocked(captureMessage).mock.calls)).not.toContain('site-key')
  advance(3 * TURNSTILE_LOAD_DEADLINE_MS)
  expect(reportedFailures()).toHaveLength(1)

  const bridge = await renderWithFakeClock(true)
  act(() => bridge.callbacks['unsupported-callback']())
  expect(bridge.onFailure.mock.calls).toEqual([[{ kind: 'unsupported' }]])
  expect(bridge.onStateChange).toHaveBeenLastCalledWith('failed')
  expect(bridge.onToken).toHaveBeenLastCalledWith(null)
  expect(captureMessage).not.toHaveBeenCalled()
})

it('leaves only a breadcrumb on timeout-callback with no event, no state change and no deadline extension, and forwards timeout to a bridge caller', async () => {
  vi.mocked(addBreadcrumb).mockClear()
  const { callbacks, onStateChange } = await renderWithFakeClock()
  advance(20_000)
  act(() => callbacks['timeout-callback']())
  expect(vi.mocked(addBreadcrumb).mock.calls.map(([breadcrumb]) => breadcrumb)).toEqual([{
    category: 'auth.turnstile', level: 'info', message: 'Human check challenge timeout', data: { host: 'challenges.cloudflare.com' },
  }])
  expect(JSON.stringify(vi.mocked(addBreadcrumb).mock.calls)).not.toContain('site-key')
  expect(captureMessage).not.toHaveBeenCalled()
  expect(onStateChange).not.toHaveBeenCalled()
  expect(shownSentences()).toEqual(loadingSentence)
  advance(TURNSTILE_LOAD_DEADLINE_MS - 20_000 - 1)
  expect(shownSentences()).toEqual(loadingSentence)
  advance(1)
  expect(shownSentences(), 'timeout-callback does not extend the running 60 s deadline').toEqual(failedSentence)
  expect(reportedFailures()).toEqual([deadlineEvent()])

  vi.mocked(addBreadcrumb).mockClear()
  const bridge = await renderWithFakeClock(true)
  act(() => bridge.callbacks['before-interactive-callback']())
  act(() => bridge.callbacks['timeout-callback']())
  expect(bridge.onTimeout).toHaveBeenCalledOnce()
  expect(addBreadcrumb).not.toHaveBeenCalled()
  expect(bridge.onFailure).not.toHaveBeenCalled()
  advance(3 * TURNSTILE_LOAD_DEADLINE_MS)
  expect(bridge.onStateChange.mock.calls.map(([state]) => state)).toEqual(['interactive'])
})
