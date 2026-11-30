import type { OrbitMascotLiveSize, OrbitMascotSize, OrbitMascotSmallSize } from './OrbitMascot'

/** The Orbit mascot rig. The box, the planet, the eyes and the moon come from design/brand/orbit-mascot*.svg;
 *  a test compares them with those files. The ring is computed, because the live face tilts it.
 *  The small static face below it is a separate pixel-grid drawing, never a scaled rig. */

export const ORBIT_MASCOT_VIEW_BOX = '-210 -150 420 300'
export const ORBIT_MASCOT_BOX_WIDTH = 420
export const ORBIT_MASCOT_BOX_HEIGHT = 300
export const ORBIT_MASCOT_PLANET_RADIUS = 100
export const ORBIT_MASCOT_RING_RADIUS = 180
export const ORBIT_MASCOT_MOON_RADIUS = 17
const ORBIT_MASCOT_RING_REST_TILT_DEGREES = -18
const ORBIT_MASCOT_RING_TILT_RANGE_DEGREES = 5
const ORBIT_MASCOT_RING_OPENING = 0.29
const ORBIT_MASCOT_MOON_REST_ANGLE = 2.6
const ORBIT_MASCOT_RING_SEGMENTS = 36
const ORBIT_MASCOT_RING_OUTLINE_GROWTH = 9

export type OrbitEyeShape =
  | { readonly kind: 'fill'; readonly d: string }
  | { readonly kind: 'stroke'; readonly d: string; readonly width: number }

export interface OrbitFace {
  readonly eyes: readonly [OrbitEyeShape, OrbitEyeShape]
  /** The y of the eye centre. Only a face with pill eyes blinks. */
  readonly blinkCentreY: number | null
}

const fillEye = (d: string): OrbitEyeShape => ({ kind: 'fill', d })
const strokeEye = (d: string): OrbitEyeShape => ({ kind: 'stroke', d, width: 17 })

export const ORBIT_MASCOT_FACES = {
  parado: {
    eyes: [
      fillEye('M-46 -47C-46 -53.075 -41.075 -58 -35 -58C-28.925 -58 -24 -53.075 -24 -47L-24 -13C-24 -6.925 -28.925 -2 -35 -2C-41.075 -2 -46 -6.925 -46 -13Z'),
      fillEye('M24 -47C24 -53.075 28.925 -58 35 -58C41.075 -58 46 -53.075 46 -47L46 -13C46 -6.925 41.075 -2 35 -2C28.925 -2 24 -6.925 24 -13Z'),
    ],
    blinkCentreY: -30,
  },
  pensando: {
    eyes: [
      fillEye('M-46 -59C-46 -65.075 -41.075 -70 -35 -70C-28.925 -70 -24 -65.075 -24 -59L-24 -25C-24 -18.925 -28.925 -14 -35 -14C-41.075 -14 -46 -18.925 -46 -25Z'),
      fillEye('M24 -59C24 -65.075 28.925 -70 35 -70C41.075 -70 46 -65.075 46 -59L46 -25C46 -18.925 41.075 -14 35 -14C28.925 -14 24 -18.925 24 -25Z'),
    ],
    blinkCentreY: -42,
  },
  feliz: {
    eyes: [strokeEye('M -58 -22 Q -36 -60 -14 -22'), strokeEye('M 14 -22 Q 36 -60 58 -22')],
    blinkCentreY: null,
  },
  descansando: {
    eyes: [
      fillEye('M-57 -30C-57 -34.418 -53.418 -38 -49 -38L-23 -38C-18.582 -38 -15 -34.418 -15 -30C-15 -25.582 -18.582 -22 -23 -22L-49 -22C-53.418 -22 -57 -25.582 -57 -30Z'),
      fillEye('M15 -30C15 -34.418 18.582 -38 23 -38L49 -38C53.418 -38 57 -34.418 57 -30C57 -25.582 53.418 -22 49 -22L23 -22C18.582 -22 15 -25.582 15 -30Z'),
    ],
    blinkCentreY: null,
  },
} as const satisfies Record<string, OrbitFace>

export type OrbitMascotState = keyof typeof ORBIT_MASCOT_FACES

/** The tier of the mascot that fits a slot of `size` px: the largest tier that does not overflow it. */
export function orbitMascotSizeFor(size: number): OrbitMascotSize {
  const tiers: readonly OrbitMascotSize[] = [128, 96, 48, 24, 20, 16]
  return tiers.find((tier) => tier <= size) ?? 16
}

