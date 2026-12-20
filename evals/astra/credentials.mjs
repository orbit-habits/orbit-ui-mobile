import { constants, closeSync, existsSync, fstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

export const credentialKeys = ['ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_FREE_TOKEN', 'ORBIT_EVAL_BUDGET_TOKEN']
// The account pool of the core set (core/account-pool.mjs) holds each Pro account of the file whose key is ORBIT_EVAL_TOKEN or
// ORBIT_EVAL_TOKEN_<n>, with n from 2 to POOL_MAX. Each has the astra_eval_unmetered flag, and an attempt holds one alone.
export const POOL_MAX = 8
export const isPoolKey = (key) => /^ORBIT_EVAL_TOKEN(?:_[2-8])?$/u.test(key)
const isKnownKey = (key) => credentialKeys.includes(key) || isPoolKey(key)
let updates = Promise.resolve()
const readiness = new Map()
const credentialHistory = new Set()
const refreshes = new Map()
const refreshQueues = new Map()
const sessionRecovery = 'Recover a fresh session through the existing authentication flow, replace the private credentials file and remove its markers before the permitted rerun.'
const signInFields = ['email', 'code', 'smokeBypass']

function uncertainRefresh(failure) {
  return new Error(`TRANSIENT_INFRASTRUCTURE: ${failure} The stored refresh token may be consumed. ${sessionRecovery}`)
}

function retryableSignIn(failure) {
  return Object.assign(new Error(`TRANSIENT_INFRASTRUCTURE: ${failure}`), { retryable: true })
}

function hasSignInCredentials(account) {
  const present = signInFields.filter((field) => account?.[field] !== undefined)
  if (present.length === 0) return false
  if (present.length !== signInFields.length
    || signInFields.some((field) => typeof account[field] !== 'string' || !account[field].trim())) {
    throw new Error('Sign-in credentials require non-empty string email, code and smokeBypass fields.')
  }
  return true
}

function readFailedMarker(markerPath, credentials) {
  if (!existsSync(markerPath)) return { exists: false, keys: new Set() }
  const entries = readFileSync(markerPath, 'utf8').split(/\r?\n/u).map((line) => line.trim()).filter(Boolean)
  return { exists: true, keys: new Set(entries.length ? entries : Object.keys(credentials)) }
}

function writeFailedMarker(markerPath, keys) {
  if (keys.size === 0) {
    try { unlinkSync(markerPath) } catch (error) { if (error.code !== 'ENOENT') throw error }
    return
  }
  const temporary = `${markerPath}.${randomUUID()}`
  try {
    writeFileSync(temporary, `${[...keys].join('\n')}\n`, { mode: 0o600, flag: 'wx' })
    renameSync(temporary, markerPath)
  } finally {
    try { unlinkSync(temporary) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

async function requestSignIn(url, options, step, parseJson = false) {
  let response
  let text
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(120000) })
    text = await response.text()
  } catch {
    throw retryableSignIn(`${step} transport failed.`)
  }
  if (response.status === 408 || response.status >= 500) {
    throw retryableSignIn(`${step} returned HTTP ${response.status}.`)
  }
  if (!response.ok) throw new Error(`${step} rejected with HTTP ${response.status}.`)
  if (!parseJson) return null
  try {
    return JSON.parse(text)
  } catch {
    throw retryableSignIn(`Malformed ${step} response.`)
  }
}

async function signIn(account) {
  const origin = apiOrigin()
  const headers = {
    'Content-Type': 'application/json',
    'api-version': '2.0',
    'X-Orbit-Smoke-Bypass': account.smokeBypass,
  }
  let lastError
  for (let attempt = 0; attempt < 3; attempt++) {
    await healthyApi({ fresh: true })
    try {
      await requestSignIn(`${origin}/api/auth/send-code`, {
        method: 'POST', headers,
        body: JSON.stringify({ email: account.email, language: 'en' }),
        redirect: 'error',
      }, 'Sign-in send-code')
      const session = await requestSignIn(`${origin}/api/auth/verify-code`, {
        method: 'POST', headers,
        body: JSON.stringify({ email: account.email, code: account.code, language: 'en' }),
        redirect: 'error',
      }, 'Sign-in verify-code', true)
      if (typeof session?.token !== 'string' || !session.token.trim()
        || typeof session.refreshToken !== 'string' || !session.refreshToken.trim()) {
        throw retryableSignIn('Malformed sign-in response.')
      }
      return session
    } catch (error) {
      lastError = error
      if (!error.retryable) throw error
    }
  }
  throw lastError
}

async function requestRefresh(url, options) {
  let response
  try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(120000) }) } catch {
    throw uncertainRefresh('Refresh transport failed.')
  }
  if ([502, 503, 504].includes(response.status)) throw uncertainRefresh(`Refresh returned HTTP ${response.status}.`)
  if (!response.ok) throw new Error(`Refresh rejected with HTTP ${response.status}.`)
  try { return await response.json() } catch (error) {
    throw uncertainRefresh(error instanceof SyntaxError ? 'Malformed refresh response.' : 'Refresh transport failed.')
  }
}

