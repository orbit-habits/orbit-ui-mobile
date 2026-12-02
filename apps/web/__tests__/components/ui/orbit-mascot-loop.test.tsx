import { act, render } from '@testing-library/react'
import { Profiler } from 'react'
import { ORBIT_MASCOT_VIEW_BOX, ORBIT_SMALL_FACES, orbitMascotFrame, orbitOutlineCutout } from '@orbit/shared/contracts/brand'
import { mascotMotion } from '@orbit/shared/theme'
import { setOrbitMotionEnabled } from '@orbit/shared/utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { AstraButton } from '@/components/shell/astra-button'
import { TodayAstraLine } from '@/components/today/today-astra-line'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { useUIStore } from '@/stores/ui-store'

const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = []

class IntersectionObserverDouble {
  constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
    observers.push(callback)
  }
  observe() {}
  disconnect() {}
}

function loopOf(container: HTMLElement, index = 0) {
  return container.querySelectorAll('svg')[index]?.getAttribute('data-orbit-loop')
}

function loopsByState(container: HTMLElement) {
  return Object.fromEntries([...container.querySelectorAll('svg[data-orbit-state]')].map((svg) => [svg.getAttribute('data-orbit-state'), svg.getAttribute('data-orbit-loop')]))
}

function moonOf(container: HTMLElement) {
  const moon = container.querySelector('[data-part="moon"]')
  return `${moon?.getAttribute('cx')},${moon?.getAttribute('cy')}`
}

function eyeScaleOf(container: HTMLElement) {
  const transform = container.querySelector('[data-part="eye"]')?.getAttribute('transform') ?? ''
  return Number(/^matrix\(1 0 0 ([\d.]+) /.exec(transform)?.[1])
}

function moonJump(from: string, to: string) {
  const [fromX, fromY] = from.split(',').map(Number)
  const [toX, toY] = to.split(',').map(Number)
  return Math.hypot((toX ?? 0) - (fromX ?? 0), (toY ?? 0) - (fromY ?? 0))
}

const largestMoonStep = Math.max(...Array.from({ length: 600 }, (_, index) => {
  const { moon: from } = orbitMascotFrame(index * mascotMotion.frameInterval, mascotMotion)
  const { moon: to } = orbitMascotFrame((index + 1) * mascotMotion.frameInterval, mascotMotion)
  return Math.hypot(to.x - from.x, to.y - from.y)
}))

function moonsOf(container: HTMLElement) {
  return [...container.querySelectorAll('[data-part="moon"]')].map((moon) => `${moon.getAttribute('cx')},${moon.getAttribute('cy')}`)
}

function setReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

beforeEach(() => {
  observers.length = 0
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] })
  vi.stubGlobal('IntersectionObserver', IntersectionObserverDouble)
  setReducedMotion(false)
})