const ORBIT_MASCOT_LIVE_MIN_SIZE: OrbitMascotLiveSize = 48
/** The small static face draws in a 4:3 box, so its height is three quarters of its width. */
export const ORBIT_SMALL_FACE_BOX_RATIO = 3 / 4
/** The longest step the idle loop clock takes in one frame, so a late frame never jumps the loop forward. */
export const ORBIT_MASCOT_MAX_FRAME_STEP_MS = 100

/** Whether a mascot of `size` px draws the small static face, not the live rig. */
export function isOrbitMascotSmallSize(size: number): size is OrbitMascotSmallSize {
  return size < ORBIT_MASCOT_LIVE_MIN_SIZE
}

/** The drawn height of a mascot `size` px wide: the 7:5 box of the live rig, or the 4:3 box of the small face. */
export function orbitMascotHeight(size: OrbitMascotSize): number {
  return isOrbitMascotSmallSize(size) ? size * ORBIT_SMALL_FACE_BOX_RATIO : (size * ORBIT_MASCOT_BOX_HEIGHT) / ORBIT_MASCOT_BOX_WIDTH
}

/** Where the ring and the moon are at one moment of the idle loop. */
export interface OrbitMascotFrame {
  readonly ringBack: string
  readonly ringOutline: string
  readonly ringFront: string
  readonly moon: { readonly x: number; readonly y: number; readonly radius: number; readonly front: boolean }
  /** 1 is open and 0.1 is the closed point of a blink. */
  readonly blinkScale: number
  /** The width of the eyes through a ring turn. 1 at rest. */
  readonly eyeWiden: number
}

/** The widest the eyes get through the middle of a ring turn, as a factor of their rest width. */
export const ORBIT_MASCOT_TURN_EYE_WIDEN = 1.2

/** How far a ring turn has gone, from 0 to 1, `elapsed` milliseconds after it started. It eases in and out. */
export function orbitRingTurnProgress(elapsed: number, duration: number): number {
  const linear = Math.min(Math.max(elapsed / duration, 0), 1)
  return linear < 0.5 ? 2 * linear * linear : 1 - (-2 * linear + 2) ** 2 / 2
}

const toRadians = (degrees: number) => {
  'worklet'
  return (degrees * Math.PI) / 180
}

/** One half of the ring as a closed band whose width grows toward the viewer. */
export function orbitRingPath(from: number, to: number, tilt: number, opening: number, growth: number): string {
  'worklet'
  const outer: string[] = []
  const inner: string[] = []
  const point = (angle: number) => {
    const x = ORBIT_MASCOT_RING_RADIUS * Math.cos(angle)
    const y = ORBIT_MASCOT_RING_RADIUS * opening * Math.sin(angle)
    return {
      x: x * Math.cos(tilt) - y * Math.sin(tilt),
      y: x * Math.sin(tilt) + y * Math.cos(tilt),
      depth: Math.sin(angle),
    }
  }
  for (let index = 0; index <= ORBIT_MASCOT_RING_SEGMENTS; index += 1) {
    const angle = from + ((to - from) * index) / ORBIT_MASCOT_RING_SEGMENTS
    const here = point(angle)
    const ahead = point(angle + 0.001)
    const length = Math.hypot(ahead.x - here.x, ahead.y - here.y) || 1
    const normalX = -(ahead.y - here.y) / length
    const normalY = (ahead.x - here.x) / length
    const width = 24 * (0.6 + (0.4 * (here.depth + 1)) / 2) + growth * 2
    outer.push(`${(here.x + (normalX * width) / 2).toFixed(1)} ${(here.y + (normalY * width) / 2).toFixed(1)}`)
    inner.push(`${(here.x - (normalX * width) / 2).toFixed(1)} ${(here.y - (normalY * width) / 2).toFixed(1)}`)
  }
  return `M${outer.concat(inner.reverse()).join(' L')} Z`
}

const ORBIT_BLINK_CLOSE_PHASE = 0.92

function blinkScaleAt(phase: number): number {
  'worklet'
  if (phase < ORBIT_BLINK_CLOSE_PHASE) return 1
  if (phase < 0.96) return 1 - (0.9 * (phase - ORBIT_BLINK_CLOSE_PHASE)) / 0.04
  return 0.1 + (0.9 * (phase - 0.96)) / 0.04
}

export interface OrbitMascotTimings {
  readonly blinkInterval: number
  readonly moonPeriod: number
  readonly tiltPeriod: number
}

function ringTiltAt(milliseconds: number, tiltPeriod: number): number {
  'worklet'
  return toRadians(
    ORBIT_MASCOT_RING_REST_TILT_DEGREES
      + ORBIT_MASCOT_RING_TILT_RANGE_DEGREES * Math.sin((milliseconds / tiltPeriod) * Math.PI * 2),
  )
}

