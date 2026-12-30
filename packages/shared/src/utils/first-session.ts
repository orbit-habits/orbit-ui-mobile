import { z } from 'zod'
import { extractBackendErrorCode, extractBackendStatus, isNetworkUnavailableError } from './error-utils'
import { isRequestTimedOut } from './request-time-limit'
import type { PreAccountSignInMethod as Provider } from './guided-flow-events'

type Failure = 'cancelled' | 'expired' | 'timeout' | 'network' | 'duplicate' | 'rejected' | 'failed'
type Step =
  | { stage: 'first_open' | 'draft_ready' | 'screen_visible' }
  | { stage: 'provider_selected' | 'auth_success'; provider: Provider }
  | { stage: 'challenge_result'; provider: Provider; result: Failure | 'success' }
  | { stage: 'save_result'; result: Failure | 'success' | 'existing_account' | 'no_draft' }
  | { stage: 'draft_restored'; result: 'resume' | 'saved' }

const progress = z.object({
  id: z.uuid(), start: z.number(), sequence: z.int().nonnegative(), locale: z.enum(['en', 'pt-BR']),
  draft: z.boolean(), visible: z.boolean(), authenticated: z.boolean(), resumed: z.boolean(),
})
type Progress = z.infer<typeof progress>
type MaybePromise<T> = T | Promise<T>
type SaveResult = Extract<Step, { stage: 'save_result' }>['result']
export interface FirstSession {
  open(locale: string, hasDraft: boolean, screenVisible?: boolean): Promise<void>
  select(provider: Provider): Promise<void>
  challenge(provider: Provider, result: Failure | 'success'): Promise<void>
  authenticated(provider: Provider): Promise<void>
  save(result: SaveResult): Promise<void>
  stop(): Promise<void>
}

interface Options {
  read: () => MaybePromise<string | null>
  write: (value: string) => MaybePromise<void>
  optedOut: () => MaybePromise<boolean>
  exclusive?: (work: () => Promise<void>) => Promise<void>
  uuid: () => string
  platform: string
  build: string
  capture: (properties: Record<string, unknown>) => void
}

const lifetime = 30 * 60_000
const elapsedBucket = (ms: number) => ms < 10_000 ? 'under_10s' : ms < 60_000 ? '10s_to_1m' : ms < 300_000 ? '1m_to_5m' : '5m_plus'

export function firstSessionApplyResult(applied: boolean): 'success' | 'duplicate' {
  return applied ? 'success' : 'duplicate'
}

export function firstSessionFailure(error: unknown): Failure {
  const status = extractBackendStatus(error)
  const code = extractBackendErrorCode(error)
  if (error instanceof Error && 'reason' in error && ['state_mismatch', 'provider_error', 'missing_state', 'missing_code'].includes(String(error.reason))) return 'rejected'
  if (code === 'ERR_REQUEST_CANCELED') return 'cancelled'
  if (code === 'CODE_EXPIRED') return 'expired'
  if (isRequestTimedOut(error) || status === 408 || status === 504) return 'timeout'
  if (isNetworkUnavailableError(error)) return 'network'
  if (status === 409) return 'duplicate'
  if (code === 'INVALID_VERIFICATION_CODE' || (status !== undefined && status >= 400 && status < 500)) return 'rejected'
  return 'failed'
}

/** A short anonymous attempt survives a provider redirect. A terminal mark replaces its random name.
 * Persist the transition before dispatch so two callbacks cannot both claim the same completion. */
export function createFirstSession(options: Options): FirstSession {
  let queue = Promise.resolve()
  let draftSeenHere = false
  let disabled = false
  const blocked = () => disabled || options.optedOut()
  function change(update: (state: Progress, emit: (step: Step) => void) => void | 'done', locale?: string) {
    const now = Date.now()
    const work = async () => {
      if (await blocked()) return
      const raw = await options.read()
      if (raw === 'done' || (!raw && !locale)) return
      const state: Progress = raw ? progress.parse(JSON.parse(raw)) : {
        id: options.uuid(), start: now, sequence: 0, locale: locale === 'pt-BR' ? locale : 'en',
        draft: false, visible: false, authenticated: false, resumed: false,
      }
      const elapsed = now - state.start
      if (elapsed > lifetime || elapsed < 0) return options.write('done')
      const events: Step[] = []
      if (!raw) events.push({ stage: 'first_open' })
      const done = update(state, step => events.push(step)) === 'done'
      if (!events.length && !done) return
      const previous = state.sequence
      state.sequence += events.length
      await options.write(done ? 'done' : JSON.stringify(state))
      if (await blocked()) return
      events.forEach((step, index) => options.capture({
        ...step, version: 2, distinct_id: state.id, $process_person_profile: false, $geoip_disable: true,
        platform: options.platform, build: options.build, locale: state.locale,
        elapsed_bucket: elapsedBucket(elapsed), sequence: previous + index + 1,
      }))
    }
    queue = queue.then(() => options.exclusive ? options.exclusive(work) : work()).catch(() => {
      // WHY: event delivery must never block sign-in or the plan save. https://github.com/orbit-habits/orbit-tickets/issues/3251
    })
    return queue
  }

  return {
    open(locale: string, hasDraft: boolean, screenVisible = false) {
      return change((state, emit) => {
        if (state.authenticated) return
        if (hasDraft && !state.draft) {
          state.draft = true
          emit({ stage: 'draft_ready' })
        } else if (hasDraft && !draftSeenHere && !state.resumed) {
          state.resumed = true
          emit({ stage: 'draft_restored', result: 'resume' })
        }
        if (hasDraft) draftSeenHere = true
        if (screenVisible && !state.visible) {
          state.visible = true
          emit({ stage: 'screen_visible' })
        }
      }, locale)
    },
    select(provider: Provider) {
      return change((state, emit) => {
        if (!state.authenticated) emit({ stage: 'provider_selected', provider })
      })
    },
    challenge(provider: Provider, result: Failure | 'success') {
      return change((state, emit) => {
        if (!state.authenticated) emit({ stage: 'challenge_result', provider, result })
      })
    },
    authenticated(provider: Provider) {
      return change((state, emit) => {
        if (state.authenticated) {
          emit({ stage: 'challenge_result', provider, result: 'duplicate' })
          return
        }
        state.authenticated = true
        emit({ stage: 'auth_success', provider })
      })
    },
    save(result: SaveResult) {
      return change((state, emit) => {
        if (!state.authenticated) return
        emit({ stage: 'save_result', result })
        if (result === 'success' && state.draft) emit({ stage: 'draft_restored', result: 'saved' })
        if (['success', 'duplicate', 'existing_account', 'no_draft'].includes(result)) return 'done'
      })
    },
    stop() {
      disabled = true
      queue = queue.then(async () => {
        const raw = await options.read()
        if (raw && raw !== 'done' && progress.safeParse(JSON.parse(raw)).success) await options.write('done')
      }).catch(() => {
        // WHY: this session already blocks events even if local storage cannot save the stop mark. https://github.com/orbit-habits/orbit-tickets/issues/3251
      })
      return queue
    },
  }
}

/** Use the PostHog event envelope without client enrichment, account cookies or a callback referrer. */
export function firstSessionTransport(host: string, token: string, uuid: () => string): Options['capture'] {
  return (properties: Record<string, unknown>) => {
    void fetch(host + '/i/v0/e/?ip=0', {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid: uuid(), event: 'first_session_v2', properties: { ...properties, token } }),
    }).catch(() => {
      // WHY: a retry could send an anonymous event after an opt-out. https://github.com/orbit-habits/orbit-tickets/issues/3251
    })
  }
}
