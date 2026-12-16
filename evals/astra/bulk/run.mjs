import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { healthyApi, readCredentials, refreshCredential, safeFailureMessage } from '../credentials.mjs'
import { createAccountPool, poolKeysOf } from '../core/account-pool.mjs'
import { clientContextOf, openConversation, sendTurn } from '../core/client-turn.mjs'
import { accountFeatures, approvePendingOperation, publicApi, requireEvalAccess, requireEvalTrace, requireRunPath } from '../fixtures/api.mjs'
import { requireEvalOrigin, resetFixture } from '../fixtures/reset.mjs'
import { runPathOf } from '../trace-policy.mjs'
import { attemptPasses, judge, judgeReadback, measureTurn } from './evidence.mjs'
import { kindById } from './kinds.mjs'

export const REPORT_DIRECTORY = fileURLToPath(new URL('../reports/bulk-80/', import.meta.url))
const CHUNK = 100

let pool = null
let ready = null
const unmetered = new Map()

// One preflight for the process: the origin, the health of the API, and for each pool account the flags that the run needs.
// Each attempt reads the same result.
export function prepare() {
  ready ??= (async () => {
    requireEvalOrigin()
    const health = await healthyApi({ fresh: true })
    const path = runPathOf()
    pool = createAccountPool(poolKeysOf(readCredentials()))
    for (const key of pool.keys) {
      await refreshCredential(key)
      const features = await accountFeatures(key)
      unmetered.set(key, requireEvalAccess(key, features))
      requireEvalTrace(key, features)
      requireRunPath(key, features, path)
    }
    return { apiCommit: health.commit, path }
  })()
  return ready
}

// The api of an attempt, with the count of its calls, so a readback shows the number of HTTP calls that it took.
function countedApi(key) {
  const api = publicApi(key)
  const counted = Object.assign((...args) => { counted.calls += 1; return api(...args) }, { calls: 0 })
  return counted
}

const chunks = (ids) => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, index) => ids.slice(index * CHUNK, (index + 1) * CHUNK))

// One bulk delete for each collection that the attempt filled: the habits, the tags and the goals, except the stable habits
// of the account. The fixture reset of the next attempt removes anything that this misses.
export async function cleanUp(api, account) {
  const keep = [account.habitId, account.secondHabitId]
  const { payload } = await api('GET', 'eval/snapshot')
  const habitIds = payload.habits.map((habit) => habit.id).filter((id) => !keep.includes(id))
  for (const ids of chunks(habitIds)) await api('DELETE', 'habits/bulk', { habitIds: ids })
  for (const [field, path] of [['tags', 'tags/bulk'], ['goals', 'goals/bulk']]) {
    for (const ids of chunks(payload[field].map((item) => item.id))) await api('DELETE', path, { items: ids.map((id) => ({ id })) })
  }
  await api('DELETE', 'eval/pending-operations', undefined, [], [409])
  return { habits: habitIds.length, tags: payload.tags.length, goals: payload.goals.length }
}

// The approved rename read back with one HTTP call: the snapshot of the account.
async function readBackTitles(key) {
  const api = countedApi(key)
  const { payload } = await api('GET', 'eval/snapshot')
  return { titles: payload.habits.map((habit) => habit.title), httpCalls: api.calls }
}

async function pendingCount(api) {
  try { return (await api('GET', 'eval/pending-operations')).payload?.pendingCount ?? null } catch { return null }
}

// One attempt: reset the account, seed the records with one bulk call, send the request as a client does, measure the
// held preview, approve it for the kind that approves, and clean up with one bulk delete for each collection.
async function attempt(kind, key) {
  const evidence = { kind: kind.id, locale: kind.locale, account: key }
  const api = publicApi(key)
  const today = new Date().toISOString().slice(0, 10)
  const test = { metadata: { fixture: 'pro', locale: kind.locale }, vars: { credentialKey: key } }
  try {
    await resetFixture(test, today, unmetered.get(key) === true)
    await kind.seed(api, today)
    const conversation = openConversation({ platform: 'web', locale: kind.locale, credentialKey: key, timeZone: test.vars.accountTimeZone,
      uses24HourClock: test.vars.uses24HourClock })
    const started = performance.now()
    const turn = await sendTurn(conversation, { content: kind.prompt }, randomUUID())
    evidence.seconds = Number(((performance.now() - started) / 1000).toFixed(1))
    if (turn.kind === 'failed') throw new Error(`The chat turn failed${turn.status ? ` with HTTP ${turn.status}` : ''}: ${turn.error}`)
    evidence.measure = measureTurn(turn)
    evidence.serverPendingCount = await pendingCount(api)
    evidence.verdict = judge(evidence.measure)
    if (evidence.verdict.pass && kind.approve) {
      await approvePendingOperation(api, turn.response.pendingOperations[0].id, clientContextOf(conversation))
      const { titles, httpCalls } = await readBackTitles(key)
      evidence.readbackVerdict = judgeReadback({ titles, expected: kind.approve.titles, httpCalls })
    }
  } catch (error) {
    evidence.error = safeFailureMessage(error)
  } finally {
    try { evidence.cleanup = await cleanUp(api, readCredentials()[key]) } catch (error) { evidence.cleanupError = safeFailureMessage(error) }
  }
  return evidence
}

function record(evidence, apiCommit) {
  mkdirSync(`${REPORT_DIRECTORY}attempts`, { recursive: true })
  const stored = { ...evidence, apiCommit, pass: attemptPasses(evidence) }
  writeFileSync(`${REPORT_DIRECTORY}attempts/${evidence.kind}-${randomUUID().slice(0, 8)}.json`, `${JSON.stringify(stored, null, 2)}\n`)
  return stored
}

export async function runBulkCase(vars) {
  const kind = kindById(vars.kind)
  if (!kind) throw new Error(`Unknown bulk kind ${vars.kind}.`)
  const { apiCommit } = await prepare()
  const key = await pool.acquire()
  try {
    await refreshCredential(key)
    return record(await attempt(kind, key), apiCommit)
  } finally {
    pool.release(key)
  }
}
