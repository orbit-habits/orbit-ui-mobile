import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { randomUUID } from 'node:crypto'
import { tsImport } from 'tsx/esm/api'
import { apiOrigin, healthyApi, readCredentials, refreshCredential, safeFailureMessage } from './credentials.mjs'
import { dateOffset, requireEvalOrigin, resetFixture } from './fixtures/reset.mjs'
import { seedOfferFixture } from './fixtures/offers.mjs'
import { restoreOfferTimeZone } from './fixtures/offer-timezone.mjs'
import { fixtureHabitTitles } from './fixtures/names.mjs'
import { accountFeatures, requireEvalAccess, requireRunPath } from './fixtures/api.mjs'
import { freshConversation, configureOffers } from './offer-context.mjs'
import { prepareCorrection } from './setup.mjs'
import { describeCase } from './latency.mjs'
import { descriptors } from './merge-reports.mjs'
import { summarize, writeReport, writeResults } from './report.mjs'
import { requireCatalogCommit, runPathOf, CHANGE_PLAN_PATH } from './trace-policy.mjs'
import { requireGrader } from './grader-preflight.mjs'
import { gradedByOutcome } from './grade-method.mjs'
import { fixtureRecords } from './core/hooks.mjs'
import { holdApiRelease, releaseApiHold } from './eval-hold.mjs'

const { buildChatClientContext } = await tsImport('../../packages/shared/src/chat/client-context.ts', import.meta.url)

let completedResults = []
let writtenResults = new Map()
let selectedCases = []
let runPath = null
const accountAccess = new Map()
const freshFreeWindows = new Set()

function persistResults(results, expectedCases, written) {
  writeResults(results, undefined, written)
  const summary = summarize(results, expectedCases, runPath)
  const completeCorpus = descriptors.every(({ id }) => summary.cases.some((entry) => entry.id === id))
  summary.gateStatus = !completeCorpus && summary.status === 'pass' ? 'incomplete' : summary.status
  return { summary, markdown: writeReport(summary) }
}