afterEach(() => {
  setOrbitMotionEnabled(undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Orbit idle loop on web', () => {
  it('draws at most one frame in 33ms and moves the moon', () => {
    const { container } = render(<OrbitMascot size={96} />)
    expect(loopOf(container)).toBe('running')
    const rest = moonOf(container)
    act(() => { vi.advanceTimersByTime(48) })
    const drawn = moonOf(container)
    expect(drawn).not.toBe(rest)
    act(() => { vi.advanceTimersByTime(16) })
    expect(moonOf(container)).toBe(drawn)
    act(() => { vi.advanceTimersByTime(32) })
    expect(moonOf(container)).not.toBe(drawn)
  })

  it.each([
    ['Orbit em movimento turns off', () => setOrbitMotionEnabled(false)],
    ['the mascot goes off screen', () => observers.at(-1)?.([{ isIntersecting: false }])],
  ])('opens its eyes when %s in the middle of a blink', (_cause, pause) => {
    const { container } = render(<OrbitMascot size={96} />)
    for (let step = 0; step < 100 && eyeScaleOf(container) >= 0.5; step += 1) act(() => { vi.advanceTimersByTime(48) })
    expect(eyeScaleOf(container)).toBeLessThan(0.5)
    act(() => { pause() })
    expect(loopOf(container)).toBe('still')
    expect(eyeScaleOf(container)).toBe(1)
  })

  it('stays still and draws the rest frame under reduced motion', () => {
    setReducedMotion(true)
    const { container } = render(<OrbitMascot size={96} />)
    const rest = moonOf(container)
    act(() => { vi.advanceTimersByTime(400) })
    expect(loopOf(container)).toBe('still')
    expect(moonOf(container)).toBe(rest)
  })

  it('swaps the face at once under reduced motion', () => {
    setReducedMotion(true)
    const { container, rerender } = render(<OrbitMascot size={96} state="parado" />)
    rerender(<OrbitMascot size={96} state="descansando" />)
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-state', 'descansando')
  })

  it('pauses off screen and resumes on screen', () => {
    const { container } = render(<OrbitMascot size={96} />)
    act(() => { observers.at(-1)?.([{ isIntersecting: false }]) })
    expect(loopOf(container)).toBe('still')
    act(() => { observers.at(-1)?.([{ isIntersecting: true }]) })
    expect(loopOf(container)).toBe('running')
  })

  it('gives the live slot to the next Orbit in view while the first one is off screen', () => {
    const { container } = render(<><OrbitMascot size={48} /><OrbitMascot size={96} /></>)
    expect([loopOf(container, 0), loopOf(container, 1)]).toEqual(['running', 'still'])
    act(() => { observers[0]?.([{ isIntersecting: false }]) })
    expect([loopOf(container, 0), loopOf(container, 1)]).toEqual(['still', 'running'])
  })

  it('lets the conversation entry lead the view when it returns after another Orbit', () => {
    const { container, rerender } = render(<><OrbitMascot size={96} />{null}</>)
    rerender(<><OrbitMascot size={96} /><OrbitMascot size={48} live="lead" /></>)
    expect([loopOf(container, 0), loopOf(container, 1)]).toEqual(['still', 'running'])
  })

  it('starts a fresh Orbit at its rest pose after another Orbit ran, and moves at most one frame step on its first frames', () => {
    const first = render(<OrbitMascot size={96} />)
    act(() => { vi.advanceTimersByTime(2500) })
    first.unmount()
    const { container } = render(<OrbitMascot size={96} />)
    const rest = moonOf(container)
    expect(rest).toBe(moonOf(render(<OrbitMascot size={96} still />).container))
    act(() => { vi.advanceTimersByTime(48) })
    expect(moonJump(rest, moonOf(container))).toBeLessThanOrEqual(largestMoonStep)
  })

  it('resumes a page Orbit at its own paused pose after an overlay Orbit ran', () => {
    const view = (open: boolean) => <><OrbitMascot size={96} /><OrbitOverlayLayer active={open}>{open ? <OrbitMascot size={128} state="feliz" /> : null}</OrbitOverlayLayer></>
    const { container, rerender } = render(view(false))
    act(() => { vi.advanceTimersByTime(480) })
    rerender(view(true))
    const paused = moonOf(container)
    act(() => { vi.advanceTimersByTime(2500) })
    rerender(view(false))
    expect(loopOf(container)).toBe('running')
    act(() => { vi.advanceTimersByTime(48) })
    expect(moonJump(paused, moonOf(container))).toBeLessThanOrEqual(largestMoonStep)
  })

  it('pauses while the tab is in the background and resumes in the foreground', () => {
    const { container } = render(<OrbitMascot size={96} />)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(loopOf(container)).toBe('still')
    visibility.mockReturnValue('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(loopOf(container)).toBe('running')
  })

  it('pauses under an open overlay, runs inside it, and resumes when it closes', () => {
    const { container, rerender } = render(<><OrbitMascot size={96} /><OrbitOverlayLayer active={false}><OrbitMascot size={48} /></OrbitOverlayLayer></>)
    expect(loopOf(container, 0)).toBe('running')
    rerender(<><OrbitMascot size={96} /><OrbitOverlayLayer active><OrbitMascot size={48} /></OrbitOverlayLayer></>)
    expect(loopOf(container, 0)).toBe('still')
    expect(loopOf(container, 1)).toBe('running')
    rerender(<><OrbitMascot size={96} /><OrbitOverlayLayer active={false}>{null}</OrbitOverlayLayer></>)
    expect(loopOf(container, 0)).toBe('running')
  })

  it('runs only the Orbit in the overlay opened last when two overlays sit side by side', () => {
    const view = (second: boolean) => <>
      <OrbitMascot size={96} />
      <OrbitOverlayLayer><OrbitMascot size={48} state="feliz" /></OrbitOverlayLayer>
      {second ? <OrbitOverlayLayer><OrbitMascot size={48} state="pensando" /></OrbitOverlayLayer> : null}
    </>
    const { container, rerender } = render(view(false))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'running' })
    rerender(view(true))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'still', pensando: 'running' })
    rerender(view(false))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'running' })
  })

  it('keeps the top overlay Orbit running when an overlay under it closes out of order', () => {
    const view = (nested: boolean, sibling: boolean) => <>
      <OrbitMascot size={96} />
      <OrbitOverlayLayer>
        <OrbitMascot size={48} state="feliz" />
        {nested ? <OrbitOverlayLayer><OrbitMascot size={48} state="descansando" /></OrbitOverlayLayer> : null}
      </OrbitOverlayLayer>
      {sibling ? <OrbitOverlayLayer><OrbitMascot size={48} state="pensando" /></OrbitOverlayLayer> : null}
    </>
    const { container, rerender } = render(view(false, false))
    rerender(view(true, false))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'still', descansando: 'running' })
    rerender(view(true, true))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'still', descansando: 'still', pensando: 'running' })
    rerender(view(false, true))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'still', pensando: 'running' })
    rerender(view(false, false))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'running' })
  })

  it('runs the Orbit in the inner overlay when an overlay and an overlay inside it open together', () => {
    const view = (open: boolean) => <>
      <OrbitMascot size={96} />
      <OrbitOverlayLayer active={open}>
        <OrbitMascot size={48} state="feliz" />
        <OrbitOverlayLayer active={open}><OrbitMascot size={48} state="pensando" /></OrbitOverlayLayer>
      </OrbitOverlayLayer>
    </>
    const { container, rerender, unmount } = render(view(false))
    rerender(view(true))
    expect(loopsByState(container)).toEqual({ parado: 'still', feliz: 'still', pensando: 'running' })
    unmount()
    const opened = render(view(true))
    expect(loopsByState(opened.container)).toEqual({ parado: 'still', feliz: 'still', pensando: 'running' })
  })

  it('runs one live Orbit per view and keeps a still Orbit inside a control', () => {
    const { container } = render(<><OrbitMascot size={96} /><OrbitMascot size={48} /><button type="button"><OrbitMascot size={48} still /></button></>)
    expect([loopOf(container, 0), loopOf(container, 1), loopOf(container, 2)]).toEqual(['running', 'still', 'still'])
  })

  it('stops every loop when Orbit em movimento is off', () => {
    const { container } = render(<OrbitMascot size={96} />)
    act(() => setOrbitMotionEnabled(false))
    expect(loopOf(container)).toBe('still')
  })

  it('renders a running Orbit 0 times in a second of animation frames at 120 Hz, and still moves the pose', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 8))
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => window.clearTimeout(handle))
    const renders = vi.fn()
    const { container, unmount } = render(<Profiler id="orbit" onRender={renders}><OrbitMascot size={96} /></Profiler>)
    expect(loopOf(container)).toBe('running')
    const rest = moonOf(container)
    renders.mockClear()
    for (let frame = 0; frame < 125; frame += 1) act(() => { vi.advanceTimersByTime(8) })
    expect(renders).not.toHaveBeenCalled()
    expect(moonOf(container)).not.toBe(rest)
    unmount()
  })

  it('cancels its frame when it unmounts', () => {
    const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame')
    const { unmount } = render(<OrbitMascot size={96} />)
    unmount()
    expect(cancel).toHaveBeenCalled()
  })
})

