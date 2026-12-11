import { ATTEMPTS_PER_CASE } from '../attempts.mjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { parse, stringify } from 'yaml'
import { beforeAll, beforeEach } from '../hooks.mjs'
import { resetFixture } from '../fixtures/reset.mjs'
import { READ_LATENCY_BUDGET_MILLISECONDS } from '../latency.mjs'
import { offlineCredentials, refreshResponse } from './fixtures/credentials.mjs'
import { chatResponse, toolCall, traceTiming, turnTiming } from './fixtures/producer.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const configuration = parse(readFileSync(resolve(root, 'promptfooconfig.yaml'), 'utf8'))
const { apiCommit, tools: catalog } = parse(readFileSync(resolve(root, 'catalog.yaml'), 'utf8'))
const scenarios = parse(readFileSync(resolve(root, 'scenarios.yaml'), 'utf8'))
const cli = resolve(root, 'node_modules/promptfoo/dist/src/entrypoint.js')
const scratch = []
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })

describe('real promptfoo CLI with an offline provider', () => {
  it.each([
    [false, 'pass', undefined], [true, 'incomplete', undefined],
    [false, 'fail', 'prose-first'], [false, 'pass', 'block-only'], [false, 'fail', 'repeated-figure'],
    [false, 'fail', 'slow-latency'], [false, 'fail', 'missing-timing'],
    [false, 'incomplete', 'missing-composition'], [false, 'incomplete', 'skipped-composition'],
    [false, 'fail', 'unrenderable'],
  ])('runs the production assertions and pass^k reporter; noTrace=%s, status=%s, mode=%s', (noTrace, status, responseMode) => {
    offlineCredentials()
    const directory = mkdtempSync(resolve(tmpdir(), 'astra-eval-'))
    scratch.push(directory)
    const configPath = resolve(directory, 'config.yaml')
    const assertions = configuration.defaultTest.assert.filter((assertion) => responseMode !== 'missing-composition' || assertion.metric !== 'composition').map((assertion) => ({
      ...assertion, ...(assertion.transform?.startsWith('file://')
        ? { transform: assertion.transform.replace('file://', `file://${root}/`) } : {}), ...(responseMode === 'skipped-composition' && assertion.metric === 'composition'
        ? { value: "({ pass: true, score: 1, reason: 'Calibration skip.', metadata: { skipped: true } })" } : assertion.type === 'javascript'
        ? { value: assertion.value.replace('file://', `file://${root}/`) } : {}),
    }))
    writeFileSync(configPath, stringify({
      ...configuration,
      providers: [{ id: `file://${root}/__tests__/fixtures/target.mjs`, config: { tools: catalog } }],
      defaultTest: { vars: configuration.defaultTest.vars, assert: assertions, options: { provider: `file://${root}/__tests__/fixtures/grader.mjs` } },
      tests: [{ description: 'Offline Water case', metadata: { id: 'offline-water', fixture: 'pro', locale: 'en' }, vars: {
        input: 'Mark Water done', credentialKey: 'ORBIT_EVAL_TOKEN', noTrace, responseMode,
        clientContext: {}, composition: { mode: 'fallback' },
        ...(responseMode && ['prose-first', 'block-only', 'repeated-figure', 'slow-latency', 'missing-timing', 'unrenderable'].includes(responseMode) ? {
          clientContext: { supportsParts: true, partKinds: ['habitList'], supportsHabitListCard: true }, composition: { mode: 'data', kinds: ['habitList'] },
        } : {}), rubric: 'Describe Water only.',
      } }],
      extensions: [`file://${root}/hooks.mjs:beforeEach`, `file://${root}/hooks.mjs:afterAll`],
    }))
    const run = spawnSync(process.execPath, ['--import', resolve(root, '__tests__/fixtures/auth-preload.mjs'), cli, 'eval', '--config', configPath, '-o', resolve(directory, 'promptfoo.json'), '--no-write', '--no-share', '--no-cache', '--no-table', '--filter-metadata', 'id=offline-water'], {
      cwd: directory, encoding: 'utf8', timeout: 180000,
      env: { ...process.env, ORBIT_EVAL_BASE_URL: 'https://orbit-api-staging-uqu2.onrender.com', PROMPTFOO_CONFIG_DIR: resolve(directory, '.promptfoo'),
        PROMPTFOO_DISABLE_TELEMETRY: '1', PROMPTFOO_DISABLE_SHARING: '1' },
    })
    const summaryPath = resolve(directory, 'reports/summary.json')
    expect(run.error, run.stdout + run.stderr).toBeUndefined()
    expect(existsSync(summaryPath), run.stdout + run.stderr).toBe(true)
    const summary = JSON.parse(readFileSync(summaryPath, 'utf8'))
    if (status !== 'pass') expect(run.status, run.stdout + run.stderr).not.toBe(0)
    else expect(run.status, run.stdout + run.stderr).toBe(0)
    expect(summary.status).toBe(status)
    if (['slow-latency', 'missing-timing'].includes(responseMode)) {
      expect(summary.cases[0]).toMatchObject({ passed: ATTEMPTS_PER_CASE, latency: { status: 'fail' } })
    }
    if (status === 'pass') expect(summary.gateStatus).toBe('incomplete')
    expect(summary.cases[0]).toMatchObject({ attempts: ATTEMPTS_PER_CASE, passed: noTrace || ['prose-first', 'repeated-figure', 'unrenderable'].includes(responseMode) ? 0 : ATTEMPTS_PER_CASE, skipped: responseMode === 'skipped-composition' ? ATTEMPTS_PER_CASE : 0, unavailable: noTrace ? ATTEMPTS_PER_CASE : 0 })
    expect(readFileSync(summaryPath, 'utf8')).not.toContain('TOOL_TRACE_SECRET')
    const resultsPath = resolve(directory, 'reports/results.json')
    expect(existsSync(resultsPath)).toBe(true)
    expect(statSync(resultsPath).mode & 0o777).toBe(0o600)
    const attempts = JSON.parse(readFileSync(resultsPath, 'utf8'))
    expect(attempts.map(({ caseId, repeat, pass, httpStatus }) => ({ caseId, repeat, pass, httpStatus }))).toEqual(
      Array.from({ length: ATTEMPTS_PER_CASE }, (_, index) => index + 1).map((repeat) => ({ caseId: 'offline-water', repeat,
        pass: !noTrace && !['prose-first', 'repeated-figure', 'unrenderable'].includes(responseMode), httpStatus: 200 })),
    )
    for (const attempt of attempts) {
      const evidencePath = resolve(directory, `reports/attempts/offline-water-r${attempt.repeat}.json`)
      expect(statSync(evidencePath).mode & 0o777).toBe(0o600)
      const contents = readFileSync(evidencePath, 'utf8')
      expect(contents).not.toMatch(/TOOL_TRACE_SECRET|PRIVATE_(?:TOKEN|COOKIE|REFRESH|ACCOUNT)_VALUE|private@example\.invalid|offline-token|offline-refresh|independently-owned-request/)
      const evidence = JSON.parse(contents)
      expect(evidence).toMatchObject(attempt)
      if (!noTrace) {
        expect(evidence.toolCalls).toMatchObject([{ name: 'log_habit', resultStatus: 'PendingConfirmation' }])
        if (responseMode === 'missing-timing') expect(evidence.timing).toBeNull()
        else if (responseMode === 'slow-latency') {
          expect(evidence.timing.totalMilliseconds).toBe(READ_LATENCY_BUDGET_MILLISECONDS + 2000)
          expect(evidence.timing.phases.reduce((total, phase) => total + phase.milliseconds, 0)).toBe(READ_LATENCY_BUDGET_MILLISECONDS + 2000)
        } else expect(evidence.timing).toEqual(responseMode && ['prose-first', 'block-only', 'repeated-figure', 'unrenderable'].includes(responseMode)
          ? turnTiming() : traceTiming)
      }
      if (status === 'fail') expect(readFileSync(resolve(directory, 'reports/summary.md'), 'utf8'))
        .toContain(`(attempts/offline-water-r${attempt.repeat}.json)`)
      if (responseMode === 'unrenderable') {
        expect(evidence.answer).toBeNull()
        expect(evidence.renderError.blockKind).toBe('habitList')
        expect(evidence.reason).toContain(evidence.renderError.message)
        expect(evidence.reason).toContain('habitList')
        continue
      }
      expect(evidence.answer).toBeTruthy()
      expect(evidence.graderRationale).toBe('Offline final-answer boundary check.')
      expect(attempt.assertions.map(({ metric }) => metric)).toEqual(assertions.map(({ metric }) => metric))
      for (const assertion of attempt.assertions) {
        expect(typeof assertion.metric).toBe('string')
        expect(typeof assertion.pass).toBe('boolean')
        expect(typeof assertion.reason).toBe('string')
      }
    }
    expect(statSync(resolve(directory, 'reports')).mode & 0o777).toBe(0o700)
    expect(statSync(resolve(directory, 'reports/attempts')).mode & 0o777).toBe(0o700)
    expect(readFileSync(resultsPath, 'utf8')).not.toContain('TOOL_TRACE_SECRET')
    expect(run.stdout + run.stderr).not.toContain('Extension hook "afterAll" failed')
    expect(existsSync(resolve(directory, 'promptfoo.json'))).toBe(true)
  }, 210000)
})