function moonAt(milliseconds: number, moonPeriod: number, tilt: number): { x: number; y: number; depth: number } {
  'worklet'
  const moonAngle = ORBIT_MASCOT_MOON_REST_ANGLE + (milliseconds / moonPeriod) * Math.PI * 2
  const flatX = ORBIT_MASCOT_RING_RADIUS * Math.cos(moonAngle)
  const flatY = ORBIT_MASCOT_RING_RADIUS * ORBIT_MASCOT_RING_OPENING * Math.sin(moonAngle)
  return {
    x: flatX * Math.cos(tilt) - flatY * Math.sin(tilt),
    y: flatX * Math.sin(tilt) + flatY * Math.cos(tilt),
    depth: Math.sin(moonAngle),
  }
}

/** The frame at `milliseconds` of the idle loop. Zero is the rest frame every still face draws. `turn` is the progress of a ring turn from 0 to 1: the ring and the moon make one full turn about the planet and the eyes widen through it. */
export function orbitMascotFrame(milliseconds: number, timings: OrbitMascotTimings, turn = 0): OrbitMascotFrame {
  'worklet'
  const tilt = ringTiltAt(milliseconds, timings.tiltPeriod) + turn * Math.PI * 2
  const moon = moonAt(milliseconds, timings.moonPeriod, tilt)
  const blinkPhase = (milliseconds % timings.blinkInterval) / timings.blinkInterval
  return {
    ringBack: orbitRingPath(Math.PI, Math.PI * 2, tilt, ORBIT_MASCOT_RING_OPENING, 0),
    ringOutline: orbitRingPath(0, Math.PI, tilt, ORBIT_MASCOT_RING_OPENING, ORBIT_MASCOT_RING_OUTLINE_GROWTH),
    ringFront: orbitRingPath(0, Math.PI, tilt, ORBIT_MASCOT_RING_OPENING, 0),
    moon: {
      x: Number(moon.x.toFixed(1)),
      y: Number(moon.y.toFixed(1)),
      radius: Number((ORBIT_MASCOT_MOON_RADIUS * (0.82 + (0.18 * (moon.depth + 1)) / 2)).toFixed(1)),
      front: moon.depth >= 0,
    },
    blinkScale: blinkScaleAt(blinkPhase),
    eyeWiden: Number((1 + (ORBIT_MASCOT_TURN_EYE_WIDEN - 1) * Math.sin(turn * Math.PI)).toFixed(3)),
  }
}

/** The frame an Orbit draws at `milliseconds`. A stopped Orbit keeps its pose with its eyes open, so no Orbit stops in a
 *  blink. `turn` is the progress of a ring turn from 0 to 1. */
export function orbitMascotDrawnFrame(milliseconds: number, timings: OrbitMascotTimings, running: boolean, turn = 0): OrbitMascotFrame {
  'worklet'
  const frame = orbitMascotFrame(milliseconds, timings, turn)
  return running ? frame : { ...frame, blinkScale: 1 }
}

/** The clip of the planet and the eyes: the whole drawing box with the ring outline cut out, read with the
 *  even-odd rule. The outline is a hole, not a paint, so it always shows the real surface behind the mascot:
 *  the canvas, a card, a sheet, a hover fill or a pill. */
export function orbitOutlineCutout(viewBox: string, outline: string): string {
  'worklet'
  const [x = 0, y = 0, width = 0, height = 0] = viewBox.split(' ').map(Number)
  return `M${x} ${y}H${x + width}V${y + height}H${x}Z${outline}`
}

/** The SVG matrix that closes one eye about its centre line by `scale`. */
export function orbitBlinkMatrix(scale: number, centreY: number): string {
  'worklet'
  return `matrix(1 0 0 ${scale.toFixed(3)} 0 ${(centreY * (1 - scale)).toFixed(3)})`
}

/** The small static face for 16, 20 and 24 px. Generated from design/brand/orbit-mascot-small.svg; a test compares each path with that file. */
export interface OrbitSmallFace {
  readonly viewBox: string
  readonly planet: string
  readonly ringBack: string
  readonly eyes: readonly [string, string]
  readonly ringOutline: string
  readonly ringFront: string
  readonly moon: string
}

