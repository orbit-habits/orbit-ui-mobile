import { randomUUID } from 'node:crypto'
import { tsImport } from 'tsx/esm/api'
import { apiOrigin, healthyApi, isPoolKey, readCredentials, refreshCredential, safeFailureMessage } from '../credentials.mjs'
import { POOL_WAIT_VARIABLE, createAccountPool, poolKeysOf } from './account-pool.mjs'
import { requireEvalOrigin, resetFixture } from '../fixtures/reset.mjs'
import { fixtureHabitTitles } from '../fixtures/names.mjs'
import { accountFeatures, requireEvalAccess, requireEvalTrace, requireRunPath } from '../fixtures/api.mjs'
import { requireCatalogCommit, runPathOf } from '../trace-policy.mjs'
import { requireGrader } from '../grader-preflight.mjs'
import { mustPassKOf } from './corpus.mjs'
import { summarize, writeReport, writeResults } from './report.mjs'
import { holdApiRelease, releaseApiHold } from '../eval-hold.mjs'

const { buildChatClientContext } = await tsImport('../../../packages/shared/src/chat/client-context.ts', import.meta.url)

let run = null
// The accounts that the attempts of this run lease, or null when no case names a pool account.
let pool = null
const leased = new WeakSet()

function persist(results, written) {
  writeResults(results, run.directory, written)
  const summary = summarize(results, run.descriptors, { run: run.name, apiCommit: run.apiCommit, k: run.k, path: run.path })
  return { summary, markdown: writeReport(summary, run.directory) }
}

export async function beforeAll({ suite }) {
  const path = runPathOf()
  const descriptors = suite.tests.map((test) => test.metadata)
  const name = descriptors.every((descriptor) => descriptor.mustPass) ? 'must-pass'
    : descriptors.every((descriptor) => !descriptor.mustPass) ? 'other' : null
  if (!name) throw new Error('One run of the core set holds must-pass cases or other cases, never both.')
  // A rubric and a same-title card question each read through the configured grader (ORBIT_EVAL_GRADER), so each needs it before a chat turn spends.
  const graded = suite.tests.some((test) => test.vars.rubric || test.vars.core?.answer?.sameTitle)
  for (const key of ['ORBIT_EVAL_BASE_URL', 'ORBIT_EVAL_CREDENTIALS_FILE', ...(graded ? ['ORBIT_EVAL_GRADER'] : [])]) {
    if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`)
  }
  apiOrigin()
  requireEvalOrigin()
  const health = await healthyApi({ fresh: true })
  requireCatalogCommit(health.commit)
  readCredentials()
  if (graded) await requireGrader(new URL('.', import.meta.url))
  // Each card answer and each measured model call reads the eval trace, so an account without the trace flag stops the
  // run here, before any chat turn spends. So does an account whose ai_change_plan flag does not agree with the path.
  // A case of the pool kind runs in any account of the pool, so the run checks and refreshes each one.
  const unmetered = new Map()
  const selected = new Set(suite.tests.map((test) => test.vars.credentialKey))
  pool = [...selected].some(isPoolKey) ? createAccountPool(poolKeysOf(readCredentials()), { waitMs: Number(process.env[POOL_WAIT_VARIABLE]) || undefined }) : null
  for (const key of new Set([...selected].filter((selector) => !isPoolKey(selector)).concat(pool?.keys ?? []))) {
    await refreshCredential(key)
    const features = await accountFeatures(key)
    unmetered.set(key, requireEvalAccess(key, features))
    requireEvalTrace(key, features)
    requireRunPath(key, features, path)
  }
  run = { name, directory: `reports/core-${name}`, descriptors, k: mustPassKOf(), path, apiCommit: health.commit, unmetered, results: [], written: new Map() }
  persist(run.results)
  holdApiRelease({ name: `core-${name}`, commit: health.commit })
}

// The records a case names, from the fixture the reset left in the account.
export function fixtureRecords(vars, account) {
  const set = vars.sameTitleBaseline
  if (vars.restartBaseline) return { habits: vars.restartBaseline.map(({ habit }) => habit.id) }
  return set ? { parent: set.parent.id, children: set.children.map((child) => child.id), walk: account.secondHabitId }
    : { water: account.habitId, walk: account.secondHabitId, first: account.habitId, second: account.secondHabitId }
}

// An attempt leases one account until its afterEach. The `vars` of each attempt is its own object, but its nested objects
// belong to the case and its repeats, so the attempt copies `core` before it writes to it.
export async function beforeEach({ test: shared }) {
  // promptfoo gives the repeats of a case one vars object, so a lease on it would overwrite the lease of a parallel repeat.
  const test = { ...shared, vars: { ...shared.vars } }
  const vars = test.vars
  delete vars.preconditionFailure
  delete vars.fixtureEvidence
  delete vars.sameTitleBaseline
  vars.core = structuredClone(vars.core)
  try {
    if (pool && isPoolKey(vars.credentialKey)) {
      vars.credentialKey = await pool.acquire()
      leased.add(vars)
    }
    requireEvalOrigin()
    await refreshCredential(vars.credentialKey)
    vars.accountDate = new Date().toISOString().slice(0, 10)
    await resetFixture(test, vars.accountDate, run.unmetered.get(vars.credentialKey) === true)
    vars.fixtureHabitTitles = fixtureHabitTitles(test.metadata.fixture, test.metadata.locale)
    vars.clientContext = buildChatClientContext({ platform: test.metadata.platform, locale: test.metadata.locale,
      uses24HourClock: vars.uses24HourClock })
    vars.evalRequestId = randomUUID()
    vars.core.baseline = vars.fixtureEvidence.habits
    vars.core.records = fixtureRecords(vars, readCredentials()[vars.credentialKey])
  } catch (error) {
    vars.preconditionFailure = safeFailureMessage(error)
    process.stderr.write(`Core set precondition unavailable for ${test.metadata.id}: ${vars.preconditionFailure}\n`)
  }
  return { test }
}

// promptfoo calls afterEach for each attempt after its answer is graded, also for an attempt whose reset failed.
export function afterEach({ test, result }) {
  if (leased.delete(test.vars)) pool.release(test.vars.credentialKey)
  run.results.push(result)
  persist(run.results, run.written)
}

// The last write covers every attempt again, so it also redacts a credential that the run learned after an attempt.
export function afterAll({ results }) {
  releaseApiHold()
  const { summary, markdown } = persist(results)
  process.stdout.write(`${markdown}\n`)
  if (summary.status !== 'pass') process.exitCode = 1
}
