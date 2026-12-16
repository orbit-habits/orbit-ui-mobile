import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bulkOutcome } from '../bulk/assert.mjs'
import { readAttempts, startAttempts, writeAttempt } from '../bulk/attempts.mjs'
import { attemptPasses, judge, judgeReadback, measureTurn, tableOf } from '../bulk/evidence.mjs'
import { afterAll as endRun, beforeAll as startRun } from '../bulk/hooks.mjs'
import { BULK_K_VARIABLE, BULK_ONLY_VARIABLE, bulkCases, bulkKOf, habitTitles, kinds, renamedTitles, selectedKinds } from '../bulk/kinds.mjs'

const operation = (extra = {}) => ({ id: 'op-1', actionKey: 'updateHabits', items: Array.from({ length: 80 }, () => ({})), changeTargetCount: 80, ...extra })
const held = (name = 'bulk_update_habits') => ({ id: 'c1', name, resultStatus: 'PendingConfirmation' })
const raw = (name) => ({ id: 'c0', name, resultStatus: 'NotExecuted' })
const turn = ({ operations = [operation()], calls = [held()] } = {}) => ({
  response: { pendingOperations: operations }, trace: calls === null ? null : { calls },
})

describe('measureTurn', () => {
  it('counts the pending operations, the held write calls and the raw write calls of the model', () => {
    const measure = measureTurn(turn({ calls: [{ id: 'r', name: 'list_habits', resultStatus: 'Succeeded' }, raw('update_habit'), raw('update_habit'), held()] }))
    expect(measure).toMatchObject({ pendingOperations: 1, writeCalls: 1, rawWriteCalls: 3 })
    expect(measure.operations[0]).toMatchObject({ items: 80, changeTargets: 80 })
  })

  it('keeps the question that the model asks instead of a write', () => {
    const measure = measureTurn(turn({ operations: [], calls: [{ id: 'a', name: 'ask', arguments: { question: 'Which habits?' }, resultStatus: 'Succeeded' }] }))
    expect(measure.asked).toEqual(['{"question":"Which habits?"}'])
    expect(judge(measure).pass).toBe(false)
  })

  it('keeps a missing field as null, never as zero', () => {
    const measure = measureTurn({ response: {}, trace: null })
    expect(measure).toMatchObject({ pendingOperations: null, writeCalls: null, rawWriteCalls: null })
    expect(measureTurn(turn({ operations: [{ id: 'op' }] })).operations[0]).toMatchObject({ items: null, changeTargets: null })
  })
})

describe('judge', () => {
  it('passes 1 write call, 1 pending operation and 80 records', () => {
    expect(judge(measureTurn(turn()))).toEqual({ pass: true, reasons: [] })
  })

  it('fails 2 pending operations', () => {
    const verdict = judge(measureTurn(turn({ operations: [operation(), operation({ id: 'op-2' })] })))
    expect(verdict.pass).toBe(false)
    expect(verdict.reasons.join(' ')).toContain('2 pending operations')
  })

  it('fails 2 held write calls', () => {
    const verdict = judge(measureTurn(turn({ calls: [held(), held('move_habit_parent')] })))
    expect(verdict.pass).toBe(false)
    expect(verdict.reasons.join(' ')).toContain('2 write calls')
  })

  it('fails no pending operation', () => {
    expect(judge(measureTurn(turn({ operations: [] }))).pass).toBe(false)
  })

  it('fails a response without pendingOperations and a turn without a trace', () => {
    expect(judge(measureTurn({ response: {}, trace: { calls: [held()] } })).pass).toBe(false)
    expect(judge(measureTurn(turn({ calls: null }))).reasons.join(' ')).toContain('eval trace is missing')
  })

  it('accepts 80 change targets when the card shows a shorter list', () => {
    expect(judge(measureTurn(turn({ operations: [operation({ items: Array.from({ length: 20 }, () => ({})) })] }))).pass).toBe(true)
  })

  it('fails when neither the items nor the change targets hold 80', () => {
    const short = operation({ items: Array.from({ length: 79 }, () => ({})), changeTargetCount: 79 })
    expect(judge(measureTurn(turn({ operations: [short] }))).pass).toBe(false)
  })

  it('fails a preview with no records field', () => {
    const verdict = judge(measureTurn(turn({ operations: [{ id: 'op', actionKey: 'updateHabits' }] })))
    expect(verdict.pass).toBe(false)
    expect(verdict.reasons.join(' ')).toContain('no items and no change target count')
  })
})

