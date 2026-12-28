'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import type { Mode, Rect, Seat } from '@orbit/scene'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { ORBIT_MASCOT_BOX_WIDTH, ORBIT_MASCOT_PLANET_RADIUS } from '@orbit/shared/contracts/brand'
import { zLayers } from '@orbit/shared/theme'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { useCurrentTheme } from '@/stores/theme-store'
import { useUIStore } from '@/stores/ui-store'
import { afterPaint } from '@/lib/after-paint'
import { enterScene, isFront, watchFront } from './scene-front'
import type { SceneRun } from './scene-types'

interface Flat extends Seat { paper: string }
interface Layer { index: number; overPage: boolean }
type Mounted = { update: (run: SceneRun) => void; dispose: () => void; freeze: () => HTMLCanvasElement | null; clock: () => number }

const OVER_ITS_LAYER = 50
const FLAT = 128
const FLAT_RADIUS = (FLAT / ORBIT_MASCOT_BOX_WIDTH) * ORBIT_MASCOT_PLANET_RADIUS
const PAPERS: Record<Mode, string> = { dark: 'page', light: 'page', orange: 'moment', flip: 'flip' }
const loadRuntime = () => import('./scene-runtime')

/** Loads the scene while the first page waits for its data, so that Orbit never leaves an empty place. */
export function warmScene() {
  void loadRuntime().then(({ prepareScene }) => { prepareScene() }).catch(() => null)
}

function layerOf(element: Element) {
  let top: number = zLayers.scene
  for (let at: Element | null = element; at; at = at.parentElement) {
    const { position, zIndex } = getComputedStyle(at)
    const z = Number(zIndex)
    if (position === 'fixed' && z >= zLayers.modal) top = Math.max(top, z + OVER_ITS_LAYER)
  }
  return top
}

function modeOf(spec: SceneSpec, element: Element, theme: 'dark' | 'light'): Mode {
  if (spec.flip) return 'flip'
  return element.closest('[data-paper="moment"]') ? 'orange' : theme
}

const never = () => () => {}

/**
 * Orbit and its objects over one screen. The picture is one canvas above the page, so Orbit can stand on a title, on a sheet or on
 * the create button of the bar. The canvas takes no press. A browser with no WebGL 2 or no graphics chip shows the flat Orbit at the same place.
 */
