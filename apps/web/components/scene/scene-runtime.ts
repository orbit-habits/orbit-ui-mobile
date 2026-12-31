import { actOf, Box, Player, Renderer, StandIn, Stage } from '@orbit/scene'
import type { Rect } from '@orbit/scene'
import { isOrbitMotionEnabled, subscribeOrbitLoop } from '@orbit/shared/utils'
import { publishSceneControls } from './scene-controls'
import type { SceneRun } from './scene-types'
import { afterPaint } from '@/lib/after-paint'

const FILES: Record<string, URL> = {
  shoe: new URL('../../../../packages/scene/src/things/shoe.bin', import.meta.url),
  clock: new URL('../../../../packages/scene/src/things/clock.bin', import.meta.url),
  bottle: new URL('../../../../packages/scene/src/things/bottle.bin', import.meta.url),
  book: new URL('../../../../packages/scene/src/things/book.bin', import.meta.url),
  glass: new URL('../../../../packages/scene/src/things/glass.bin', import.meta.url),
  plant: new URL('../../../../packages/scene/src/things/plant.bin', import.meta.url),
}
const SPARE_SURFACES = 2
const STILL_SECOND = 2.4
const MOST_PIXELS = 2
const NO_CHIP = /swiftshader|llvmpipe|softpipe|software|basic render/i

async function read(name: string) {
  const file = await fetch(FILES[name]!)
  if (!file.ok || !file.body) throw new Error(`${name}: ${file.status}`)
  const plain = file.body.pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(plain).arrayBuffer())
}

interface Surface {
  canvas: HTMLCanvasElement
  gl: WebGL2RenderingContext
  renderer: Renderer
  onLost: () => void
  onBack: () => void
}

const spare: Surface[] = []
let flatOnly = false

// WHY: `failIfMajorPerformanceCaveat` lets the software drawing of Chrome pass, and there each picture blocks the page. https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/swiftshader.md
function hasChip(gl: WebGL2RenderingContext) {
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return !NO_CHIP.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
}

function makeSurface(): Surface | null {
  if (flatOnly) return null
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
  if (!gl) return null
  if (!hasChip(gl)) {
    flatOnly = true
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return null
  }
  const surface: Surface = { canvas, gl, renderer: new Renderer(gl), onLost: () => {}, onBack: () => {} }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    surface.renderer.lose()
    surface.onLost()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    surface.renderer.restore()
    surface.onBack()
  })
  return surface
}

function keepSurface(surface: Surface) {
  surface.onLost = () => {}
  surface.onBack = () => {}
  surface.canvas.remove()
  surface.canvas.style.opacity = '0'
  if (spare.length < SPARE_SURFACES && !surface.gl.isContextLost()) spare.push(surface)
  else surface.gl.getExtension('WEBGL_lose_context')?.loseContext()
}

/** Makes one surface before the first scene needs it, so that Orbit is on the screen together with the first page. */
export function prepareScene() {
  if (spare.length) return
  const surface = makeSurface()
  if (surface) spare.push(surface)
}

function anchorOf(screen: Element, name: string, index: number) {
  // WHY: a long day draws only the habits near the front, so the place of a habit in the day is not its place in the page. The scene asks only for the one in front. https://developer.mozilla.org/en-US/docs/Web/API/Element/querySelector
  const own = name === 'moon' ? screen.querySelector('[data-front] [data-scene="moon"]') : screen.querySelectorAll(`[data-scene="${name}"]`)[index]
  return own ?? (name === 'plus' || name === 'bar' ? document.querySelector(`[data-scene="${name}"]`) : null)
}

const HEADROOM = 48

/** Orbit stands up to HEADROOM above its seat. The line that Orbit and its objects pass under when their seat scrolls away, as the words of the page do. Null while nothing is cut. */
export function headerLine(areaTop: number, scrolled: number) {
  return scrolled > 0 ? areaTop - Math.max(0, HEADROOM - scrolled) : null
}