export const ORBIT_SMALL_FACES = {
  16: {
    viewBox: '0 0 16 12',
    planet: 'M12 6C12 8.209 10.209 10 8 10C5.791 10 4 8.209 4 6C4 3.791 5.791 2 8 2C10.209 2 12 3.791 12 6Z',
    ringBack: 'M1.438 8.133L1.422 8.117L1.417 8.056L1.446 7.939L1.525 7.773L1.661 7.572L1.856 7.346L2.105 7.103L2.407 6.848L2.758 6.585L3.155 6.318L3.593 6.05L4.068 5.784L4.578 5.523L5.116 5.268L5.678 5.022L6.261 4.788L6.859 4.566L7.467 4.359L8.08 4.169L8.694 3.997L9.304 3.845L9.903 3.713L10.488 3.602L11.054 3.515L11.595 3.45L12.107 3.409L12.584 3.392L13.023 3.398L13.417 3.427L13.762 3.478L14.052 3.546L14.28 3.628L14.441 3.715L14.533 3.793L14.565 3.845L14.562 3.867L15.704 3.498L15.53 3.177L15.283 2.924L14.991 2.737L14.666 2.601L14.31 2.504L13.921 2.44L13.498 2.403L13.042 2.391L12.553 2.405L12.034 2.442L11.487 2.502L10.915 2.585L10.322 2.689L9.713 2.814L9.09 2.96L8.459 3.124L7.824 3.305L7.189 3.503L6.559 3.716L5.938 3.943L5.331 4.181L4.742 4.43L4.175 4.687L3.634 4.95L3.123 5.219L2.646 5.492L2.204 5.767L1.8 6.044L1.438 6.321L1.118 6.599L0.841 6.88L0.61 7.168L0.427 7.468L0.3 7.79L0.249 8.14L0.296 8.502Z',
    eyes: ['M5 4C5 3.448 5.448 3 6 3C6.552 3 7 3.448 7 4L7 5C7 5.552 6.552 6 6 6C5.448 6 5 5.552 5 5Z', 'M9 4C9 3.448 9.448 3 10 3C10.552 3 11 3.448 11 4L11 5C11 5.552 10.552 6 10 6C9.448 6 9 5.552 9 5Z'],
    ringOutline: 'M11.173 8.435L11.326 8.222L11.464 8L11.587 7.769L11.696 7.531L11.788 7.286L11.864 7.035L11.923 6.78L11.966 6.522L11.991 6.262L12 6L11.991 5.738L11.966 5.478L11.945 5.351L11.581 5.542L11.088 5.782L10.566 6.018L10.02 6.248L9.455 6.469L8.875 6.681L8.286 6.88L7.692 7.065L7.099 7.235L6.511 7.388L5.935 7.522L5.374 7.638L4.834 7.734L4.426 7.793L4.536 8L4.674 8.222L4.827 8.435L4.993 8.637L5.172 8.828L5.363 9.007L5.565 9.173L5.778 9.326L6 9.464L6.231 9.587L6.469 9.696L6.714 9.788L6.913 9.848L7.095 9.808L7.748 9.644L8.404 9.46L9.058 9.257L9.707 9.037L10.346 8.8L10.97 8.549L11.141 8.474Z',
    ringFront: 'M14.562 3.867L14.551 3.883L14.532 3.932L14.484 4.029L14.389 4.17L14.242 4.346L14.039 4.547L13.783 4.766L13.477 4.998L13.123 5.24L12.725 5.486L12.286 5.736L11.812 5.985L11.305 6.232L10.77 6.474L10.211 6.71L9.634 6.936L9.042 7.152L8.44 7.355L7.835 7.544L7.229 7.718L6.629 7.874L6.038 8.012L5.463 8.13L4.908 8.228L4.377 8.306L3.876 8.361L3.409 8.396L2.981 8.409L2.597 8.401L2.261 8.374L1.979 8.331L1.756 8.276L1.597 8.217L1.501 8.168L1.457 8.14L1.438 8.133L0.296 8.502L0.449 8.838L0.683 9.116L0.971 9.331L1.298 9.495L1.66 9.619L2.057 9.709L2.489 9.769L2.955 9.801L3.454 9.807L3.984 9.787L4.541 9.742L5.123 9.672L5.726 9.578L6.346 9.461L6.978 9.322L7.618 9.162L8.261 8.981L8.904 8.782L9.541 8.565L10.167 8.333L10.78 8.087L11.373 7.828L11.943 7.558L12.485 7.28L12.997 6.994L13.475 6.703L13.915 6.408L14.316 6.11L14.674 5.81L14.988 5.507L15.256 5.202L15.476 4.889L15.644 4.565L15.75 4.222L15.777 3.859L15.704 3.498Z',
    moon: 'M3.484 9.052C3.484 9.743 2.925 10.302 2.234 10.302C1.544 10.302 0.984 9.743 0.984 9.052C0.984 8.362 1.544 7.802 2.234 7.802C2.925 7.802 3.484 8.362 3.484 9.052Z',
  },
  20: {
    viewBox: '0 0 20 15',
    planet: 'M15 7.5C15 10.261 12.761 12.5 10 12.5C7.239 12.5 5 10.261 5 7.5C5 4.739 7.239 2.5 10 2.5C12.761 2.5 15 4.739 15 7.5Z',
    ringBack: 'M1.631 10.22L1.61 10.183L1.606 10.091L1.647 9.932L1.752 9.716L1.93 9.457L2.18 9.168L2.5 8.858L2.885 8.534L3.333 8.2L3.837 7.862L4.394 7.522L4.998 7.185L5.645 6.854L6.328 6.531L7.042 6.22L7.781 5.922L8.539 5.641L9.311 5.379L10.089 5.138L10.868 4.919L11.64 4.726L12.401 4.558L13.143 4.417L13.861 4.305L14.548 4.223L15.198 4.17L15.805 4.147L16.363 4.154L16.866 4.19L17.306 4.253L17.678 4.34L17.974 4.444L18.186 4.557L18.313 4.661L18.363 4.737L18.369 4.78L19.701 4.349L19.489 3.957L19.187 3.647L18.827 3.415L18.424 3.246L17.979 3.124L17.492 3.042L16.96 2.995L16.385 2.98L15.769 2.995L15.113 3.041L14.422 3.117L13.699 3.221L12.95 3.352L12.179 3.51L11.392 3.693L10.593 3.9L9.79 4.13L8.986 4.381L8.189 4.65L7.404 4.937L6.637 5.238L5.892 5.553L5.175 5.878L4.492 6.212L3.847 6.553L3.243 6.898L2.686 7.246L2.178 7.596L1.721 7.946L1.319 8.296L0.973 8.65L0.685 9.009L0.458 9.383L0.303 9.781L0.241 10.21L0.299 10.651Z',
    eyes: ['M7 5.5C7 4.948 7.448 4.5 8 4.5C8.552 4.5 9 4.948 9 5.5L9 6.5C9 7.052 8.552 7.5 8 7.5C7.448 7.5 7 7.052 7 6.5Z', 'M11 5.5C11 4.948 11.448 4.5 12 4.5C12.552 4.5 13 4.948 13 5.5L13 6.5C13 7.052 12.552 7.5 12 7.5C11.448 7.5 11 7.052 11 6.5Z'],
    ringOutline: 'M14.157 10.278L14.33 10L14.484 9.711L14.619 9.413L14.735 9.107L14.83 8.794L14.904 8.475L14.957 8.153L14.989 7.827L15 7.5L14.989 7.173L14.965 6.927L14.631 7.102L14.001 7.41L13.335 7.712L12.638 8.006L11.917 8.289L11.178 8.558L10.427 8.812L9.669 9.049L8.913 9.265L8.163 9.46L7.427 9.631L6.711 9.779L6.02 9.9L5.646 9.954L5.67 10L5.843 10.278L6.033 10.544L6.241 10.797L6.464 11.036L6.703 11.259L6.956 11.467L7.222 11.657L7.5 11.83L7.789 11.984L8.087 12.119L8.356 12.221L8.805 12.122L9.626 11.915L10.452 11.684L11.276 11.428L12.093 11.15L12.897 10.852L13.683 10.537L14.103 10.354Z',
    ringFront: 'M18.369 4.78L18.36 4.818L18.335 4.895L18.271 5.03L18.148 5.218L17.957 5.448L17.697 5.707L17.37 5.989L16.979 6.287L16.528 6.595L16.022 6.91L15.465 7.228L14.862 7.546L14.218 7.86L13.538 8.168L12.829 8.468L12.096 8.756L11.344 9.03L10.581 9.288L9.812 9.528L9.043 9.748L8.28 9.946L7.531 10.121L6.8 10.271L6.094 10.395L5.419 10.492L4.782 10.562L4.187 10.605L3.641 10.621L3.15 10.61L2.72 10.574L2.357 10.517L2.068 10.443L1.858 10.364L1.727 10.293L1.662 10.246L1.631 10.22L0.299 10.651L0.485 11.06L0.773 11.399L1.128 11.664L1.534 11.866L1.985 12.019L2.482 12.131L3.024 12.206L3.611 12.245L4.239 12.252L4.907 12.226L5.611 12.168L6.345 12.079L7.107 11.96L7.889 11.812L8.687 11.636L9.496 11.432L10.31 11.204L11.122 10.952L11.927 10.679L12.719 10.385L13.492 10.074L14.242 9.748L14.962 9.408L15.648 9.057L16.295 8.697L16.898 8.33L17.453 7.959L17.958 7.584L18.409 7.207L18.804 6.828L19.14 6.446L19.415 6.057L19.624 5.655L19.756 5.233L19.79 4.79L19.701 4.349Z',
    moon: 'M4.197 11.366C4.197 12.195 3.525 12.866 2.697 12.866C1.868 12.866 1.197 12.195 1.197 11.366C1.197 10.538 1.868 9.866 2.697 9.866C3.525 9.866 4.197 10.538 4.197 11.366Z',
  },
  24: {
    viewBox: '0 0 24 18',
    planet: 'M18 9C18 12.314 15.314 15 12 15C8.686 15 6 12.314 6 9C6 5.686 8.686 3 12 3C15.314 3 18 5.686 18 9Z',
    ringBack: 'M1.824 12.308L1.797 12.248L1.795 12.126L1.848 11.925L1.98 11.658L2.199 11.342L2.505 10.99L2.895 10.613L3.364 10.219L3.907 9.815L4.52 9.405L5.195 8.994L5.928 8.586L6.712 8.185L7.54 7.794L8.405 7.417L9.301 7.057L10.22 6.717L11.155 6.399L12.098 6.106L13.041 5.842L13.977 5.606L14.899 5.403L15.799 5.232L16.669 5.096L17.501 4.996L18.289 4.931L19.026 4.903L19.703 4.91L20.314 4.953L20.851 5.028L21.305 5.133L21.668 5.261L21.931 5.399L22.092 5.529L22.162 5.629L22.176 5.692L23.698 5.2L23.449 4.738L23.092 4.37L22.664 4.094L22.182 3.891L21.649 3.744L21.062 3.645L20.422 3.587L19.729 3.568L18.984 3.586L18.192 3.641L17.357 3.731L16.484 3.856L15.578 4.015L14.645 4.205L13.693 4.427L12.728 4.677L11.756 4.955L10.784 5.258L9.82 5.584L8.871 5.93L7.942 6.295L7.042 6.676L6.176 7.07L5.35 7.474L4.57 7.886L3.841 8.304L3.168 8.725L2.555 9.148L2.005 9.57L1.521 9.994L1.105 10.419L0.76 10.851L0.49 11.298L0.306 11.772L0.232 12.279L0.302 12.8Z',
    eyes: ['M9 6C9 5.448 9.448 5 10 5C10.552 5 11 5.448 11 6L11 8C11 8.552 10.552 9 10 9C9.448 9 9 8.552 9 8Z', 'M13 6C13 5.448 13.448 5 14 5C14.552 5 15 5.448 15 6L15 8C15 8.552 14.552 9 14 9C13.448 9 13 8.552 13 8Z'],
    ringOutline: 'M17.196 12L17.381 11.654L17.543 11.296L17.682 10.929L17.796 10.553L17.885 10.171L17.949 9.783L17.987 9.392L18 9L17.987 8.608L17.977 8.507L17.681 8.663L16.914 9.038L16.104 9.406L15.256 9.764L14.38 10.108L13.481 10.436L12.567 10.745L11.647 11.032L10.727 11.295L9.815 11.532L8.919 11.74L8.047 11.919L7.207 12.067L6.875 12.114L7.011 12.333L7.24 12.653L7.489 12.956L7.757 13.243L8.044 13.511L8.347 13.76L8.667 13.989L9 14.196L9.346 14.381L9.704 14.543L9.823 14.588L10.515 14.435L11.505 14.186L12.5 13.907L13.494 13.598L14.479 13.264L15.449 12.905L16.396 12.524L17.046 12.241Z',
    ringFront: 'M22.176 5.692L22.168 5.752L22.138 5.858L22.058 6.031L21.906 6.266L21.672 6.549L21.355 6.868L20.957 7.212L20.481 7.575L19.934 7.951L19.319 8.334L18.643 8.721L17.912 9.107L17.131 9.488L16.307 9.863L15.447 10.226L14.558 10.575L13.647 10.908L12.722 11.221L11.789 11.512L10.857 11.778L9.932 12.018L9.023 12.229L8.137 12.411L7.28 12.561L6.462 12.679L5.688 12.763L4.965 12.815L4.302 12.833L3.704 12.818L3.18 12.774L2.736 12.703L2.38 12.611L2.119 12.511L1.953 12.418L1.866 12.351L1.824 12.308L0.302 12.8L0.522 13.282L0.863 13.683L1.285 13.996L1.77 14.237L2.31 14.42L2.907 14.553L3.56 14.642L4.267 14.689L5.025 14.697L5.831 14.665L6.68 14.594L7.568 14.486L8.487 14.342L9.433 14.162L10.397 13.949L11.375 13.703L12.358 13.427L13.339 13.123L14.313 12.792L15.27 12.438L16.205 12.062L17.111 11.667L17.982 11.257L18.81 10.833L19.592 10.399L20.32 9.957L20.991 9.509L21.6 9.058L22.144 8.604L22.62 8.149L23.024 7.69L23.354 7.225L23.604 6.746L23.762 6.244L23.803 5.72L23.698 5.2Z',
    moon: 'M4.909 13.68C4.909 14.647 4.126 15.43 3.159 15.43C2.193 15.43 1.409 14.647 1.409 13.68C1.409 12.714 2.193 11.93 3.159 11.93C4.126 11.93 4.909 12.714 4.909 13.68Z',
  },
} as const satisfies Record<number, OrbitSmallFace>

