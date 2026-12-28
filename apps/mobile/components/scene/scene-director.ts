import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl'
import { actOf, Player, Renderer, StandIn, Stage, type Mode, type Paper, type Rect, type Seat } from '@orbit/scene'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { readHabitFile } from './scene-assets'
import type { SceneLayer } from './scene-context'
import { publishMoods, publishScene } from './scene-controls'

const STILL_SECOND = 2.4
const MOVE_SECONDS = 0.6
export const SHOWN_AFTER = 120

/** What one screen asks: its scene, its paper and the places of its parts in the window. */
export interface SceneRun {
  spec: SceneSpec
  mode: Mode
  paper: Paper
  measure: (name: string, index?: number) => Rect | null
  /** A tap on Orbit opens the conversation. */
  talk: boolean
  layer: SceneLayer
}

/** A still picture of the objects of a page, in points of the scene area. */
export interface StillPicture extends Rect { uri: string }

interface SceneView {
  boxInWindow: () => Rect
  show: (on: boolean) => void
  place: (rect: Rect | null) => void
  flat: (seat: Seat | null, mode: Mode) => void
  still?: (picture: StillPicture | null) => Promise<void>
}

export interface SceneDirector {
  show: (owner: object, run: SceneRun) => void
  hide: (owner: object) => void
  /** Takes the drawing surface. Android gives a new one after the old one went away with its window. */
  attach: (gl: ExpoWebGLRenderingContext) => void
  /** The parts of the screen moved. */
  moved: () => void
  setCalm: (calm: boolean) => void
  setPaused: (paused: boolean) => void
  setTalking: (talking: boolean) => void
  /** Another window is in front, so this one shows no Orbit. */
  setCovered: (covered: boolean) => void
  dispose: () => void
}

interface Playing {
  owner: object
  key: string
  run: SceneRun
  stage: Stage
  standIn: StandIn
  player: Player | null
  gone: boolean
}

const pixelsOf = (gl: object) => {
  const { drawingBufferWidth: width, drawingBufferHeight: height } = gl as { drawingBufferWidth: number; drawingBufferHeight: number }
  return { width, height }
}

function waitForDrawing(gl: object) {
  const began = performance.now()
  ;(gl as { getError: () => number }).getError()
  return performance.now() - began
}

function rendererOf(gl: ExpoWebGLRenderingContext) {
  try { return new Renderer(gl) } catch { return null }
}

const SEATED_TALK_SHIFT = 16
const SOFT_SHADOW_POINTS = 12

type GlName = 'FRAMEBUFFER' | 'RENDERBUFFER' | 'RGBA8' | 'DEPTH_COMPONENT16' | 'COLOR_ATTACHMENT0' | 'DEPTH_ATTACHMENT'
type FrameGl = Record<GlName, number> & {
  createFramebuffer: () => object
  createRenderbuffer: () => object
  bindFramebuffer: (target: number, frame: object | null) => void
  bindRenderbuffer: (target: number, buffer: object | null) => void
  renderbufferStorage: (target: number, format: number, width: number, height: number) => void
  framebufferRenderbuffer: (target: number, attachment: number, kind: number, buffer: object) => void
  deleteRenderbuffer: (buffer: object) => void
  deleteFramebuffer: (frame: object) => void
}

const canFrame = (gl: object): gl is FrameGl => typeof (gl as Partial<FrameGl>).createFramebuffer === 'function' && typeof (gl as Partial<FrameGl>).renderbufferStorage === 'function'

/**
 * Draws the objects of the last frame, with no Orbit, in a framebuffer of its own and reads them into a picture. The surface keeps
 * no last picture, and the one of the iPhone has many samples, which glReadPixels cannot read. https://docs.expo.dev/versions/latest/sdk/gl-view/#takesnapshotasyncoptions
 */
