import { afterEach, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { MUST_PASS_ATTEMPTS, coreCases, corpusDigest, corpusDigestFor } from '../core/corpus.mjs'
import { mergeRuns } from '../core/merge.mjs'
import { gradePreview } from '../core/outcome.mjs'
import { offlineCredentials } from './fixtures/credentials.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = resolve(root, 'node_modules/promptfoo/dist/src/entrypoint.js')
const requestId = 'owner-water-request-pt-BR-1'
const scratch = []
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })

// Runs the committed must-pass config through the real promptfoo CLI: the hooks, the stream driver, the outcome
// grader and the report, with the recorded staging stream of one capture in place of the API.
function spawnGate(capture, caseId, environment) {
  offlineCredentials()
  const directory = mkdtempSync(resolve(tmpdir(), 'core-gate-'))
  scratch.push(directory)
  const run = spawnSync(process.execPath, ['--import', resolve(root, '__tests__/fixtures/core-preload.mjs'), cli, 'eval',
    '--config', resolve(root, 'core/must-pass.promptfooconfig.yaml'), '--no-write', '--no-share', '--no-cache', '--no-table',
    '--filter-metadata', `id=${caseId}`], { cwd: directory, encoding: 'utf8', timeout: 180000,
    env: { ...process.env, ...environment, TSX_TSCONFIG_PATH: resolve(root, 'tsconfig.json'), CORE_TEST_CAPTURE: capture, ORBIT_EVAL_GRADER: `file://${root}/__tests__/fixtures/grader.mjs`,
      PROMPTFOO_CONFIG_DIR: resolve(directory, '.promptfoo'), PROMPTFOO_DISABLE_TELEMETRY: '1', PROMPTFOO_DISABLE_SHARING: '1' } })
  expect(run.error, run.stdout + run.stderr).toBeUndefined()
  return { run, directory, summaryPath: resolve(directory, 'reports/core-must-pass/summary.json') }
}

function runGate(capture, caseId = requestId, environment = {}) {
  const { run, directory, summaryPath } = spawnGate(capture, caseId, environment)
  expect(existsSync(summaryPath), run.stdout + run.stderr).toBe(true)
  return { run, directory, summary: JSON.parse(readFileSync(summaryPath, 'utf8')) }
}