export async function beforeAll({ suite }) {
  runPath = runPathOf()
  completedResults = []
  writtenResults = new Map()
  selectedCases = suite.tests.map(describeCase)
  accountAccess.clear()
  freshFreeWindows.clear()
  persistResults(completedResults, selectedCases)
  const required = ['ORBIT_EVAL_BASE_URL', 'ORBIT_EVAL_GRADER', 'ORBIT_EVAL_CREDENTIALS_FILE']
  for (const key of new Set(required)) {
    if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`)
  }
  apiOrigin()
  requireEvalOrigin()
  if (process.env.ORBIT_EVAL_OVERDUE_DATE && !/^\d{4}-\d{2}-\d{2}$/.test(process.env.ORBIT_EVAL_OVERDUE_DATE)) throw new Error('ORBIT_EVAL_OVERDUE_DATE must be an ISO calendar date.')
  const catalog = parse(readFileSync(new URL('./catalog.yaml', import.meta.url), 'utf8'))
  const offerLists = runPath === CHANGE_PLAN_PATH ? [catalog.changePlan?.offerTools]
    : [catalog.offerTools, catalog.offerPostReadTools, catalog.offerHabitSetupTools]
  if (suite.tests.some((test) => test.metadata?.family?.startsWith('offers-'))
    && offerLists.some((list) => !list?.length)) {
    throw new Error('Regenerate the proactive tool catalogs from the evaluated API before running offer cases.')
  }
  const health = await healthyApi({ fresh: true })
  requireCatalogCommit(health.commit)
  readCredentials()
  await requireGrader(new URL('.', import.meta.url))
  await requireAccountPolicies(suite.tests)
  await warmUpAccounts(suite.tests)
  holdApiRelease({ name: 'astra', commit: health.commit })
}

async function warmUpAccounts(tests) {
  const warmed = new Set()
  for (const test of tests) {
    const key = test.vars.credentialKey
    if (warmed.has(key)) continue
    warmed.add(key)
    try {
      await resetFixture({ metadata: { ...test.metadata }, vars: structuredClone(test.vars) }, undefined, accountAccess.get(key) === true)
    } catch (error) {
      process.stderr.write(`Astra fixture warm-up unavailable for ${key}: ${safeFailureMessage(error)}\n`)
    }
  }
}

async function requireAccountPolicies(tests) {
  for (const key of new Set(tests.map((test) => test.vars.credentialKey))) {
    await refreshCredential(key)
    const features = await accountFeatures(key)
    accountAccess.set(key, requireEvalAccess(key, features))
    requireRunPath(key, features, runPath)
  }
}

export async function beforeEach({ test }) {
  delete test.vars.preconditionFailure
  delete test.vars.setupEvidence
  delete test.vars.fixtureEvidence
  delete test.vars.legacyProfileLanguage
  freshConversation(test.vars)
  configureOffers(test)
  if (test.vars.offerFamily) delete test.vars.offerExclusion
  try { return await prepareAttempt(test) } catch (error) {
    await restoreOfferTimeZone(test.vars)
    test.vars.preconditionFailure = safeFailureMessage(error)
    process.stderr.write(`Astra precondition unavailable for ${test.metadata.id}: ${test.vars.preconditionFailure}\n`)
    return { test }
  }
}

async function prepareAttempt(test) {
  requireEvalOrigin()
  await refreshCredential(test.vars.credentialKey)
  let today = new Date().toISOString().slice(0, 10)
  test.vars.accountDate = today
  process.env.ORBIT_EVAL_OVERDUE_DATE ??= dateOffset(today, -1)
  const windowKey = `${test.vars.credentialKey}:${test.metadata.id}:${today}`
  const needsFreshWindow = test.vars.preconditions?.freshFreeDailyWindow === true
  await resetFixture(test, today, accountAccess.get(test.vars.credentialKey) === true,
    needsFreshWindow && !freshFreeWindows.has(windowKey))
  if (needsFreshWindow) freshFreeWindows.add(windowKey)
  await seedOfferFixture(test, test.vars.accountDate)
  today = test.vars.accountDate
  test.vars.fixtureHabitTitles = fixtureHabitTitles(test.metadata.fixture, test.metadata.locale)
  const account = readCredentials()[test.vars.credentialKey]
  const substitutions = {
    accountDate: today,
    tomorrowDate: dateOffset(today, 1),
    accountYear: today.slice(0, 4),
    retrospectiveFrom: dateOffset(today, -29),
    habitId: account.habitId ?? process.env.ORBIT_EVAL_HABIT_ID,
    secondHabitId: account.secondHabitId ?? process.env.ORBIT_EVAL_SECOND_HABIT_ID,
    overdueDate: process.env.ORBIT_EVAL_OVERDUE_DATE,
  }
  for (const [key, offset] of [['historyFrom', -6], ['historyTo', -4], ['comparisonFrom', -3], ['comparisonTo', -1]]) {
    substitutions[key] = dateOffset(today, offset)
    substitutions[`${key}Localized`] = new Intl.DateTimeFormat(test.metadata.locale ?? 'en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${substitutions[key]}T12:00:00Z`))
  }
  const substitute = (value) => {
    if (typeof value === 'string') return value.replace(/\{([A-Za-z][^{}\s]*)\}/g, (_, key) => {
      const offset = /^accountDate(En|PtBR)?([+-]\d+)$/.exec(key)
      if (offset) {
        const date = dateOffset(substitutions.accountDate, Number(offset[2]))
        const [, month, day] = date.split('-')
        if (offset[1] === 'En') return `${month}/${day}`
        if (offset[1] === 'PtBR') return `${day}/${month}`
        return date
      }
      if (!Object.hasOwn(substitutions, key)) throw new Error(`Unknown fixture substitution: ${key}`)
      if (!substitutions[key]) throw new Error(`Missing fixture substitution: ${key}`)
      return substitutions[key]
    })
    if (Array.isArray(value)) return value.map(substitute)
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, substitute(child)]))
    return value
  }
  test.vars = substitute(test.vars)
  test.vars.clientContext ??= buildChatClientContext({ platform: test.metadata.platform ?? 'web', locale: test.metadata.locale ?? 'en' })
  if (test.vars.clientContext.supportsParts === true) {
    test.vars.clientContext = { ...buildChatClientContext({ platform: test.metadata.platform ?? 'web',
      locale: test.metadata.locale ?? 'en' }), ...test.vars.clientContext }
  }
  if (!test.vars.clientContext.locale && test.metadata.locale === 'pt-BR') test.vars.legacyProfileLanguage = 'pt-BR'
  test.vars.clientContextJson = JSON.stringify(test.vars.clientContext)
  test.vars.historyJson = JSON.stringify(test.vars.history ?? [])
  test.vars.evalRequestId = randomUUID()
  if (gradedByOutcome(test.vars)) test.vars.records = fixtureRecords(test.vars, substitutions)
  return test.vars.setup ? prepareCorrection(test) : { test }
}

export function afterEach({ result }) {
  completedResults.push(result)
  persistResults(completedResults, selectedCases, writtenResults)
}

export function afterAll({ results, suite }) {
  releaseApiHold()
  const { summary, markdown } = persistResults(results, suite.tests.map(describeCase))
  process.stdout.write(`${markdown}\n`)
  if (summary.status !== 'pass') process.exitCode = 1
}