function scrollAreaOf(screen: Element, seat: Element | null) {
  for (let at = seat?.parentElement ?? null; at; at = at.parentElement) {
    if (at.scrollHeight <= at.clientHeight || !/auto|scroll/.test(getComputedStyle(at).overflowY)) continue
    const top = at.getBoundingClientRect().top
    const header = screen.matches('[data-screen="moment"]') ? null : screen.querySelector(':scope > .k-top')
    return { area: at, top: Math.max(top, header?.getBoundingClientRect().bottom ?? top) }
  }
  return null
}

function followPicture(canvas: HTMLCanvasElement, stage: Stage, all: { width: number; height: number }) {
  const box = new Box()
  return () => {
    const ratio = Math.min(window.devicePixelRatio || 1, MOST_PIXELS)
    if (box.hold(stage.extent(), all)) canvas.style.cssText = `position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;opacity:${canvas.style.opacity}`
    const [width, height] = [Math.round(box.width * ratio), Math.round(box.height * ratio)]
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    return { width, height, crop: { left: box.left / all.width, top: box.top / all.height, width: box.width / all.width, height: box.height / all.height } }
  }
}

/**
 * Starts a scene in `host`, over the parts of `screen`. A browser that cannot draw in 3D or has no graphics chip for it, and a
 * computer that needs a long time to start, shows the flat Orbit at the same place. `from` is the second of the scene at its start.
 */
