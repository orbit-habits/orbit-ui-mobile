/** The ids of the one-question flows. Each consumer of the flow shell passes its own. */
export const GUIDED_FLOW_IDS = [
  'habit_create',
  'habit_edit',
  'goal_create',
  'goal_edit',
  'onboarding',
  'sign_in',
  'fresh_start',
  'delete_account',
  'support_request',
  'api_key_create',
  'streak_repair',
] as const

export type GuidedFlowId = (typeof GUIDED_FLOW_IDS)[number]

/** The three events of a flow. No property holds typed text: a step is an id, a count is a number. */
export type GuidedFlowEvent =
  | { readonly name: 'guided_flow_step_viewed'; readonly properties: { flow: GuidedFlowId; step: string; step_count: number } }
  | { readonly name: 'guided_flow_completed'; readonly properties: { flow: GuidedFlowId; step_count: number; used_ai_read: boolean } }
  | { readonly name: 'guided_flow_abandoned'; readonly properties: { flow: GuidedFlowId; step: string } }

export type GuidedFlowSink = (event: GuidedFlowEvent) => void

export interface GuidedFlowTracker {
  viewed: (step: string, stepCount: number) => void
  /** Reports the flow as left. It sends once, and nothing before the first step shows. */
  abandoned: () => void
}

/** One tracker for one run of a flow. A step is reported once, so a rerender never repeats it. */
export function createGuidedFlowTracker(flow: GuidedFlowId, sink: GuidedFlowSink): GuidedFlowTracker {
  let lastStep: string | null = null
  let finished = false
  return {
    viewed(step, stepCount) {
      if (finished || step === lastStep) return
      lastStep = step
      sink({ name: 'guided_flow_step_viewed', properties: { flow, step, step_count: stepCount } })
    },
    abandoned() {
      if (finished || lastStep === null) return
      finished = true
      sink({ name: 'guided_flow_abandoned', properties: { flow, step: lastStep } })
    },
  }
}

const completedFlows = new Set<GuidedFlowId>()

/** The shell and a consumer share one fact: this flow completed. The shell reads it on unmount, so a flow that ends in its result dialog is never reported as abandoned. */
export function markGuidedFlowCompleted(flow: GuidedFlowId): void {
  completedFlows.add(flow)
}

/** Reads and clears the fact. The shell calls it once on unmount. */
export function takeGuidedFlowCompleted(flow: GuidedFlowId): boolean {
  return completedFlows.delete(flow)
}

/** Clears a stale fact when a flow starts again. */
export function resetGuidedFlowCompleted(flow: GuidedFlowId): void {
  completedFlows.delete(flow)
}

/** The flows that a person sees before an account exists. Their steps feed the count before the account. */
export const PRE_ACCOUNT_FLOWS = ['onboarding', 'sign_in'] as const satisfies readonly GuidedFlowId[]

export type PreAccountFlow = (typeof PRE_ACCOUNT_FLOWS)[number]

/** How a person got the account. The web funnel keeps it because a full page load gives a new random name. */
export const PRE_ACCOUNT_SIGN_IN_METHODS = ['google', 'apple', 'magic_code'] as const

export type PreAccountSignInMethod = (typeof PRE_ACCOUNT_SIGN_IN_METHODS)[number]

/** The three events of the count before the account. No property holds typed text, an id of a person or an email. */
export type PreAccountEvent =
  | { readonly name: 'pre_account_opened'; readonly properties: { first?: boolean } }
  | { readonly name: 'pre_account_step_viewed'; readonly properties: { flow: PreAccountFlow; step: string } }
  | { readonly name: 'pre_account_finished'; readonly properties: { method: PreAccountSignInMethod } }

const PRE_ACCOUNT_FLOW_SET: ReadonlySet<GuidedFlowId> = new Set(PRE_ACCOUNT_FLOWS)

/** Reads a step of a flow before the account as a count event. Any other event gives null. The step list stays the one of the guided flows. */
export function toPreAccountStepEvent(event: GuidedFlowEvent): PreAccountEvent | null {
  if (event.name !== 'guided_flow_step_viewed' || !PRE_ACCOUNT_FLOW_SET.has(event.properties.flow)) return null
  return { name: 'pre_account_step_viewed', properties: { flow: event.properties.flow as PreAccountFlow, step: event.properties.step } }
}

export interface PreAccountTransport {
  /** Sends one event. An instant event leaves at once, before the client stops. */
  capture: (event: PreAccountEvent, options?: { instant?: boolean }) => void
  /** Stops the client and drops what it holds in memory. */
  stop: () => void
}

export interface PreAccountSessionDeps {
  /** Reads the saved analytics choice of the device. It runs before the client exists. */
  isOptedOut: () => boolean | Promise<boolean>
  /** Tells if this is the first opening since the install. An app that cannot be installed leaves it out. */
  isFirstOpening?: () => Promise<boolean>
  /** Makes the client with a new random name. It gives null when no client can start. */
  connect: () => Promise<PreAccountTransport | null>
}

export interface PreAccountSession {
  /** Starts the count of one opening. The first event is `pre_account_opened`, unless `announce` is false. */
  open: (options?: { announce?: boolean }) => void
  step: (event: GuidedFlowEvent) => void
  /** Sends `pre_account_finished` and stops. */
  finish: (method: PreAccountSignInMethod) => void
  /** Stops with no event. A pending finish still goes out first. */
  close: () => void
}

const PRE_ACCOUNT_QUEUE_LIMIT = 24

/**
 * One count before the account. It reads the saved choice before it makes any client.
 * Events that come before the client is ready wait in order, and a finish that comes
 * first stops the client only after it sends.
 */
export function createPreAccountSession(deps: PreAccountSessionDeps): PreAccountSession {
  let generation = 0
  let active = false
  let transport: PreAccountTransport | null = null
  let finishing = false
  let queue: Array<{ event: PreAccountEvent; instant: boolean }> = []

  const send = (event: PreAccountEvent, instant: boolean) => {
    if (transport) transport.capture(event, instant ? { instant: true } : undefined)
    else if (queue.length < PRE_ACCOUNT_QUEUE_LIMIT) queue.push({ event, instant })
  }
  const stop = () => {
    generation += 1
    active = false
    finishing = false
    queue = []
    const current = transport
    transport = null
    current?.stop()
  }

  return {
    open(options) {
      if (active) return
      active = true
      const mine = ++generation
      const opened: PreAccountEvent = { name: 'pre_account_opened', properties: {} }
      if (options?.announce !== false) queue.push({ event: opened, instant: false })
      void (async () => {
        const optedOut = await Promise.resolve(deps.isOptedOut()).catch(() => true)
        if (optedOut || mine !== generation) { if (mine === generation) stop(); return }
        const first = await deps.isFirstOpening?.().catch(() => null)
        if (typeof first === 'boolean') opened.properties.first = first
        const connected = await deps.connect().catch(() => null)
        if (mine !== generation) { connected?.stop(); return }
        if (!connected) { stop(); return }
        transport = connected
        const waiting = queue
        queue = []
        for (const item of waiting) connected.capture(item.event, item.instant ? { instant: true } : undefined)
        if (finishing) stop()
      })()
    },
    step(event) {
      if (!active || finishing) return
      const mapped = toPreAccountStepEvent(event)
      if (mapped) send(mapped, false)
    },
    finish(method) {
      if (!active || finishing) return
      finishing = true
      send({ name: 'pre_account_finished', properties: { method } }, true)
      if (transport) stop()
    },
    close() {
      if (!active || finishing) return
      stop()
    },
  }
}