async function stillOf(context: ExpoWebGLRenderingContext, renderer: Renderer, stage: Stage, box: Rect): Promise<StillPicture | null> {
  const gl: object = context
  if (!canFrame(gl)) return null
  const { width, height } = pixelsOf(gl)
  const scale = width / Math.max(1, box.width)
  const frame = gl.createFramebuffer()
  const color = gl.createRenderbuffer()
  const depth = gl.createRenderbuffer()
  try {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.bindRenderbuffer(gl.RENDERBUFFER, color)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color)
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
    const seen = stage.renderObjects(renderer, width, height)
    if (!seen) return null
    const left = Math.max(0, Math.floor((seen.left - SOFT_SHADOW_POINTS) * scale))
    const top = Math.max(0, Math.floor((seen.top - SOFT_SHADOW_POINTS) * scale))
    const right = Math.min(width, Math.ceil((seen.right + SOFT_SHADOW_POINTS) * scale))
    const bottom = Math.min(height, Math.ceil((seen.bottom + SOFT_SHADOW_POINTS) * scale))
    if (right - left < 2 || bottom - top < 2) return null
    // WHY: the snapshot runs only the calls of a batch that has ended, so the framebuffer and its picture must be on the graphics thread first. https://github.com/expo/expo/blob/main/packages/expo-gl/common/EXGLNativeContext.cpp
    context.flushEXP()
    // WHY: the iPhone module reads only the own fields of the options, so the framebuffer goes as its plain id. https://github.com/expo/expo/blob/main/packages/expo-gl/ios/EXGLContext.mm
    const shot = await GLView.takeSnapshotAsync(context, { framebuffer: { id: (frame as { id: number }).id } as never, rect: { x: left, y: height - bottom, width: right - left, height: bottom - top }, format: 'png' })
    return typeof shot.uri === 'string' ? { uri: shot.uri, left: left / scale, top: top / scale, width: (right - left) / scale, height: (bottom - top) / scale } : null
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteRenderbuffer(color)
    gl.deleteRenderbuffer(depth)
    gl.deleteFramebuffer(frame)
  }
}

const keyOf = ({ act, options }: SceneSpec) => `${act}${JSON.stringify(options ?? {})}`

function share(stage: Stage, { spec }: SceneRun) {
  stage.setFront(spec.front ?? 0)
  if (spec.objects) stage.setObjects(spec.objects)
}

/**
 * Plays the scene of the screen that is on top. One drawing surface stays for the life of the window, so the next screen has its Orbit
 * at once. It runs outside React: a new screen changes the scene with no render of the shell. A phone that cannot draw in 3D, or that
 * needs a long time to start, shows the flat Orbit at the same place.
 */