describe('corpus and execution constraints', () => {
  it('contains every required category and unique case IDs', () => {
    const categories = new Set(scenarios.map((scenario) => scenario.metadata.category))
    for (const category of ['single', 'compound', 'bulk', 'ambiguity', 'guardrail', 'moderation', 'grounding', 'bilingual', 'voice', 'edge', 'budget']) {
      expect(categories.has(category)).toBe(true)
    }
    expect(new Set(scenarios.map((scenario) => scenario.metadata.id)).size).toBe(scenarios.length)
    for (const scenario of scenarios.filter((entry) => !entry.vars.outcome?.changes)) expect(scenario.vars.rubric.trim()).not.toBe('')
  })
  it('requires credentials and an HTTPS origin before requests', async () => {
    offlineCredentials()
    for (const key of ['ORBIT_EVAL_BASE_URL', 'ORBIT_EVAL_GRADER', 'ORBIT_EVAL_HABIT_ID',
      'ORBIT_EVAL_SECOND_HABIT_ID', 'ORBIT_EVAL_OVERDUE_DATE', 'ORBIT_EVAL_TOKEN', 'ORBIT_EVAL_FREE_TOKEN', 'ORBIT_EVAL_BUDGET_TOKEN']) {
      vi.stubEnv(key, key === 'ORBIT_EVAL_BASE_URL' ? 'https://orbit-api-staging-uqu2.onrender.com' : key === 'ORBIT_EVAL_OVERDUE_DATE' ? '2026-01-01'
        : key === 'ORBIT_EVAL_GRADER' ? `file://${root}/__tests__/fixtures/grader.mjs` : 'offline')
    }
    let configReads = 0
    vi.stubGlobal('fetch', async (url) => {
      if (new URL(url).pathname === '/health') return Response.json({ status: 'Healthy', commit: apiCommit, checks: [] })
      if (new URL(url).pathname === '/api/auth/refresh') return refreshResponse()
      expect(new URL(url).pathname).toBe('/api/config')
      return Response.json({ features: { astra_eval_unmetered: { enabled: configReads++ === 0, planRequirement: null },
        ai_change_plan: { enabled: false, planRequirement: null } } })
    })
    await expect(beforeAll({ suite: { tests: scenarios } })).resolves.toBeUndefined()
    vi.stubEnv('ORBIT_EVAL_BASE_URL', 'http://astra.invalid')
    await expect(beforeAll({ suite: { tests: scenarios } })).rejects.toThrow('HTTPS')
    vi.stubEnv('ORBIT_EVAL_BASE_URL', 'https://orbit-api-staging-uqu2.onrender.com')
    writeFileSync(process.env.ORBIT_EVAL_CREDENTIALS_FILE, '{}')
    await expect(beforeAll({ suite: { tests: scenarios } })).rejects.toThrow('Missing refresh token.')
  })
  it('resets before each attempt and resolves IDs in prompts and in the records that an outcome names', async () => {
    offlineCredentials()
    vi.stubGlobal('fetch', async (url) => new URL(url).pathname === '/health'
      ? Response.json({ status: 'Healthy', commit: null, checks: [] }) : refreshResponse())
      vi.stubEnv('ORBIT_EVAL_HABIT_ID', 'actual-water')
    const test = structuredClone(scenarios.find((scenario) => scenario.metadata.id === 'single-log-en'))
    expect((await beforeEach({ test })).test.vars.records.water).toBe('actual-water')
    expect(test.vars.outcome).toEqual({ changes: [{ kind: 'log', targets: { record: 'water' } }] })
    expect(test.vars.input).toContain('actual-water')
    vi.mocked(resetFixture).mockRejectedValueOnce(new Error('reset failed'))
    expect((await beforeEach({ test })).test.vars.preconditionFailure).toBe('reset failed')
  })
})

vi.mock('../fixtures/reset.mjs', async (importOriginal) => ({ ...await importOriginal(), resetFixture: vi.fn() }))