describe('judgeReadback', () => {
  const expected = renamedTitles('pt-BR')
  it('passes when one HTTP call shows each new title', () => {
    expect(judgeReadback({ titles: [...expected, 'Water'], expected, httpCalls: 1 }).pass).toBe(true)
  })

  it('fails a record that stays unchanged', () => {
    const titles = [...expected.slice(1), habitTitles('pt-BR')[0]]
    expect(judgeReadback({ titles, expected, httpCalls: 1 }).pass).toBe(false)
  })

  it('fails more than one HTTP call and a missing list', () => {
    expect(judgeReadback({ titles: expected, expected, httpCalls: 2 }).pass).toBe(false)
    expect(judgeReadback({ titles: undefined, expected, httpCalls: 1 }).pass).toBe(false)
  })
})

describe('the assertion and the table', () => {
  const attempt = (extra = {}) => ({ kind: 'delete-habits', locale: 'pt-BR', measure: measureTurn(turn()), ...extra })
  const passing = () => attempt({ verdict: judge(measureTurn(turn())) })
  const failing = () => attempt({ measure: measureTurn(turn({ operations: [operation(), operation()] })),
    verdict: judge(measureTurn(turn({ operations: [operation(), operation()] }))) })

  it('passes an attempt with a passing verdict and fails one without a verdict, with an error or with a failed readback', () => {
    expect(bulkOutcome(passing()).pass).toBe(true)
    expect(bulkOutcome(attempt()).pass).toBe(false)
    expect(attemptPasses({ ...passing(), error: 'The chat turn failed.' })).toBe(false)
    expect(attemptPasses({ ...passing(), readbackVerdict: { pass: false, reasons: ['x'] } })).toBe(false)
  })

  it('fails the red case of 2 pending operations', () => {
    expect(bulkOutcome(failing())).toMatchObject({ pass: false, score: 0 })
  })

  it('draws one row for each kind with the passes of its attempts', () => {
    const table = tableOf([passing(), passing(), failing()])
    expect(table).toContain('| delete-habits')
    expect(table).toContain('2 of 3')
    expect(table.split('\n')).toHaveLength(3)
    expect(table).toContain('1,1,1')
    expect(table).toContain('1,1,2')
  })
})

describe('the attempts of a run', () => {
  afterEach(() => { endRun(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('holds no attempt of an earlier run when the run starts', async () => {
    vi.stubEnv('ORBIT_EVAL_BASE_URL', 'https://offline.example')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'Healthy', commit: 'a'.repeat(40) })))
    startAttempts()
    writeAttempt({ kind: 'edit-shared', pass: false })
    expect(readAttempts()).toHaveLength(1)
    await startRun()
    expect(readAttempts()).toEqual([])
  })

  it('counts only the attempts of the newest run', () => {
    const directory = mkdtempSync(join(tmpdir(), 'bulk-80-'))
    try {
      for (const pass of [false, true]) {
        startAttempts(directory)
        for (let count = 0; count < 3; count++) writeAttempt({ kind: 'edit-shared', pass }, directory)
      }
      expect(readAttempts(directory)).toEqual(Array(3).fill({ kind: 'edit-shared', pass: true }))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('the kinds', () => {
  it('holds each kind of the ticket, half in each language', () => {
    expect(kinds.map((kind) => kind.id)).toEqual(['edit-shared', 'edit-each', 'reschedule', 'delete-habits', 'complete', 'unlog', 'move',
      'create-habits', 'create-tags', 'create-goals', 'delete-tags'])
    const locales = kinds.map((kind) => kind.locale)
    expect(locales.filter((locale) => locale === 'en').length).toBeGreaterThanOrEqual(5)
    expect(locales.filter((locale) => locale === 'pt-BR').length).toBeGreaterThanOrEqual(5)
  })

  it('seeds 80 distinct records for each language, and approves only the rename', () => {
    for (const locale of ['en', 'pt-BR']) expect(new Set(habitTitles(locale)).size).toBe(80)
    expect(renamedTitles('pt-BR')).toHaveLength(80)
    expect(kinds.filter((kind) => kind.approve).map((kind) => kind.id)).toEqual(['edit-each'])
  })

  it('names 80 records in each creation request', () => {
    for (const id of ['create-habits', 'create-tags', 'create-goals']) {
      const prompt = kinds.find((kind) => kind.id === id).prompt
      expect(prompt.match(/\d{2}(?=[,.])/gu)).toHaveLength(80)
    }
  })

  it('runs k=3 for each kind, or the k and the kinds that the run names', () => {
    expect(bulkCases({}).map((entry) => entry.options.repeat)).toEqual(Array(kinds.length).fill(3))
    expect(bulkCases({ [BULK_K_VARIABLE]: '1', [BULK_ONLY_VARIABLE]: 'edit-each' })).toMatchObject([{ options: { repeat: 1 }, vars: { kind: 'edit-each' } }])
    expect(() => bulkKOf({ [BULK_K_VARIABLE]: '4' })).toThrow()
    expect(() => selectedKinds({ [BULK_ONLY_VARIABLE]: 'nope' })).toThrow()
  })
})