/** The y of the eye centre of each small face: the middle of its pill eyes. */
export const ORBIT_SMALL_FACE_EYE_CENTRE_Y = { 16: 4.5, 20: 6, 24: 7 } as const satisfies Record<OrbitMascotSmallSize, number>

/** The centre and the radius of the drawn moon of each small face. */
export const ORBIT_SMALL_FACE_MOON = {
  16: { x: 2.234, y: 9.052, radius: 1.25 },
  20: { x: 2.697, y: 11.366, radius: 1.5 },
  24: { x: 3.159, y: 13.68, radius: 1.75 },
} as const satisfies Record<OrbitMascotSmallSize, { readonly x: number; readonly y: number; readonly radius: number }>

/** The timings of the small face read motion: the idle loop timings and the ring turn. */
export interface OrbitSmallFaceTimings extends OrbitMascotTimings {
  readonly ringTurn: number
}

/** One moment of the small face read motion, as SVG matrices on the drawn paths of `ORBIT_SMALL_FACES`. */
export interface OrbitSmallFaceFrame {
  /** Turns the ring halves and the ring outline about the planet centre. */
  readonly ring: string
  /** Moves the moon along the ring from its drawn position. */
  readonly moon: string
  /** Below zero depth the moon passes behind the planet. */
  readonly moonFront: boolean
  /** Closes both eyes about their centre line. */
  readonly eyes: string
}

