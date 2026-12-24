export const motionScenarios = [
  'tab-switch',
  'route-push',
  'route-replace',
  'sheet',
  'dialog',
  'menu',
  'toast',
  'list-enter',
  'list-exit',
  'selection',
  'success-feedback',
  'theme-change',
] as const

export type MotionScenario = (typeof motionScenarios)[number]

export type MotionNavigationIntent =
  | 'instant'
  | 'neutral'
  | 'tab'
  | 'forward'
  | 'back'
  | 'replace'
  | 'modal-close'

export type MotionBezier = readonly [number, number, number, number]

export interface MotionSpringPreset {
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
  readonly restSpeedThreshold: number
  readonly restDisplacementThreshold: number
}

export const motionEasings = {
  standard: [0.2, 0, 0, 1] as MotionBezier,
  enter: [0.16, 1, 0.3, 1] as MotionBezier,
  exit: [0.4, 0, 1, 1] as MotionBezier,
  linear: [0, 0, 1, 1] as MotionBezier,
} as const

export const motionDurations = {
  instant: 0,
  micro: 120,
  press: 150,
  conversation: 220,
  fast: 160,
  base: 220,
  slow: 280,
  route: 220,
  routeExit: 165,
  overlay: 220,
  toast: 220,
  theme: 220,
  listStagger: 36,
} as const

export const skeletonPulseIterations = 4

/** One beat of a waiting shape, in milliseconds. */
export const skeletonBeat = 1600

/** Orbit's timings, in milliseconds. The mascot reads its timing from here and nowhere else. */
export const mascotMotion = {
  blinkInterval: 4200,
  moonPeriod: 5000,
  tiltPeriod: 6000,
  ringTurn: 900,
  frameInterval: 33,
} as const

export const motionLayerTiming = {
  backdropEnterDelay: 0,
  panelEnterDelay: 0,
  panelExitLead: 0,
  contentStagger: motionDurations.listStagger,
  routeShift: 12,
  toastLift: 14,
  tabShift: 10,
  conversationShift: 12,
} as const

export const orbitalMotion = {
  press: {
    scale: 0.96,
    translateY: 0,
    duration: motionDurations.press,
  },
  elevatedPress: {
    scale: 0.98,
    translateY: -2,
    duration: motionDurations.micro,
  },
  list: {
    maxStaggerItems: 6,
    staggerMs: 40,
    initialScale: 0.985,
  },
  route: {
    backgroundTintOpacity: 0.12,
  },
} as const

export const motionSprings = {
  soft: {
    stiffness: 260,
    damping: 30 * Math.sqrt(260 / 220),
    mass: 1,
    restSpeedThreshold: 0.4,
    restDisplacementThreshold: 0.4,
  },
  snappy: {
    stiffness: 320,
    damping: 34,
    mass: 0.9,
    restSpeedThreshold: 0.6,
    restDisplacementThreshold: 0.6,
  },
  sheet: {
    stiffness: 360,
    damping: 38,
    mass: 1,
    restSpeedThreshold: 0.6,
    restDisplacementThreshold: 0.6,
  },
  completion: {
    stiffness: 380,
    damping: 37,
    mass: 0.9,
    restSpeedThreshold: 0.7,
    restDisplacementThreshold: 0.7,
  },
} as const satisfies Record<string, MotionSpringPreset>

type MotionSpringName = keyof typeof motionSprings

interface MotionFallbackPreset {
  readonly enterDuration: number
  readonly exitDuration: number
  readonly enterEasing: MotionBezier
  readonly exitEasing: MotionBezier
  readonly shift: number
  readonly scaleFrom: number
  readonly scaleTo: number
}

export interface MotionPreset {
  readonly scenario: MotionScenario
  readonly enterDuration: number
  readonly exitDuration: number
  readonly enterEasing: MotionBezier
  readonly exitEasing: MotionBezier
  readonly shift: number
  readonly scaleFrom: number
  readonly scaleTo: number
  readonly spring: MotionSpringName
  readonly reducedMotion: MotionFallbackPreset
}