describe('Hoje Orbit line with the conversation entry on web', () => {
  function hoje(overlay = false) {
    return <NextIntlClientProvider locale="en" messages={en}>
      <TodayAstraLine text="Two habits left today." destination="Opens the conversation" onPress={() => {}} />
      <OrbitMascot size={96} state="feliz" />
      <OrbitOverlayLayer active={overlay}>{overlay ? <OrbitMascot size={48} state="pensando" /> : null}</OrbitOverlayLayer>
      <AstraButton />
    </NextIntlClientProvider>
  }

  function summaryLoop(container: HTMLElement) {
    return container.querySelector('[data-today-astra-slot] svg')?.getAttribute('data-orbit-loop')
  }

  function entryLoop(container: HTMLElement) {
    return container.querySelector('[data-astra-button] svg')?.getAttribute('data-orbit-loop')
  }

  beforeEach(() => { useUIStore.setState(useUIStore.getInitialState()) })

  it('runs the summary Orbit with the entry on one clock, and keeps every other Orbit of the view still', () => {
    const { container } = render(hoje())
    expect([summaryLoop(container), entryLoop(container), loopsByState(container).feliz]).toEqual(['running', 'running', 'still'])
    act(() => { vi.advanceTimersByTime(480) })
    const [summaryMoon, , entryMoon] = moonsOf(container)
    expect(summaryMoon).toBe(entryMoon)
    expect(summaryMoon).not.toBe(moonsOf(render(<OrbitMascot size={48} still />).container)[0])
  })

  it('keeps the summary Orbit still and runs the empty state Orbit on wide Hoje, where no entry mounts', () => {
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}>
      <TodayAstraLine text="Two habits left today." destination="Opens the conversation" onPress={() => {}} />
      <OrbitMascot size={128} state="feliz" />
    </NextIntlClientProvider>)
    expect([summaryLoop(container), loopsByState(container).feliz]).toEqual(['still', 'running'])
  })

  it('keeps the summary Orbit and the entry still under reduced motion', () => {
    setReducedMotion(true)
    const { container } = render(hoje())
    act(() => { vi.advanceTimersByTime(400) })
    expect([summaryLoop(container), entryLoop(container)]).toEqual(['still', 'still'])
  })

  it('stops the summary Orbit off screen while the entry keeps running, and draws the pose of the entry when it returns', () => {
    const { container } = render(hoje())
    act(() => { observers[0]?.([{ isIntersecting: false }]) })
    expect([summaryLoop(container), entryLoop(container)]).toEqual(['still', 'running'])
    act(() => { vi.advanceTimersByTime(480) })
    act(() => { observers[0]?.([{ isIntersecting: true }]) })
    expect([summaryLoop(container), entryLoop(container)]).toEqual(['running', 'running'])
    act(() => { vi.advanceTimersByTime(96) })
    const [summaryMoon, , entryMoon] = moonsOf(container)
    expect(summaryMoon).toBe(entryMoon)
  })

  it('renders neither the summary Orbit nor the entry while both run, and keeps one pose', () => {
    const renders = vi.fn()
    const { container } = render(<Profiler id="hoje" onRender={renders}>{hoje()}</Profiler>)
    expect([summaryLoop(container), entryLoop(container)]).toEqual(['running', 'running'])
    renders.mockClear()
    for (let frame = 0; frame < 62; frame += 1) act(() => { vi.advanceTimersByTime(16) })
    expect(renders).not.toHaveBeenCalled()
    const [summaryMoon, , entryMoon] = moonsOf(container)
    expect(summaryMoon).toBe(entryMoon)
  })

  it('stops the summary Orbit and the entry behind an overlay and in a background tab', () => {
    const { container, rerender } = render(hoje())
    rerender(hoje(true))
    expect([summaryLoop(container), loopsByState(container).pensando]).toEqual(['still', 'running'])
    rerender(hoje())
    expect([summaryLoop(container), entryLoop(container)]).toEqual(['running', 'running'])
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect([summaryLoop(container), entryLoop(container)]).toEqual(['still', 'still'])
  })
})