/** An SVG matrix as its six numbers `a b c d e f`, each to 3 decimals. */
export type OrbitSvgMatrix = readonly [number, number, number, number, number, number]

/** One moment of the small face read motion as numbers: the native `matrix` prop of an animated mobile path. */
export interface OrbitSmallFaceMatrices {
  readonly ring: OrbitSvgMatrix
  readonly moon: OrbitSvgMatrix
  readonly moonFront: boolean
  readonly eyes: OrbitSvgMatrix
}

function matrix(a: number, b: number, c: number, d: number, e: number, f: number): OrbitSvgMatrix {
  'worklet'
  const round = (value: number) => Number(value.toFixed(3)) + 0
  return [round(a), round(b), round(c), round(d), round(e), round(f)]
}

function matrixText(values: OrbitSvgMatrix): string {
  'worklet'
  return `matrix(${values.join(' ')})`
}

function smallFaceTurnShare(size: OrbitMascotSmallSize): number {
  const face = ORBIT_SMALL_FACES[size]
  const width = size
  const height = size * ORBIT_SMALL_FACE_BOX_RATIO
  const numbers = `${face.ringBack} ${face.ringFront} ${face.ringOutline}`.match(/-?[\d.]+/g)!.map(Number)
  const fits = (turn: number) => numbers.every((_value, index) => {
    if (index % 2 === 1) return true
    const x = numbers[index]! - width / 2
    const y = numbers[index + 1]! - height / 2
    const turnedX = width / 2 + x * Math.cos(turn) - y * Math.sin(turn)
    const turnedY = height / 2 + x * Math.sin(turn) + y * Math.cos(turn)
    return turnedX >= 0 && turnedX <= width && turnedY >= 0 && turnedY <= height
  })
  const fullTurn = toRadians(ORBIT_MASCOT_RING_TILT_RANGE_DEGREES)
  let share = 1
  while (share > 0 && !(fits(fullTurn * share) && fits(-fullTurn * share))) share -= 0.01
  return share
}