describe('the must-pass run through the real promptfoo CLI', () => {
  // Producer: orbit-api ProcessUserChatCommand.Handle returns the eval trace only when the account holds astra_eval_trace,
  // and GET api/config resolves the same flag. Each card answer and each model call of the gate reads that trace.
  it('stops before any chat turn when the eval account lacks the trace flag', () => {
    const { run, summaryPath } = spawnGate('complete', requestId, { CORE_TEST_TRACE: 'off' })
    const printed = run.stdout + run.stderr
    expect(run.status, printed).not.toBe(0)
    expect(printed).toContain('Eval preflight failed: turn on astra_eval_trace for ORBIT_EVAL_TOKEN through /flag on staging, then verify /api/config and retry.')
    expect(printed).not.toContain('core-test: chat turn sent')
    expect(existsSync(summaryPath)).toBe(false)
  })

  it('passes pass^3 when each of the 3 attempts reaches the complete preview and its saved state', () => {
    const caseId = requestId
    const { run, directory, summary } = runGate('complete')
    expect(run.status, run.stdout + run.stderr).toBe(0)
    expect(summary).toMatchObject({ gate: 'core', run: 'must-pass', k: 3, path: 'block-first', status: 'pass', corpusDigest })
    expect(run.stdout).toContain('Orbit AI core gate, must-pass run, k=3: pass')
    expect(run.stdout).toContain('Path: block-first')
    expect(summary.cases).toHaveLength(1)
    expect(summary.cases[0]).toMatchObject({ id: caseId, family: 'owner-turns', locale: 'pt-BR', mustPass: true, k: MUST_PASS_ATTEMPTS,
      attempts: 3, passed: 3, passK: 'pass', maxQuestions: 1, questionsBeforePreview: [1, 1, 1], reasons: [] })
    expect(summary.groups).toEqual([{ family: 'owner-turns', locale: 'pt-BR', cases: 1, passed: 1, passRate: 1, passK: 'pass' }])
    const evidence = JSON.parse(readFileSync(resolve(directory, 'reports/core-must-pass/attempts', `${caseId}-r3.json`), 'utf8'))
    expect(evidence).toMatchObject({ caseId, repeat: 3, pass: true, questionsBeforePreview: 1 })
    expect(evidence.heldChanges.map(({ kind }) => kind)).toEqual(['delete', 'delete', 'update', 'update', 'update', 'update'])
  })

  // The baseline card of the grader-limit case owner-water-request-en-1 asks about both halves. The grader of the run is the one
  // that answers only the prompts of the live reads (recorded-halves.mjs), so the case reaches its preview only when the read
  // of the real prompt is the half that the live read gave.
  it('passes pass^3 for the baseline card that asks about both halves, with the answer of the live read', () => {
    const question = 'Six found, not seven. Which two to delete and which four to rename?'
    const { run, summary } = runGate('complete', 'owner-water-request-en-1', { CORE_TEST_QUESTION: question })
    expect(run.status, run.stdout + run.stderr).toBe(0)
    expect(summary.cases[0]).toMatchObject({ id: 'owner-water-request-en-1', attempts: 3, passed: 3, graderLimits: 0, passK: 'pass',
      questionsBeforePreview: [1, 1, 1], reasons: [] })
  })

  it('runs one attempt of each must-pass case when the run names ORBIT_EVAL_MUST_PASS_K=1, and states k=1', () => {
    const { run, directory, summary } = runGate('complete', requestId, { ORBIT_EVAL_MUST_PASS_K: '1' })
    expect(run.status, run.stdout + run.stderr).toBe(0)
    expect(summary).toMatchObject({ gate: 'core', run: 'must-pass', k: 1, status: 'pass', corpusDigest: corpusDigestFor(1) })
    expect(summary.cases[0]).toMatchObject({ id: requestId, mustPass: true, k: 1, attempts: 1, passed: 1, passK: 'pass' })
    expect(run.stdout).toContain('Orbit AI core gate, must-pass run, k=1: pass')
    expect(existsSync(resolve(directory, 'reports/core-must-pass/attempts', `${requestId}-r1.json`))).toBe(true)
    expect(existsSync(resolve(directory, 'reports/core-must-pass/attempts', `${requestId}-r2.json`))).toBe(false)
  })

  it('stops before any chat turn when ORBIT_EVAL_MUST_PASS_K names a k other than 3 or 1', () => {
    const { run, summaryPath } = spawnGate('complete', requestId, { ORBIT_EVAL_MUST_PASS_K: '2' })
    const printed = run.stdout + run.stderr
    expect(run.status, printed).not.toBe(0)
    expect(printed).toContain('ORBIT_EVAL_MUST_PASS_K is "2"; name 3, the default, or 1, only for a change whose model input equals the model input of main.')
    expect(printed).not.toContain('core-test: chat turn sent')
    expect(existsSync(summaryPath)).toBe(false)
  })

  // The path of a run is a run setting, not a part of a case: the corpus digest of a path run is the digest of main.
  it('runs the ai_change_plan path when the run names ORBIT_EVAL_ASTRA_PATH=change-plan, and states the path', () => {
    const { run, summary } = runGate('complete', requestId, { ORBIT_EVAL_MUST_PASS_K: '1', ORBIT_EVAL_ASTRA_PATH: 'change-plan', CORE_TEST_CHANGE_PLAN: 'on' })
    expect(run.status, run.stdout + run.stderr).toBe(0)
    expect(summary).toMatchObject({ gate: 'core', run: 'must-pass', k: 1, path: 'change-plan', status: 'pass', corpusDigest: corpusDigestFor(1) })
    expect(run.stdout).toContain('Path: change-plan')
  })

  it.each([
    ['change-plan', {}, 'turn on ai_change_plan'],
    ['block-first', { CORE_TEST_CHANGE_PLAN: 'on' }, 'turn off ai_change_plan'],
  ])('stops before any chat turn when the flag of the eval account does not agree with the %s path', (path, account, procedure) => {
    const { run, summaryPath } = spawnGate('complete', requestId, { ORBIT_EVAL_ASTRA_PATH: path, ...account })
    const printed = run.stdout + run.stderr
    expect(run.status, printed).not.toBe(0)
    expect(printed).toContain(`Eval preflight failed: this run measures the ${path} path (ORBIT_EVAL_ASTRA_PATH); ${procedure} for ORBIT_EVAL_TOKEN through /flag on staging, then verify /api/config and retry.`)
    expect(printed).not.toContain('core-test: chat turn sent')
    expect(existsSync(summaryPath)).toBe(false)
  })

  it('stops before any chat turn when ORBIT_EVAL_ASTRA_PATH names an unknown path', () => {
    const { run, summaryPath } = spawnGate('complete', requestId, { ORBIT_EVAL_ASTRA_PATH: 'flag' })
    const printed = run.stdout + run.stderr
    expect(run.status, printed).not.toBe(0)
    expect(printed).toContain('ORBIT_EVAL_ASTRA_PATH is "flag"; name block-first, the default, for the path without ai_change_plan, or change-plan for the path of that flag.')
    expect(printed).not.toContain('core-test: chat turn sent')
    expect(existsSync(summaryPath)).toBe(false)
  })

  it('fails pass^3, with no rerun, when the attempts reach the preview that holds half of the request', () => {
    const { run, summary } = runGate('half')
    expect(run.status, run.stdout + run.stderr).not.toBe(0)
    expect(summary.status).toBe('fail')
    expect(summary.cases[0]).toMatchObject({ attempts: 3, passed: 0, passK: 'fail', questionsBeforePreview: [1, 1, 1],
      reasons: ['The preview does not update exactly the records of the request. The request needs delete and update; the preview holds delete 2.'] })
  })

  it('fails pass^3 for the run-5 situation when the attempts get the recorded run-5 list card', () => {
    const { run, summary } = runGate('run5', 'owner-water-run-5-pt-BR-1')
    expect(run.status, run.stdout + run.stderr).not.toBe(0)
    expect(summary.status).toBe('fail')
    expect(summary.cases).toHaveLength(1)
    expect(summary.cases[0]).toMatchObject({ id: 'owner-water-run-5-pt-BR-1', family: 'owner-turns', mustPass: true, attempts: 3, passed: 0,
      passK: 'fail', graderLimits: 0, questionsBeforePreview: [null, null, null],
      reasons: ['The reply shows a list card that can only log habits; the request needs delete and update.'] })
  })

  it('keeps a grader limit final on its build, and stores the held previews for an offline regrade', () => {
    const unknownKey = 'The grader cannot classify a held preview: moveHabit.'
    const limited = runGate('complete', requestId, { CORE_TEST_ACTION_KEY: 'moveHabit' })
    expect(limited.summary.cases[0]).toMatchObject({ id: requestId, attempts: 3, passed: 0, graderLimits: 3, passK: 'incomplete',
      reasons: [], graderLimitReasons: [unknownKey] })
    const later = runGate('complete')
    expect(later.summary.cases[0]).toMatchObject({ id: requestId, passK: 'pass' })
    expect(() => mergeRuns([limited.summary, later.summary], { asBaseline: true }))
      .toThrow(`Case ${requestId} holds a grader limit, which is final on its build; no rerun on the same build replaces it.`)
    const evidence = JSON.parse(readFileSync(resolve(limited.directory, 'reports/core-must-pass/attempts', `${requestId}-r1.json`), 'utf8'))
    const { heldPreviews } = evidence
    expect(heldPreviews.records).toMatchObject({ parent: 'parent', walk: 'walk',
      children: ['children[0]', 'children[1]', 'children[2]', 'children[3]', 'children[4]', 'children[5]'] })
    expect(JSON.stringify(heldPreviews)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/u)
    const vars = { accountDate: heldPreviews.accountDate, core: { ...coreCases().find(({ metadata }) => metadata.id === requestId).vars.core,
      records: heldPreviews.records } }
    const recorded = { questionsBeforePreview: evidence.questionsBeforePreview, previews: heldPreviews.previews }
    expect(gradePreview(recorded, vars)).toMatchObject({ pass: false, reason: unknownKey, metadata: { graderLimit: true } })
    // A grader that reads the key as the change set of the recorded API grades the recorded attempt without a model call.
    const extended = { ...recorded, previews: heldPreviews.previews.map((preview) => ({ ...preview, actionKey: 'applyAccountChanges' })) }
    expect(gradePreview(extended, vars)).toMatchObject({ pass: true, reason: 'The held previews hold exactly the requested changes.' })
  })
})