export function Scene({ spec, talk }: Readonly<{ spec: SceneSpec; talk?: boolean }>) {
  const t = useTranslations()
  const theme = useCurrentTheme()
  const onClient = useSyncExternalStore(never, () => true, () => false)
  const talking = useUIStore((state) => state.aiConversationOpen)
  const openConversation = useUIStore((state) => state.setAiConversationOpen)
  const seat = useRef<HTMLSpanElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const touch = useRef<HTMLButtonElement>(null)
  const live = useRef<Mounted | null>(null)
  const still = useRef<HTMLCanvasElement | null>(null)
  const yields = useRef(false)
  const resume = useRef<{ key: string; t: number } | null>(null)
  const [place, setPlace] = useState<Layer | null>(null)
  const [flat, setFlat] = useState<Flat | null>(null)
  const [owner] = useState(() => ({}))
  const front = useSyncExternalStore(watchFront, () => isFront(owner), () => false)
  const key = `${spec.act}${JSON.stringify(spec.options ?? {})}`
  const away = place === null || (talking && !place.overPage)
  const hidden = away || !front

  const runOf = (): SceneRun => ({
    spec,
    mode: modeOf(spec, seat.current!, theme),
    paper: theme,
    onOrbitPlace: (rect) => { placeTouch(touch.current, seat.current, rect) },
    onHome: (on) => {
      if (on) document.documentElement.dataset.orbitSeat = 'plus'
      else delete document.documentElement.dataset.orbitSeat
      if (touch.current) touch.current.hidden = on
    },
    onFlat: (at) => { if (seat.current) setFlat(at && { ...at, paper: PAPERS[modeOf(spec, seat.current, theme)] }) },
    onDrawn: () => {
      dropStill(still)
      seat.current?.closest('[data-screen]')?.setAttribute('data-scene-live', '')
    },
  })
  const latest = useRef(runOf)

  useEffect(() => afterPaint(() => {
    if (!seat.current) return
    const index = layerOf(seat.current)
    setPlace({ index, overPage: index > zLayers.scene || seat.current.closest('[data-shell-conversation]') !== null })
  }), [onClient])

  useLayoutEffect(() => away ? undefined : enterScene(owner, place.index), [away, owner, place])

  useLayoutEffect(() => {
    latest.current = runOf
    yields.current = !front && !away
    if (seat.current) live.current?.update(runOf())
  })

  useEffect(() => {
    const mark = seat.current
    const host = layer.current
    const button = touch.current
    if (!mark || !host || !place || hidden) return
    let gone = false
    let stop = () => {}
    host.style.zIndex = String(place.index)
    const screen = mark.closest('[data-screen]') ?? document.body
    void loadRuntime().then(async ({ mountScene }) => {
      // WHY: a scene reads the place of each of its parts, so it starts after the picture that brings them. https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing
      await new Promise<void>((drawn) => { stop = afterPaint(drawn) })
      if (gone) return
      live.current = mountScene(host, screen, latest.current(), resume.current?.key === key ? resume.current.t : 0)
      resume.current = null
    }).catch(() => null)
    return () => {
      gone = true
      stop()
      // WHY: a sheet takes Orbit, and the object of the page stays at its place below the shade, as the words of the page do. https://developer.apple.com/design/human-interface-guidelines/modality
      const kept = yields.current ? live.current?.freeze() ?? null : null
      dropStill(still)
      if (kept) host.append(still.current = kept)
      resume.current = kept && live.current ? { key, t: live.current.clock() } : null
      live.current?.dispose()
      live.current = null
      if (button) button.hidden = true
      if (!kept) screen.removeAttribute('data-scene-live')
      delete document.documentElement.dataset.orbitSeat
    }
  }, [key, hidden, onClient, place])

  return (
    <>
      <span ref={seat} hidden data-scene-act={spec.act} data-scene-party={spec.options?.party ? '' : undefined} />
      {talk ? <button ref={touch} hidden type="button" className="k-orbit-touch" aria-label={t('shell.conversationEntry.open')} onClick={() => { openConversation(true) }} /> : null}
      {onClient ? createPortal(<div ref={layer} aria-hidden="true" data-scene-layer="" className="k-scene">{flat ? <FlatOrbit {...flat} /> : null}</div>, document.body) : null}
    </>
  )
}

function dropStill(still: { current: HTMLCanvasElement | null }) {
  still.current?.remove()
  still.current = null
}

function FlatOrbit({ x, y, radius, paper }: Readonly<Flat>) {
  return (
    <span data-paper={paper} className="k-scene-flat" style={{ background: 'none', transform: `translate(${x}px, ${y}px) scale(${radius / FLAT_RADIUS}) translate(-50%, -50%)` }}>
      <OrbitMascot size={FLAT} still />
    </span>
  )
}

const WALK_STEP = 0.75
const WALK_REST_MS = 220
const walks = new WeakMap<HTMLButtonElement, { left: number; top: number; until: number }>()

function placeTouch(button: HTMLButtonElement | null, mark: HTMLElement | null, rect: Rect) {
  const from = mark?.closest('[data-screen]')?.getBoundingClientRect()
  if (!button || !from) return
  const now = performance.now()
  const before = walks.get(button)
  const stepped = before !== undefined && Math.hypot(rect.left - before.left, rect.top - before.top) > WALK_STEP
  const until = stepped ? now + WALK_REST_MS : before?.until ?? 0
  walks.set(button, { left: rect.left, top: rect.top, until })
  button.hidden = document.documentElement.dataset.orbitSeat === 'plus'
  button.style.cssText = `width:${rect.width}px;height:${rect.height}px;transform:translate(${rect.left - from.left}px,${rect.top - from.top}px)${now < until ? ';pointer-events:none' : ''}`
  if (now < until) window.setTimeout(() => { if (performance.now() >= (walks.get(button)?.until ?? 0)) button.style.pointerEvents = '' }, WALK_REST_MS + 20)
}
