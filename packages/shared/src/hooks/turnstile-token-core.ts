// WHY: the first challenge of a fresh WebView fails once, so the next run waits this long, not the 8000 ms retry-interval default https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
export const TURNSTILE_RETRY_INTERVAL_MS = 2000
/** A load of the human check that fails or answers a temporary status loads again every retry interval. The person sees the failure only when the check gives no sign for this long: each sign that the check runs again starts the time again. `elapsed_ms` counts from the load start while each bridge stage and `loading` sign starts this deadline again, so a value above 60 s is expected. */
// WHY: a sleeping Render web service answers 503 with its own loading page while it wakes, and Render puts the wake at about one minute https://render.com/docs/free
export const TURNSTILE_LOAD_DEADLINE_MS = 60_000
const TURNSTILE_DEADLINE_TICK_MS = 1000

/**
 * Runs `onDeadline` after `ms` of time that the page ran in front. A tick every second adds the time since the last tick, at most two ticks.
 * A page that a host froze (an Android WebView behind another activity) wakes with one long gap, and the gap counts as two ticks, not as the whole freeze.
 * Returns the stop function.
 */
// WHY: Android pauses a WebView whose activity is not in front, and the page gets no visibilitychange event for it https://groups.google.com/a/chromium.org/d/msg/android-webview-dev/LpBaOxxcAhY/XaOL6o3wBAAJ
// WHY: the Page Lifecycle API freezes timers of a hidden page, so a wall-clock timeout counts the frozen time https://developer.chrome.com/docs/web-platform/page-lifecycle-api
export function startActiveDeadline(ms: number, onDeadline: () => void): () => void {
  let active = 0
  let last = Date.now()
  let timer: ReturnType<typeof setTimeout>
  const tick = () => {
    const now = Date.now()
    active += Math.min(Math.max(now - last, 0), 2 * TURNSTILE_DEADLINE_TICK_MS)
    last = now
    if (active >= ms) onDeadline()
    else timer = setTimeout(tick, TURNSTILE_DEADLINE_TICK_MS)
  }
  timer = setTimeout(tick, TURNSTILE_DEADLINE_TICK_MS)
  return () => clearTimeout(timer)
}

/** The statuses a waking, overloaded or unreachable bridge host answers. The app loads the bridge again after a backoff and reports the status only when the load deadline ends first. */
// WHY: Render answers 502, 503 or 504 while a service wakes or restarts https://render.com/docs/free
// WHY: Cloudflare answers 521 when the origin refuses its connection https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-521/
// WHY: Cloudflare answers 522 when the origin times out on its connection https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-522/
// WHY: Cloudflare answers 524 when the origin gives no response in time https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/
export const TURNSTILE_BRIDGE_RETRY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504, 521, 522, 524])
const TURNSTILE_BRIDGE_BACKOFF_CAP_MS = 8000

/** The wait before the next load of the bridge: 2, 4, 8 s, then 8 s again. `retry` is the count of loads that already answered a retry status without a sign. */
export function turnstileBridgeRetryDelayMs(retry: number): number {
  return Math.min(TURNSTILE_RETRY_INTERVAL_MS * 2 ** retry, TURNSTILE_BRIDGE_BACKOFF_CAP_MS)
}

/** The height of an open challenge. The sign-in forms show nothing while the check runs and after it passes. */
// WHY: Cloudflare sizes the flexible widget at 100% width and 65px height https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/
export const TURNSTILE_CHALLENGE_HEIGHT = 65
export const TURNSTILE_CHALLENGE_HOST = 'challenges.cloudflare.com'

export type TurnstileWidgetState = 'idle' | 'loading' | 'interactive' | 'solved' | 'failed' | 'expired'

/** The bridge page tells the app each stage of Cloudflare's script load, so the app names its own deadline as the web widget does. */
export type TurnstileBridgeStage = 'script_started' | 'script_loaded'

export interface TurnstileLoadFailure {
  /** `script_deadline`: Cloudflare's script did not load in the deadline. `unsupported`: Cloudflare marked the browser as unsupported. `run_deadline`: a run of the check gave no sign in the deadline. `bridge_deadline`: the app's bridge page posted no stage in the deadline. */
  kind: 'http' | 'load' | 'script' | 'script_deadline' | 'challenge' | 'unsupported' | 'run_deadline' | 'bridge_deadline' | 'message'
  host: string
  statusCode?: number
  code?: string
  description?: string
}

interface TurnstileLoadFailureContext {
  level: 'warning'
  tags: { operation: 'turnstile_load'; kind: TurnstileLoadFailure['kind']; host: string; status_code: number | null; code: string | null }
  extra: { description: string | null; elapsed_ms: number }
  fingerprint: string[]
}