export const motionPresets: Record<MotionScenario, MotionPreset> = {
  'tab-switch': {
    scenario: 'tab-switch',
    enterDuration: motionDurations.fast,
    exitDuration: motionDurations.micro,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: motionLayerTiming.tabShift,
    scaleFrom: 1,
    scaleTo: 1,
    spring: 'soft',
    reducedMotion: {
      enterDuration: motionDurations.instant,
      exitDuration: motionDurations.instant,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  'route-push': {
    scenario: 'route-push',
    enterDuration: motionDurations.route,
    exitDuration: motionDurations.routeExit,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: motionLayerTiming.routeShift,
    scaleFrom: 1,
    scaleTo: 1,
    spring: 'soft',
    reducedMotion: {
      enterDuration: 120,
      exitDuration: 90,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  'route-replace': {
    scenario: 'route-replace',
    enterDuration: motionDurations.base,
    exitDuration: motionDurations.micro,
    enterEasing: motionEasings.standard,
    exitEasing: motionEasings.exit,
    shift: 12,
    scaleFrom: 0.998,
    scaleTo: 1,
    spring: 'soft',
    reducedMotion: {
      enterDuration: 100,
      exitDuration: 70,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  sheet: {
    scenario: 'sheet',
    enterDuration: motionDurations.overlay,
    exitDuration: motionDurations.fast,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: 20,
    scaleFrom: 1,
    scaleTo: 1,
    spring: 'sheet',
    reducedMotion: {
      enterDuration: 120,
      exitDuration: 90,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  dialog: {
    scenario: 'dialog',
    enterDuration: motionDurations.overlay,
    exitDuration: motionDurations.fast,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: 16,
    scaleFrom: 0.96,
    scaleTo: 1,
    spring: 'soft',
    reducedMotion: {
      enterDuration: 110,
      exitDuration: 80,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  menu: {
    scenario: 'menu',
    enterDuration: motionDurations.fast,
    exitDuration: motionDurations.micro,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: 8,
    scaleFrom: 0.98,
    scaleTo: 1,
    spring: 'snappy',
    reducedMotion: {
      enterDuration: 80,
      exitDuration: 60,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  toast: {
    scenario: 'toast',
    enterDuration: motionDurations.toast,
    exitDuration: motionDurations.fast,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: motionLayerTiming.toastLift,
    scaleFrom: 0.98,
    scaleTo: 1,
    spring: 'snappy',
    reducedMotion: {
      enterDuration: 90,
      exitDuration: 70,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  'list-enter': {
    scenario: 'list-enter',
    enterDuration: motionDurations.base,
    exitDuration: motionDurations.micro,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: 12,
    scaleFrom: 0.992,
    scaleTo: 1,
    spring: 'soft',
    reducedMotion: {
      enterDuration: 90,
      exitDuration: 70,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  'list-exit': {
    scenario: 'list-exit',
    enterDuration: motionDurations.fast,
    exitDuration: motionDurations.fast,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: 10,
    scaleFrom: 1,
    scaleTo: 0.99,
    spring: 'soft',
    reducedMotion: {
      enterDuration: 80,
      exitDuration: 70,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  selection: {
    scenario: 'selection',
    enterDuration: motionDurations.fast,
    exitDuration: motionDurations.micro,
    enterEasing: motionEasings.standard,
    exitEasing: motionEasings.exit,
    shift: 6,
    scaleFrom: 0.97,
    scaleTo: 1,
    spring: 'snappy',
    reducedMotion: {
      enterDuration: 80,
      exitDuration: 60,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  'success-feedback': {
    scenario: 'success-feedback',
    enterDuration: motionDurations.slow,
    exitDuration: motionDurations.fast,
    enterEasing: motionEasings.enter,
    exitEasing: motionEasings.exit,
    shift: 0,
    scaleFrom: 0.92,
    scaleTo: 1,
    spring: 'completion',
    reducedMotion: {
      enterDuration: 120,
      exitDuration: 90,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
  'theme-change': {
    scenario: 'theme-change',
    enterDuration: motionDurations.theme,
    exitDuration: motionDurations.micro,
    enterEasing: motionEasings.standard,
    exitEasing: motionEasings.exit,
    shift: 0,
    scaleFrom: 1,
    scaleTo: 1,
    spring: 'soft',
    reducedMotion: {
      enterDuration: 120,
      exitDuration: 90,
      enterEasing: motionEasings.linear,
      exitEasing: motionEasings.linear,
      shift: 0,
      scaleFrom: 1,
      scaleTo: 1,
    },
  },
}

export interface ResolvedMotionPreset extends Omit<MotionPreset, 'reducedMotion'> {
  readonly reducedMotionEnabled: boolean
}

export function resolveMotionPreset(
  scenario: MotionScenario,
  prefersReducedMotion = false,
): ResolvedMotionPreset {
  const preset = motionPresets[scenario]
  if (!prefersReducedMotion) {
    return {
      ...preset,
      reducedMotionEnabled: false,
    }
  }

  return {
    ...preset,
    ...preset.reducedMotion,
    reducedMotionEnabled: true,
  }
}


export const sheetDrag = {
  dismissDistance: 96,
  dismissVelocity: 700,
  projectionSeconds: 0.15,
} as const

export function shouldDismissSheet(offset: number, velocity: number): boolean {
  return offset > 0 && (offset >= sheetDrag.dismissDistance
    || velocity >= sheetDrag.dismissVelocity
    || offset + velocity * sheetDrag.projectionSeconds >= sheetDrag.dismissDistance)
}

export interface ConversationMotion {
  readonly duration: number
  readonly changeDuration: number
  readonly shift: number
  readonly delay: number
  readonly easing: MotionBezier
}

export function resolveConversationMotion(reducedMotion: boolean, index = 0): ConversationMotion {
  const preset = resolveMotionPreset('list-enter', reducedMotion)
  return {
    duration: reducedMotion ? motionDurations.instant : motionDurations.conversation,
    changeDuration: reducedMotion ? motionDurations.instant : motionDurations.micro,
    shift: reducedMotion ? 0 : motionLayerTiming.conversationShift,
    delay: reducedMotion ? 0 : Math.min(Math.max(index, 0), orbitalMotion.list.maxStaggerItems - 1) * motionLayerTiming.contentStagger,
    easing: preset.enterEasing,
  }
}
