import { randomUUID } from 'node:crypto'
import { tsImport } from 'tsx/esm/api'
import { apiOrigin, healthyApi, readCredentials, refreshCredential, safeFailureMessage } from '../credentials.mjs'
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

function persist(results) {
  writeResults(results, run.directory)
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
  const unmetered = new Map()
  for (const key of new Set(suite.tests.map((test) => test.vars.credentialKey))) {
    await refreshCredential(key)
    const features = await accountFeatures(key)
    unmetered.set(key, requireEvalAccess(key, features))
    requireEvalTrace(key, features)
    requireRunPath(key, features, path)
  }
  run = { name, directory: `reports/core-${name}`, descriptors, k: mustPassKOf(), path, apiCommit: health.commit, unmetered, results: [] }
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

export async function beforeEach({ test }) {
  const vars = test.vars
  delete vars.preconditionFailure
  delete vars.fixtureEvidence
  delete vars.sameTitleBaseline
  try {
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

export function afterEach({ result }) {
  run.results.push(result)
  persist(run.results)
}

export function afterAll({ results }) {
  releaseApiHold()
  const { summary, markdown } = persist(results)
  process.stdout.write(`${markdown}\n`)
  if (summary.status !== 'pass') process.exitCode = 1
}