const SMALL_FACE_TURN_SHARES = { 16: smallFaceTurnShare(16), 20: smallFaceTurnShare(20), 24: smallFaceTurnShare(24) } as const satisfies Record<OrbitMascotSmallSize, number>

/** The small face read motion `milliseconds` after the read starts. The live rig needs 40 px or more, so the 16 to
 *  24 px face moves its drawn paths instead: the moon orbits the ring once per ring turn and passes behind the planet,
 *  the ring tilts as it does in the idle loop but never past the box, and the eyes blink at once and then at the blink interval. The planet
 *  does not move. Zero is the drawn face.
 *  The drawn ring reaches the edges of the box and the moon is wider than the ring, so at the two ends of the ring the
 *  moon moves in toward the planet until its whole disc is inside the box. It stays on the ring band there. */
export function orbitSmallFaceFrame(milliseconds: number, size: OrbitMascotSmallSize, timings: OrbitSmallFaceTimings): OrbitSmallFaceFrame {
  'worklet'
  const frame = orbitSmallFaceMatrices(milliseconds, size, timings)
  return { ring: matrixText(frame.ring), moon: matrixText(frame.moon), moonFront: frame.moonFront, eyes: matrixText(frame.eyes) }
}

/** `orbitSmallFaceFrame` as the numbers of each matrix. */
export function orbitSmallFaceMatrices(milliseconds: number, size: OrbitMascotSmallSize, timings: OrbitSmallFaceTimings): OrbitSmallFaceMatrices {
  'worklet'
  const width = size
  const height = size * ORBIT_SMALL_FACE_BOX_RATIO
  const centreX = width / 2
  const centreY = height / 2
  const drawn = ORBIT_SMALL_FACE_MOON[size]
  const restTilt = ringTiltAt(0, timings.tiltPeriod)
  const turn = (ringTiltAt(milliseconds, timings.tiltPeriod) - restTilt) * SMALL_FACE_TURN_SHARES[size]
  const rest = moonAt(0, timings.ringTurn, restTilt)
  const moon = moonAt(milliseconds, timings.ringTurn, restTilt + turn)
  const scale = Math.hypot(drawn.x - centreX, drawn.y - centreY) / Math.hypot(rest.x, rest.y)
  const orbitX = drawn.x - rest.x * scale
  const orbitY = drawn.y - rest.y * scale
  const offsetX = moon.x * scale
  const offsetY = moon.y * scale
  const inside = Math.min(
    1,
    offsetX < 0 ? (orbitX - drawn.radius) / -offsetX : (width - drawn.radius - orbitX) / (offsetX || 1),
    offsetY < 0 ? (orbitY - drawn.radius) / -offsetY : (height - drawn.radius - orbitY) / (offsetY || 1),
  )
  const cos = Math.cos(turn)
  const sin = Math.sin(turn)
  const blinkPhase = ((milliseconds + ORBIT_BLINK_CLOSE_PHASE * timings.blinkInterval) % timings.blinkInterval) / timings.blinkInterval
  const blink = blinkScaleAt(blinkPhase)
  return {
    ring: matrix(cos, sin, -sin, cos, centreX - centreX * cos + centreY * sin, centreY - centreX * sin - centreY * cos),
    moon: matrix(1, 0, 0, 1, orbitX + offsetX * inside - drawn.x, orbitY + offsetY * inside - drawn.y),
    moonFront: moon.depth >= 0,
    eyes: matrix(1, 0, 0, blink, 0, ORBIT_SMALL_FACE_EYE_CENTRE_Y[size] * (1 - blink)),
  }
}