export function mountScene(host: HTMLElement, screen: Element, run: SceneRun, from: number) {
  let latest = run
  const all = { width: host.clientWidth, height: host.clientHeight }
  const adapter = {
    size: () => all,
    measure: (name: string, index = 0): Rect | null => {
      const box = anchorOf(screen, name, index)?.getBoundingClientRect()
      return box && box.width + box.height > 0 ? { left: box.left, top: box.top, width: box.width, height: box.height } : null
    },
  }
  const act = actOf(run.spec)
  const stage = new Stage({ adapter, act, mode: run.mode, paper: run.paper, still: STILL_SECOND })
  const standIn = new StandIn({ adapter, act, show: (seat) => latest.onFlat(seat), place: (rect) => latest.onOrbitPlace(rect), home: (on) => latest.onHome(on) })
  const share = (next: SceneRun) => {
    stage.setFront(next.spec.front ?? 0)
    if (next.spec.objects) stage.setObjects(next.spec.objects)
  }
  share(run)
  stage.listen('orbitPlace', (rect) => latest.onOrbitPlace(rect))
  stage.listen('home', (on) => latest.onHome(on))

  let player: Player | null = null
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const stop = new AbortController()
  const passive = { passive: true, signal: stop.signal }
  const target = run.spec.options?.target
  // WHY: a low window scrolls the day under the sticky tabs, and Orbit stands at its hub, so it passes under the tabs with the habits. https://developer.mozilla.org/docs/Web/CSS/position#sticky_positioning
  const seatName = typeof target === 'string' ? target : run.spec.act === 'dial' ? 'hub' : null
  let place: ReturnType<typeof scrollAreaOf> = null
  let cut = host.style.clipPath
  let clearTop = 0
  const keepClear = () => {
    const line = place ? headerLine(place.top, place.area.scrollTop) : null
    clearTop = line === null ? 0 : Math.max(0, line)
    const next = line === null ? '' : `inset(${clearTop}px 0 0 0)`
    if (next !== cut) host.style.clipPath = cut = next
  }
  const moved = () => {
    keepClear()
    player?.setPaused(document.hidden)
    player?.invalidate(0.4)
    standIn.moved()
  }
  const again = () => {
    all.width = host.clientWidth
    all.height = host.clientHeight
    place = scrollAreaOf(screen, seatName ? anchorOf(screen, seatName, 0) : null)
    moved()
  }
  let stopRead = () => {}
  let stopMotion = () => {}
  const readAfterPaint = () => {
    stopRead()
    stopRead = afterPaint(again)
  }
  let anchors: Element[] = []
  // WHY: words that load late (the reward line of the invite) shrink the sky inside a screen of the same size, so the scene reads its parts again when one of them changes size. https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserver
  const resize = new ResizeObserver(again)
  const watched = new WeakSet<Element>()
  const watch = (part: Element) => {
    if (watched.has(part)) return
    watched.add(part)
    resize.observe(part)
  }
  const watchParts = () => {
    anchors = [...screen.querySelectorAll('[data-scene]')]
    for (const part of [host, screen, ...screen.children, ...anchors]) watch(part)
  }
  watchParts()
  const parts = new MutationObserver(watchParts)
  parts.observe(screen, { childList: true, subtree: true })
  // WHY: a scroll reads no size, and only a scroller that holds a seat of the scene moves it, so a scroll elsewhere costs the scene nothing. https://developer.mozilla.org/en-US/docs/Web/API/Document/scroll_event
  // eslint-disable-next-line local/no-scroll-listener-motion -- the scene reads the place of its seat again, and it draws in its own loop with no React render
  window.addEventListener('scroll', (event) => {
    const { target } = event
    if (target instanceof Element && !anchors.some((anchor) => target.contains(anchor))) return
    moved()
  }, { ...passive, capture: true })

  const surface = spare.pop() ?? makeSurface()
  if (surface) void play(surface).catch(() => { standIn.start() })
  else standIn.start()

  async function play({ canvas, renderer }: Surface) {
    surface!.onLost = () => { standIn.start() }
    surface!.onBack = () => { drawn = false; again() }
    canvas.style.opacity = '0'
    host.append(canvas)
    let drawn = false
    const flush = () => {
      const ground = stage.where?.ground
      if (ground !== undefined && ground <= clearTop && !run.spec.options?.with) player?.setPaused(true)
      if (drawn) return
      drawn = true
      canvas.style.opacity = '1'
      standIn.stop()
      latest.onDrawn()
    }
    await stage.build(renderer, read)
    if (stop.signal.aborted) return
    const view = () => ({ left: 0, top: clearTop, right: all.width, bottom: all.height })
    player = new Player({ stage, renderer, pixels: followPicture(canvas, stage, all), from, frame: (fn) => requestAnimationFrame(fn), cancel: (id) => { cancelAnimationFrame(id) }, flush, view })
    const still = () => calm.matches || !isOrbitMotionEnabled()
    player.setCalm(still())
    player.setPaused(document.hidden)
    player.start()
    player.invalidate(0.6)
    calm.addEventListener('change', () => player?.setCalm(still()), passive)
    stopMotion = subscribeOrbitLoop(() => player?.setCalm(still()))
    document.addEventListener('visibilitychange', () => player?.setPaused(document.hidden), passive)
    window.addEventListener('pointermove', (event) => { stage.pointer({ x: event.clientX, y: event.clientY }) }, passive)
    publishSceneControls({ cheer: () => { stage.cheer() }, sigh: () => { stage.sigh() } })
  }

  function freeze() {
    // WHY: a WebGL canvas keeps its picture only until the browser shows it, so the copy reads it in the same task as the draw. https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/getContext#preservedrawingbuffer
    if (!player?.drawn || !stage.renderObjects()) return
    const { canvas } = surface!
    const still = document.createElement('canvas')
    still.width = canvas.width
    still.height = canvas.height
    still.getContext('2d')!.drawImage(canvas, 0, 0)
    still.style.cssText = canvas.style.cssText
    host.append(still)
    return still
  }

  return {
    update(next: SceneRun) {
      if (next.mode !== latest.mode || next.paper !== latest.paper) {
        stage.setMode(next.mode, next.paper)
        readAfterPaint()
      }
      latest = next
      share(next)
      if (player?.still) readAfterPaint()
    },
    dispose(keep: boolean) {
      const still = keep && freeze()
      stop.abort()
      stopRead()
      stopMotion()
      resize.disconnect()
      parts.disconnect()
      standIn.stop()
      player?.dispose()
      publishSceneControls(null)
      if (surface) keepSurface(surface)
      return still && { still, t: stage.t }
    },
  }
}
