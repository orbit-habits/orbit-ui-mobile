import { randomUUID } from 'node:crypto'
import { apiOrigin, isPoolKey, safeFailureMessage } from '../credentials.mjs'
import { CHANGE_PLAN_FLAG, CHANGE_PLAN_PATH, RUN_PATH_VARIABLE } from '../trace-policy.mjs'

// The eval's one GUID rule. orbit-api constrains every route parameter to a GUID ({id:guid}), so a GUID segment is the
// only identifier in a route, and the graders and the report evidence read record and request ids in the same dashed form.
// `guidPattern` is the rule without its anchors, for a GUID inside a longer text.
export const guidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
export const guid = new RegExp(`^${guidPattern}$`, 'iu')

function isFixtureLog(method, path) {
  const [resource, id, action, ...remaining] = path.split('/')
  return method === 'POST' && resource === 'habits' && guid.test(id ?? '')
    && action === 'log' && remaining.length === 0
}

// The eval snapshot reads every record of the account, and under 4 parallel accounts staging answers it in more than 15 s.
export const fixtureTimeoutMs = (path) => (path === 'eval/snapshot' ? 60000 : 15000)

function canRetryTransport(method, path) {
  if (isFixtureLog(method, path)) return true
  if (['GET', 'DELETE'].includes(method)) return true
  if (method !== 'PUT') return false
  // #1822: profile setters increment a reminder version, so only verified replacement routes may retry.
  if (['calendar/selected-calendars', 'calendar/auto-sync'].includes(path)) return true
  const [resource, id, action, ...remaining] = path.split('/')
  if (!guid.test(id ?? '') || remaining.length) return false
  return (resource === 'habits' && (action === undefined || action === 'checklist'))
    || (resource === 'tags' && action === 'assign')
}

