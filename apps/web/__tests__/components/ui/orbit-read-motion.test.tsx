import { act, fireEvent, render, screen } from '@testing-library/react'
import { Profiler } from 'react'
import { setOrbitMotionEnabled } from '@orbit/shared/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PillButton } from '@/components/ui/pill-button'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { ProactiveAction } from '@/components/chat/proactive-action'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/hooks/use-proactive-action', () => ({ useProactiveAction: () => ({ reason: null, waiting: true, allowance: 10, act: vi.fn(), aiMessagesPeriod: 'day' }) }))

function setReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

async function settled(change: () => void) {
  await act(async () => {
    change()
    await vi.advanceTimersByTimeAsync(0)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  setReducedMotion(false)
})

afterEach(() => {
  setOrbitMotionEnabled(undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the reading small Orbit on web', () => {
  it('renders a reading small Orbit 0 times in a second of animation frames at 120 Hz, and still moves the moon', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 8))
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => window.clearTimeout(handle))
    const renders = vi.fn()
    const { container, unmount } = render(<Profiler id="read" onRender={renders}><OrbitMascot size={16} reading /></Profiler>)
    const moon = () => container.querySelector('[data-part="moon"]')?.getAttribute('transform')
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-loop', 'running')
    const rest = moon()
    renders.mockClear()
    for (let frame = 0; frame < 125; frame += 1) act(() => { vi.advanceTimersByTime(8) })
    expect(renders).not.toHaveBeenCalled()
    expect(moon()).not.toBe(rest)
    unmount()
  })
})

describe('a pill that starts an Orbit read on web', () => {
  it('draws the skeleton light by default and no light when its Orbit carries the busy motion', () => {
    const { rerender } = render(<PillButton variant="ghost" size="sm" loading leadingIcon={<OrbitMascot size={16} />}>Plan</PillButton>)
    const button = screen.getByRole('button', { name: 'Plan' })
    expect(button.querySelector('[data-slot="skeleton-face"]')).not.toBeNull()
    rerender(<PillButton variant="ghost" size="sm" loading loadingFace="icon" leadingIcon={<OrbitMascot size={16} reading />}>Plan</PillButton>)
    expect(button.querySelector('[data-slot="skeleton-face"]')).toBeNull()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button.className).not.toContain('disabled:opacity-40')
    expect(button.querySelector('svg')).toHaveAttribute('data-orbit-loop', 'running')
  })
})

describe('a pill whose Orbit cannot move on web', () => {
  it.each([
    ['under reduced motion', () => setReducedMotion(true)],
    ['when Orbit em movimento is off', () => setOrbitMotionEnabled(false)],
  ])('keeps the still skeleton face for loadingFace icon %s', (_condition, stopMotion) => {
    stopMotion()
    render(<PillButton variant="ghost" size="sm" loading loadingFace="icon" leadingIcon={<OrbitMascot size={16} reading />}>Plan</PillButton>)
    const button = screen.getByRole('button', { name: 'Plan' })
    expect(button.querySelector('[data-slot="skeleton-face"]')).not.toBeNull()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button.querySelector('svg')).toHaveAttribute('data-orbit-loop', 'still')
  })
})

describe('the waiting proactive action on web', () => {
  it.each([
    ['while the Orbit may move', () => {}],
    ['under reduced motion', () => setReducedMotion(true)],
    ['when Orbit em movimento is off', () => setOrbitMotionEnabled(false)],
  ])('shows its wait as a skeleton face behind the label, with no dim and no Orbit, %s', (_condition, setup) => {
    setup()
    render(<ProactiveAction item={createMockProactiveItem()} acted={false} isOnline onSend={vi.fn()} />)
    const action = screen.getByRole('button')
    expect(action).toHaveAttribute('aria-busy', 'true')
    expect(action.querySelector('[data-slot="skeleton-face"]')).not.toBeNull()
    expect(action).not.toHaveClass('disabled:opacity-50')
    expect(action.querySelector('svg')).toBeNull()
  })
})