describe('Orbit ring outline on web', () => {
  it('cuts the outline out of the planet, so the surface behind shows through on any fill', () => {
    const { container } = render(<div><OrbitMascot size={96} /><OrbitMascot size={16} /></div>)
    const cutouts = [...container.querySelectorAll('[data-part="outline-cutout"]')]
    expect(cutouts.map((path) => path.getAttribute('clip-rule'))).toEqual(['evenodd', 'evenodd'])
    expect(cutouts[0]?.getAttribute('d')).toBe(orbitOutlineCutout(ORBIT_MASCOT_VIEW_BOX, orbitMascotFrame(0, mascotMotion).ringOutline))
    expect(cutouts[1]?.getAttribute('d')).toBe(orbitOutlineCutout(ORBIT_SMALL_FACES[16].viewBox, ORBIT_SMALL_FACES[16].ringOutline))
    const planets = [...container.querySelectorAll('[data-part="planet"]')]
    expect(planets.map((group) => group.getAttribute('clip-path'))).toEqual(cutouts.map((path) => `url(#${path.parentElement?.id})`))
    expect(container.innerHTML).not.toContain('orbit-surface')
    expect([...container.querySelectorAll('[fill="var(--bg)"]')].every((node) => node.getAttribute('data-part') === 'eye')).toBe(true)
  })
})