// `status` is the HTTP status of a response that the API gave; a request without a response has none.
function fixtureFailure(method, path, cause, status) {
  const route = path.split(/[?#]/u)[0].split('/').map((segment) => guid.test(segment) ? '{id}' : segment).join('/')
  return Object.assign(new Error(`Fixture API ${method} ${route} failed: ${cause}.`), status === undefined ? {} : { status })
}

export function publicApi(credentialKey) {
  return async (method, path, body, accepted = [], acceptedStatuses = []) => {
    const token = process.env[credentialKey]
    if (!token) throw new Error('Fixture requires a refreshed credential.')
    const multipart = body instanceof FormData
    const url = `${apiOrigin()}/api/${path}`
    // LogHabitCommand is idempotent with this header; replaying an unkeyed log would toggle it off.
    const replayHeaders = isFixtureLog(method, path) ? { 'Idempotency-Key': randomUUID() } : {}
    const options = {
      method, headers: { Authorization: `Bearer ${token}`, ...(multipart ? {} : { 'Content-Type': 'application/json' }), 'api-version': '2.0', ...replayHeaders },
      ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
      redirect: 'error',
    }
    let rateLimitWaits = 0
    let transportRetried = false
    while (true) {
      let response
      let text
      try {
        response = await fetch(url, { ...options, signal: AbortSignal.timeout(fixtureTimeoutMs(path)) })
        text = await response.text()
      } catch (error) {
        if (canRetryTransport(method, path) && !transportRetried) {
          transportRetried = true
          continue
        }
        throw fixtureFailure(method, path, error?.name === 'TimeoutError' ? 'timeout' : 'network')
      }
      if (response.status === 429 && rateLimitWaits < 3) {
        const retryAfter = response.headers.get('Retry-After')
        const seconds = retryAfter !== null && /^\d+$/.test(retryAfter) ? Math.min(65, Number(retryAfter)) : 60
        rateLimitWaits++
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
        continue
      }
      let payload
      try { payload = text ? JSON.parse(text) : null } catch {
        throw fixtureFailure(method, path, `non-JSON body (HTTP ${response.status})`, response.status)
      }
      if (!response.ok && !acceptedStatuses.includes(response.status) && !accepted.includes(payload?.errorCode)) {
        const errorCode = typeof payload?.errorCode === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/u.test(payload.errorCode)
          ? payload.errorCode : 'none'
        // PendingOperationRevisionResult carries its snake_case reason, such as stale_preview, in error, with no errorCode.
        const reason = errorCode === 'none' && typeof payload?.error === 'string' && /^[a-z][a-z0-9_]{0,79}$/u.test(payload.error)
          ? `, error: ${payload.error}` : ''
        throw fixtureFailure(method, path, `HTTP ${response.status} (errorCode: ${errorCode}${reason})`, response.status)
      }
      return { status: response.status, payload }
    }
  }
}

// Contract: orbit-api AiController.ConfirmPendingOperation returns ConfirmPendingOperationResponse
// (pendingOperationId, confirmationToken); execute takes that token with the same clientContext.
export async function approvePendingOperation(api, pendingId, clientContext) {
  const path = `ai/pending-operations/${pendingId}`
  const { payload } = await api('POST', `${path}/confirm?clientContext=${encodeURIComponent(JSON.stringify(clientContext))}`)
  if (payload?.pendingOperationId !== pendingId || typeof payload.confirmationToken !== 'string' || !payload.confirmationToken.trim()) {
    throw new Error('Approval confirmation lacks its bound token.')
  }
  // The token stays in memory and never enters the graded output or evidence reports.
  return api('POST', `${path}/execute`, { confirmationToken: payload.confirmationToken, clientContext })
}

// Producer: orbit-api ConfigController.GetConfig returns each flag of the account under features. A preflight reads the
// config of an account once, and each flag check below reads that one payload.
export async function accountFeatures(credentialKey) {
  try {
    return (await publicApi(credentialKey)('GET', 'config')).payload?.features
  } catch (error) {
    throw new Error(`Eval preflight failed: the flags of ${credentialKey} are unavailable; verify /api/config on staging and retry. ${safeFailureMessage(error)}`)
  }
}

const flagFailure = (procedure, credentialKey, cause) => new Error(`Eval preflight failed: ${procedure} for ${credentialKey} through /flag on staging, then verify /api/config and retry. ${cause}`)

export function requireEvalAccess(credentialKey, features) {
  const expected = isPoolKey(credentialKey)
  const enabled = features?.astra_eval_unmetered?.enabled
  if (enabled !== expected) throw flagFailure(`turn ${expected ? 'on' : 'off'} astra_eval_unmetered`, credentialKey, 'Eval allowance policy is unavailable.')
  return enabled
}

// Producer: orbit-api ProcessUserChatCommand.Handle returns the opt-in eval trace only when the account holds
// astra_eval_trace (FeatureFlagKeys.AiEvalTrace), and GET api/config resolves the same flag (FeatureFlagService.Resolve).
export function requireEvalTrace(credentialKey, features) {
  if (features?.astra_eval_trace?.enabled !== true) throw flagFailure('turn on astra_eval_trace', credentialKey, 'The eval trace flag is off.')
}

// Producer: orbit-api TurnPolicy.For resolves ChatContext.Policy from ai_change_plan (FeatureFlagKeys.AiChangePlan) in the
// flags of the account, and GET api/config resolves the same flag. The run grades each call against the lists of its path, so an
// account whose flag does not agree with that path stops the run before any chat turn.
export function requireRunPath(credentialKey, features, path) {
  const expected = path === CHANGE_PLAN_PATH
  if (features?.[CHANGE_PLAN_FLAG]?.enabled !== expected) {
    throw flagFailure(`this run measures the ${path} path (${RUN_PATH_VARIABLE}); turn ${expected ? 'on' : 'off'} ${CHANGE_PLAN_FLAG}`, credentialKey, 'The flag state does not agree with the path of the run.')
  }
}