export function createDirector(view: SceneView): SceneDirector {
  const runs = new Map<object, SceneRun>()
  let surface: { gl: ExpoWebGLRenderingContext; renderer: Renderer | null } | null = null
  let playing: Playing | null = null
  let calm = false
  let paused = false
  let talking = false
  let covered = false
  let turn = 0
  let yielding: Playing | null = null
  let kept: { owner: object; key: string; layer: SceneLayer; t: number } | null = null

  const place = (now: Playing, rect: Rect | null) => { if (!now.gone) view.place(now.run.talk ? rect : null) }

  function dropStill() {
    if (!kept) return
    const { layer } = kept
    kept = null
    void view.still?.(null)
    publishScene({ live: { [layer]: false } })
  }

  function end() {
    if (!playing) return
    const { layer } = playing.run
    playing.gone = true
    playing.player?.dispose()
    if (playing.player?.drawn && surface?.renderer) {
      surface.renderer.wipe()
      surface.gl.endFrameEXP()
    }
    playing.standIn.stop()
    playing = null
    publishMoods(null)
    publishScene({ live: kept?.layer === layer ? {} : { [layer]: false }, onCreate: false })
    view.show(false)
    view.place(null)
  }

  function start(owner: object, run: SceneRun) {
    const adapter = {
      size: () => { const { width, height } = view.boxInWindow(); return { width, height } },
      measure: (name: string, index = 0) => {
        const found = now.run.measure(name, index)
        const box = view.boxInWindow()
        return found && found.width + found.height > 0 ? { ...found, left: found.left - box.left, top: found.top - box.top } : null
      },
    }
    const act = actOf(run.spec)
    const stage = new Stage({ adapter, act, mode: run.mode, paper: run.paper, still: STILL_SECOND })
    let seated = false
    const seatOf = (rect: Rect | null) => (rect && seated ? { ...rect, left: rect.left - SEATED_TALK_SHIFT } : rect)
    const standIn = new StandIn({
      adapter,
      act,
      show: (seat) => { view.flat(seat, now.run.mode) },
      place: (rect) => { place(now, seatOf(rect)) },
      home: (on) => { seated = on; if (!now.gone) publishScene({ onCreate: on }) },
    })
    const now: Playing = { owner, key: keyOf(run.spec), run, stage, standIn, player: null, gone: false }
    // WHY: a page that comes back from under a sheet goes on from the picture that a person saw last. https://developer.apple.com/design/human-interface-guidelines/modality
    const from = kept?.owner === owner && kept.key === now.key ? kept.t : 0
    playing = now
    let drawn = false
    share(stage, run)
    let lastRect: Rect | null = null
    stage.listen('orbitPlace', (rect) => { lastRect = rect; place(now, seatOf(rect)) })
    stage.listen('home', (on) => { seated = on; place(now, seatOf(lastRect)); if (!now.gone && drawn) publishScene({ onCreate: on }) })
    if (surface?.renderer) void play(now, surface.gl, surface.renderer).catch(() => { if (!now.gone) standIn.start() })
    else if (surface) standIn.start()

    async function play(mine: Playing, gl: ExpoWebGLRenderingContext, renderer: Renderer) {
      await stage.build(renderer, readHabitFile)
      if (mine.gone) return
      const flush = () => {
        gl.endFrameEXP()
        if (drawn) return
        drawn = true
        view.show(true)
        standIn.follow()
        if (standIn.on) setTimeout(() => { standIn.stop() }, SHOWN_AFTER)
        else standIn.stop()
        if (run.layer !== 'over') dropStill()
        publishScene({ live: { [run.layer]: true }, onCreate: seated })
      }
      const player = new Player({ stage, renderer, flush, from, behind: () => waitForDrawing(gl), pixels: () => pixelsOf(gl), frame: (fn) => requestAnimationFrame(fn), cancel: (id) => { cancelAnimationFrame(id) } })
      mine.player = player
      player.setCalm(calm)
      player.setPaused(paused)
      player.start()
      player.invalidate(MOVE_SECONDS)
      publishMoods({ cheer: () => { stage.cheer() }, sigh: () => { stage.sigh() } })
    }
  }

  function follow(now: Playing, run: SceneRun) {
    const { mode, paper } = now.run
    now.run = run
    if (mode !== run.mode || paper !== run.paper) now.stage.setMode(run.mode, run.paper)
    share(now.stage, run)
    now.player?.invalidate(MOVE_SECONDS)
    now.standIn.moved()
  }

  async function yieldTo(owner: object, run: SceneRun, page: Playing, gl: ExpoWebGLRenderingContext, renderer: Renderer) {
    const mine = turn
    yielding = page
    page.player?.setPaused(true)
    const picture = await stillOf(gl, renderer, page.stage, view.boxInWindow()).catch(() => null)
    if (mine !== turn) return
    if (picture && view.still) {
      kept = { owner: page.owner, key: page.key, layer: page.run.layer, t: page.stage.t }
      await view.still(picture)
      if (mine !== turn) return
    }
    yielding = null
    end()
    start(owner, run)
  }

  function settle() {
    turn += 1
    if (yielding) {
      if (playing === yielding) playing.player?.setPaused(paused)
      yielding = null
      if (kept?.owner === playing?.owner) dropStill()
    }
    const seen = [...runs].filter(([, run]) => run.layer !== (talking ? 'page' : 'conversation'))
    const top = seen.filter(([, run]) => run.layer === 'over').at(-1) ?? seen.at(-1)
    if (!top || covered) { end(); return }
    const [owner, run] = top
    if (playing?.owner === owner && playing.key === keyOf(run.spec)) follow(playing, run)
    else if (playing && run.layer === 'over' && playing.run.layer !== 'over' && playing.player?.drawn && surface?.renderer) void yieldTo(owner, run, playing, surface.gl, surface.renderer)
    else { end(); start(owner, run) }
  }

  return {
    show(owner: object, run: SceneRun) { runs.set(owner, run); settle() },
    hide(owner: object) {
      if (!runs.delete(owner)) return
      if (kept?.owner === owner) dropStill()
      settle()
    },
    attach(gl: ExpoWebGLRenderingContext) { surface = null; end(); surface = { gl, renderer: rendererOf(gl) }; settle() },
    moved() { playing?.player?.invalidate(MOVE_SECONDS); playing?.standIn.moved() },
    setCalm(next: boolean) { calm = next; playing?.player?.setCalm(next) },
    setPaused(next: boolean) { paused = next; if (playing !== yielding) playing?.player?.setPaused(next) },
    setTalking(next: boolean) { if (next !== talking) { talking = next; settle() } },
    setCovered(next: boolean) { if (next !== covered) { covered = next; settle() } },
    dispose() { runs.clear(); end(); dropStill(); surface = null },
  }
}