describe('Orbit ring turn on web', () => {
  function ringFrontOf(container: HTMLElement) {
    return container.querySelector('[data-part="ring-front"]')?.getAttribute('d')
  }

  function eyesTransformOf(container: HTMLElement) {
    return container.querySelector('[data-part="eyes"]')?.getAttribute('transform')
  }

  it('turns the ring from the frame clock, so a frame stamp behind performance.now still shows the turn', () => {
    const frameClockOffset = 5000
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now() - frameClockOffset), 16))
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => window.clearTimeout(handle))
    const { container, rerender } = render(<OrbitMascot size={96} turnKey={0} />)
    expect(container.querySelector('svg')?.getAttribute('data-orbit-turn')).toBe('rest')
    rerender(<OrbitMascot size={96} turnKey={1} />)
    act(() => { vi.advanceTimersByTime(mascotMotion.ringTurn / 2) })
    expect(container.querySelector('svg')?.getAttribute('data-orbit-turn')).toBe('turning')
    act(() => { vi.advanceTimersByTime(mascotMotion.ringTurn) })
    expect(container.querySelector('svg')?.getAttribute('data-orbit-turn')).toBe('rest')
  })

  it('renders a turning Orbit 0 times across 120 Hz frames, widens the eyes, retargets mid-turn and settles under reduced motion', () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => window.setTimeout(() => callback(performance.now()), 8))
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => window.clearTimeout(handle))
    const renders = vi.fn()
    const { container, rerender, unmount } = render(<Profiler id="turn" onRender={renders}><OrbitMascot size={96} turnKey={0} /></Profiler>)
    const restRing = ringFrontOf(container)
    rerender(<Profiler id="turn" onRender={renders}><OrbitMascot size={96} turnKey={1} /></Profiler>)
    renders.mockClear()
    for (let frame = 0; frame < 56; frame += 1) act(() => { vi.advanceTimersByTime(8) })
    expect(renders).not.toHaveBeenCalled()
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-turn', 'turning')
    expect(ringFrontOf(container)).not.toBe(restRing)
    expect(eyesTransformOf(container)).toContain('scale(')
    rerender(<Profiler id="turn" onRender={renders}><OrbitMascot size={96} turnKey={2} /></Profiler>)
    renders.mockClear()
    for (let frame = 0; frame < 80; frame += 1) act(() => { vi.advanceTimersByTime(8) })
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-turn', 'turning')
    for (let frame = 0; frame < 45; frame += 1) act(() => { vi.advanceTimersByTime(8) })
    expect(renders).not.toHaveBeenCalled()
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-turn', 'rest')
    expect(eyesTransformOf(container)).toBe('translate(0 0)')
    setReducedMotion(true)
    rerender(<Profiler id="turn" onRender={renders}><OrbitMascot size={96} turnKey={3} /></Profiler>)
    act(() => { vi.advanceTimersByTime(mascotMotion.ringTurn / 2) })
    expect(container.querySelector('svg')).toHaveAttribute('data-orbit-turn', 'rest')
    unmount()
  })
})