/** Reports the failures of one load of the human check: one event for each different kind, status or code, and host, with the time since the load started. */
export function createTurnstileLoadFailureReporter(
  capture: (message: string, context: TurnstileLoadFailureContext) => unknown,
): (failure: TurnstileLoadFailure) => void {
  const startedAt = Date.now()
  const reported = new Set<string>()
  return ({ kind, host, statusCode, code, description }) => {
    const cause = String(statusCode ?? code ?? '')
    const identity = [kind, cause, host].join(' ')
    if (reported.has(identity)) return
    reported.add(identity)
    capture('turnstile_load_failed', {
      level: 'warning',
      tags: { operation: 'turnstile_load', kind, host, status_code: statusCode ?? null, code: code ?? null },
      extra: { description: description ?? null, elapsed_ms: Date.now() - startedAt },
      fingerprint: ['turnstile_load_failed', kind, cause],
    })
  }
}

export interface TurnstileTokenState {
  token: string | null
  resetKey: number
  /** A press or a complete code waits for the next token. */
  waiting?: boolean
  /** The check failed or expired, so no token comes until it starts again. */
  stopped?: boolean
}

interface TokenRequest {
  state: TurnstileTokenState
  protection: { turnstileToken?: string } | null
}

export interface TurnstileTokenView extends TurnstileTokenState {
  onToken: (token: string | null) => boolean
  takeToken: () => TokenRequest['protection']
  resetToken: () => void
  waiting: boolean
  /** Keeps one send until the next token runs it, and starts a stopped check again. */
  holdSend: (send: () => void) => void
  /** Drops the held send and ends the wait. */
  dropSend: () => void
  /** Shows the wait for a code or an email link, which replaces a held send. */
  awaitCheck: () => void
  checkState: (state: TurnstileWidgetState, codeWaits: boolean) => void
}

export function createTurnstileTokenState(): TurnstileTokenState {
  return { token: null, resetKey: 0 }
}

export function receiveTurnstileToken(state: TurnstileTokenState, token: string | null): TurnstileTokenState {
  return { ...state, token }
}

export function takeTurnstileToken(state: TurnstileTokenState, siteKey: string | undefined): TokenRequest {
  if (!siteKey) return { state, protection: {} }
  if (!state.token) return { state, protection: null }
  return {
    state: { ...state, token: null, resetKey: state.resetKey + 1 },
    protection: { turnstileToken: state.token },
  }
}

export class TurnstileTokenController {
  private state = createTurnstileTokenState()
  private heldSend: (() => void) | null = null

  constructor(private readonly publish: (state: TurnstileTokenState) => void) {}

  receive = (token: string | null): void => {
    this.state = receiveTurnstileToken(this.state, token)
    this.publish(this.state)
    if (!token) return
    const send = this.heldSend
    this.dropSend()
    send?.()
  }

  clear = (): void => {
    this.dropSend()
    this.reset()
  }

  reset = (): void => {
    this.state = { ...this.state, token: null, resetKey: this.state.resetKey + 1 }
    this.publish(this.state)
  }

  holdSend = (send: () => void): void => {
    this.heldSend = send
    const stopped = this.state.stopped
    this.setWait(true, false)
    if (stopped) this.reset()
  }

  dropSend = (): void => {
    this.heldSend = null
    this.setWait(false)
  }

  awaitCheck = (): void => {
    this.heldSend = null
    this.setWait(true)
  }

  checkState = (state: TurnstileWidgetState, codeWaits: boolean): void => {
    this.setWait(this.heldSend !== null || codeWaits, state === 'failed' || state === 'expired')
  }

  private setWait(waiting: boolean, stopped = Boolean(this.state.stopped)): void {
    if (waiting === Boolean(this.state.waiting) && stopped === Boolean(this.state.stopped)) return
    this.state = { ...this.state, waiting, stopped }
    this.publish(this.state)
  }

  take = (siteKey: string | undefined): TokenRequest['protection'] => {
    const result = takeTurnstileToken(this.state, siteKey)
    if (result.state !== this.state) {
      this.state = result.state
      this.publish(this.state)
    }
    return result.protection
  }

  view(state: TurnstileTokenState, siteKey: string | undefined): TurnstileTokenView {
    return {
      ...state,
      onToken: (token) => {
        if (state.resetKey !== this.state.resetKey) return false
        this.receive(token)
        return true
      },
      takeToken: () => this.take(siteKey),
      resetToken: this.reset,
      waiting: Boolean(state.waiting) && !state.stopped,
      holdSend: this.holdSend,
      dropSend: this.dropSend,
      awaitCheck: this.awaitCheck,
      checkState: this.checkState,
    }
  }
}

export interface TurnstileTokenHookAdapters {
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
  useState: <Value>(initial: () => Value) => [Value, (next: Value) => void]
}

export function createUseTurnstileToken(adapters: TurnstileTokenHookAdapters) {
  return function useTurnstileToken(siteKey: string | undefined, isOnline: boolean): TurnstileTokenView {
    const [state, setState] = adapters.useState(createTurnstileTokenState)
    const [controller] = adapters.useState(() => new TurnstileTokenController(setState))

    adapters.useEffect(() => {
      if (!isOnline) controller.clear()
    }, [controller, isOnline])

    return controller.view(state, siteKey)
  }
}