async function waitForHealthyApi(origin) {
  const deadline = Date.now() + 180000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${origin}/health`, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(Math.min(60000, deadline - Date.now())),
      })
      if (response.ok) {
        const health = await response.json()
        if (health.status === 'Healthy') return health
      }
    } catch {
      // Health probes are safe to retry before submitting a rotating refresh.
    }
    const remaining = deadline - Date.now()
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(2000, remaining)))
  }
  throw new Error('API did not become Healthy within the bounded startup wait; no refresh was sent.')
}

export async function healthyApi({ fresh = false } = {}) {
  const origin = apiOrigin()
  const key = `${origin}:${process.env.ORBIT_EVAL_CREDENTIALS_FILE}`
  if (fresh || !readiness.has(key)) readiness.set(key, waitForHealthyApi(origin))
  try { return await readiness.get(key) } catch (error) { readiness.delete(key); throw error }
}

export function apiOrigin() {
  const origin = new URL(process.env.ORBIT_EVAL_BASE_URL)
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.search || origin.hash
    || origin.pathname !== '/') throw new Error('ORBIT_EVAL_BASE_URL must be an HTTPS origin without credentials or a path.')
  return origin.origin
}

export function readCredentials() {
  const path = process.env.ORBIT_EVAL_CREDENTIALS_FILE
  if (!path) throw new Error('Missing ORBIT_EVAL_CREDENTIALS_FILE.')
  let descriptor
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const status = fstatSync(descriptor)
    if (!status.isFile() || (status.mode & 0o777) !== 0o600 || status.uid !== process.getuid()) {
      throw new Error('Invalid credentials permissions.')
    }
    const credentials = JSON.parse(readFileSync(descriptor, 'utf8'))
    if (!credentials || typeof credentials !== 'object' || Array.isArray(credentials)) throw new Error('Invalid credentials format.')
    for (const account of Object.values(credentials)) {
      if (account && typeof account === 'object') {
        for (const value of Object.values(account)) {
          if (typeof value === 'string' && value.length) credentialHistory.add(value)
        }
      }
    }
    return credentials
  } catch {
    throw new Error('Credentials file must be valid JSON, owned by this user, and a regular file with mode 600.')
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

export function redactCredentials(text) {
  const secrets = Object.keys(process.env).filter(isKnownKey).map((key) => process.env[key])
  secrets.push(process.env.OPENAI_API_KEY)
  secrets.push(process.env.ORBIT_EVAL_CREDENTIALS_FILE)
  try { secrets.push(...Object.values(readCredentials()).flatMap((account) => Object.values(account))) } catch {
    // An unreadable credential file already produces a message without its contents.
  }
  for (const secret of secrets.filter((value) => typeof value === 'string' && value.length)) credentialHistory.add(secret)
  let message = text
  for (const secret of [...credentialHistory].sort((a, b) => b.length - a.length)) {
    message = message.replaceAll(secret, '[redacted]')
  }
  return message
}

export function safeFailureMessage(error) {
  return redactCredentials(error instanceof Error ? error.message : 'Unknown precondition failure.').replace(/[\r\n]/g, ' ')
}

// One update at a time in this process: the attempts of the pool run together, and the lock file below rejects a second writer.
export function updateCredentials(update, afterWrite) {
  const queued = updates.then(() => writeCredentials(update, afterWrite))
  updates = queued.catch(() => { /* The caller gets this failure from `queued`. The queue only waits, so one failed write does not stop the next one. */ })
  return queued
}

async function writeCredentials(update, afterWrite) {
  const path = process.env.ORBIT_EVAL_CREDENTIALS_FILE
  readCredentials()
  let lock
  try { lock = openSync(`${path}.lock`, 'wx', 0o600) } catch {
    throw new Error('Credentials are locked by another run; use one serial runner.')
  }
  const replacement = `${path}.${randomUUID()}`
  try {
    const credentials = readCredentials()
    const result = await update(credentials)
    writeFileSync(replacement, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    renameSync(replacement, path)
    if (afterWrite) afterWrite()
    return result
  } finally {
    try { unlinkSync(replacement) } catch (error) { if (error.code !== 'ENOENT') throw error }
    closeSync(lock)
    unlinkSync(`${path}.lock`)
  }
}

export async function refreshCredential(key) {
  if (!isKnownKey(key)) throw new Error('Unknown eval credential key.')
  const path = process.env.ORBIT_EVAL_CREDENTIALS_FILE
  const accountKey = `${path}:${key}`
  let pending = refreshes.get(accountKey)
  if (!pending) {
    const previous = refreshQueues.get(path) ?? Promise.resolve()
    const rotate = () => rotateCredential(key)
    pending = previous.then(rotate, rotate)
    refreshes.set(accountKey, pending)
    refreshQueues.set(path, pending)
  }
  try { await pending } finally {
    if (refreshes.get(accountKey) === pending) refreshes.delete(accountKey)
    if (refreshQueues.get(path) === pending) refreshQueues.delete(path)
  }
}

async function rotateCredential(key) {
  delete process.env[key]
  try {
    const path = process.env.ORBIT_EVAL_CREDENTIALS_FILE
    if (!path) throw new Error('Missing credentials file.')
    const markerPath = `${path}.refresh-failed`
    let remainingFailedKeys = null
    const token = await updateCredentials(async (credentials) => {
      const account = credentials[key]
      const canSignIn = hasSignInCredentials(account)
      const marker = readFailedMarker(markerPath, credentials)
      if (!canSignIn && marker.exists) throw uncertainRefresh('A refresh already failed.')
      let session
      if (canSignIn && marker.keys.has(key)) {
        writeFailedMarker(markerPath, marker.keys)
        session = await signIn(account)
      } else {
        if (typeof account?.refreshToken !== 'string' || !account.refreshToken.trim()) throw new Error('Missing refresh token.')
        await healthyApi()
        marker.keys.add(key)
        writeFailedMarker(markerPath, marker.keys)
        try {
          session = await requestRefresh(`${apiOrigin()}/api/auth/refresh`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'api-version': '2.0' },
            body: JSON.stringify({ refreshToken: account.refreshToken }), redirect: 'error',
          })
          if (typeof session?.token !== 'string' || !session.token.trim()
            || typeof session.refreshToken !== 'string' || !session.refreshToken.trim()) {
            throw uncertainRefresh('Malformed refresh response.')
          }
        } catch (error) {
          if (!canSignIn) throw error
          session = await signIn(account)
        }
      }
      account.refreshToken = session.refreshToken
      marker.keys.delete(key)
      remainingFailedKeys = marker.keys
      return session.token
    }, () => {
      if (remainingFailedKeys) writeFailedMarker(markerPath, remainingFailedKeys)
    })
    process.env[key] = token
  } catch (error) {
    throw new Error(`Credential refresh failed for ${key}; no chat request should run. ${safeFailureMessage(error)}`)
  }
}