/** The most the eyes travel toward a control, in rig units. The planet radius is 100, so the pills stay inside it. */
export const ORBIT_EYE_TRAVEL = { x: 14, y: 9 } as const

export type OrbitShownState = 'parado' | 'olhando' | 'pensando' | 'feliz' | 'descansando'

/** The state `data-orbit-state` exposes. Priority: descansando, pensando, feliz, olhando, parado. */
export function resolveOrbitShownState(
  state: 'parado' | 'pensando' | 'feliz' | 'descansando',
  lookAt: { readonly x: number; readonly y: number } | null | undefined,
): OrbitShownState {
  return state === 'parado' && lookAt ? 'olhando' : state
}

/** The eye shift toward the target. Reduced motion draws no eye travel. */
export function orbitEyeOffset(
  lookAt: { readonly x: number; readonly y: number } | null | undefined,
  reducedMotion: boolean,
): { readonly x: number; readonly y: number } {
  if (!lookAt || reducedMotion) return { x: 0, y: 0 }
  const clamp = (value: number) => Math.max(-1, Math.min(1, value))
  return { x: clamp(lookAt.x) * ORBIT_EYE_TRAVEL.x, y: clamp(lookAt.y) * ORBIT_EYE_TRAVEL.y }
}

const ORBIT_LOOK_REACH = 160

/** The look vector from the mascot centre to a control centre, each axis from -1 to 1. */
export function orbitLookVector(
  mascotCentre: { readonly x: number; readonly y: number },
  targetCentre: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  const clamp = (value: number) => Math.max(-1, Math.min(1, value))
  return {
    x: clamp((targetCentre.x - mascotCentre.x) / ORBIT_LOOK_REACH),
    y: clamp((targetCentre.y - mascotCentre.y) / ORBIT_LOOK_REACH),
  }
}
