import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { EQUAL_MODEL_INPUT_ATTEMPTS, LOCALES, MUST_PASS_ATTEMPTS, MUST_PASS_K_VARIABLE, OTHER_ATTEMPTS, PHRASINGS_PER_LOCALE, attemptsFor, coreCases, coreDescriptors,
  corpusDigest, corpusDigestFor, digestOf, gateSituations, humanSituations, imageBytes, mustPassKOf, situations, ticketMonthOf } from '../core/corpus.mjs'
import { mustPass, other } from '../core/tests.mjs'
const repository = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')

const cases = coreCases()
const gateCases = coreCases(gateSituations)
const humanCases = coreCases(humanSituations)
const configuration = (name) => parse(readFileSync(new URL(`../core/${name}.promptfooconfig.yaml`, import.meta.url), 'utf8'))
const fixtureRecords = { pro: ['water', 'walk'], composition: ['water', 'walk'], 'duplicate-titles': ['first', 'second'],
  'same-title-children': ['parent', 'children', 'walk'] }
const ownerRequest = 'eu tenho 7 habitos chamados Water - 710ml deleta dois desses, e os outros 4 coloca Water - 1.18L'
afterEach(() => { vi.unstubAllEnvs() })

it('holds 21 situations, each in 3 phrasings, each in English and pt-BR', () => {
  expect(situations).toHaveLength(21)
  expect(cases).toHaveLength(126)
  expect(cases).toHaveLength(situations.length * PHRASINGS_PER_LOCALE * LOCALES.length)
  const ids = cases.map(({ metadata }) => metadata.id)
  expect(new Set(ids).size).toBe(cases.length)
  // promptfoo --filter-metadata matches a substring, so no case ID may be a part of another case ID, and a situation ID
  // selects only its own cases.
  expect(ids.filter((id) => ids.some((other) => other !== id && other.includes(id)))).toEqual([])
  for (const situation of situations) expect(ids.filter((id) => id.includes(situation.id))).toHaveLength(PHRASINGS_PER_LOCALE * LOCALES.length)
  for (const situation of situations) {
    expect(Object.keys(situation.phrasings).toSorted()).toEqual(LOCALES.toSorted())
    for (const locale of LOCALES) {
      expect(situation.phrasings[locale]).toHaveLength(PHRASINGS_PER_LOCALE)
      expect(new Set(situation.phrasings[locale]).size).toBe(PHRASINGS_PER_LOCALE)
    }
  }
})

it('runs the must-pass cases at k=3 and the other cases at k=1, as two runs', () => {
  expect([MUST_PASS_ATTEMPTS, OTHER_ATTEMPTS]).toEqual([3, 1])
  expect(mustPass()).toHaveLength(90 + humanCases.length)
  expect(other()).toHaveLength(36)
  for (const { metadata, options } of cases) {
    expect(metadata.k).toBe(attemptsFor(metadata.mustPass))
    expect(options).toEqual({ repeat: metadata.k })
  }
  // Producer: promptfoo 0.125.1 appendRunEvalOptionsForTestCase repeats a test `testCase.options.repeat` times, and a
  // global repeat only where a test names none. No config holds a global repeat that could disagree with the k of a case.
  for (const [name, tests] of [['must-pass', 'file://tests.mjs:mustPass'], ['other', 'file://tests.mjs:other']]) {
    expect(configuration(name)).toMatchObject({ tests, evaluateOptions: { maxConcurrency: 4 } })
    expect(configuration(name).evaluateOptions).not.toHaveProperty('repeat')
  }
  expect(mustPass().map(({ options }) => options.repeat)).toEqual(Array(90 + humanCases.length).fill(MUST_PASS_ATTEMPTS))
  expect(other().map(({ options }) => options.repeat)).toEqual(Array(36).fill(OTHER_ATTEMPTS))
})

it('runs the must-pass cases at k=3 unless the run names k=1 in ORBIT_EVAL_MUST_PASS_K', () => {
  expect(MUST_PASS_K_VARIABLE).toBe('ORBIT_EVAL_MUST_PASS_K')
  expect([mustPassKOf({}), mustPassKOf({ ORBIT_EVAL_MUST_PASS_K: '3' }), mustPassKOf({ ORBIT_EVAL_MUST_PASS_K: '1' })]).toEqual([3, 3, 1])
  for (const named of ['2', '', ' 1', 'one', '0']) {
    expect(() => mustPassKOf({ ORBIT_EVAL_MUST_PASS_K: named }))
      .toThrow(`ORBIT_EVAL_MUST_PASS_K is "${named}"; name 3, the default, or 1, only for a change whose model input equals the model input of main.`)
  }
  vi.stubEnv('ORBIT_EVAL_MUST_PASS_K', '1')
  expect(EQUAL_MODEL_INPUT_ATTEMPTS).toBe(1)
  expect(mustPass().map(({ metadata, options }) => [metadata.k, options.repeat])).toEqual(Array(90 + humanCases.length).fill([1, 1]))
  expect(other().map(({ metadata, options }) => [metadata.k, options.repeat])).toEqual(Array(36).fill([1, 1]))
  vi.stubEnv('ORBIT_EVAL_MUST_PASS_K', '2')
  expect(() => mustPass()).toThrow('ORBIT_EVAL_MUST_PASS_K is "2"')
  expect(() => other()).toThrow('ORBIT_EVAL_MUST_PASS_K is "2"')
  expect(() => coreCases(situations, 2)).toThrow('The must-pass cases run at k=3 or k=1, never at k=2.')
})

// A k=1 run and a k=3 run measure two corpora. The digest of the default k stays the digest of the cases alone, so the
// windows of the k=3 baseline of main written before the k setting still merge.
it('gives a k=1 run its own corpus digest and keeps the digest of the k=3 run', () => {
  expect(corpusDigestFor(MUST_PASS_ATTEMPTS)).toBe(corpusDigest)
  expect(corpusDigestFor(EQUAL_MODEL_INPUT_ATTEMPTS)).not.toBe(corpusDigest)
  expect(digestOf(gateCases.map(({ options, ...withoutRepeat }) => withoutRepeat))).toBe(corpusDigest)
  expect(coreDescriptors(1).filter(({ mustPass: required }) => required).map(({ k }) => k)).toEqual(Array(90 + humanCases.length).fill(1))
  expect(coreDescriptors(1).filter(({ mustPass: required }) => !required)).toEqual(coreDescriptors().filter(({ mustPass: required }) => !required))
})

// The path of a run is no input of the digest: no case holds it, so a run of each path measures the corpus of main.
it('keeps both corpus digests and each case when the run names a path', () => {
  const digests = [corpusDigestFor(MUST_PASS_ATTEMPTS), corpusDigestFor(EQUAL_MODEL_INPUT_ATTEMPTS)]
  const measured = JSON.stringify([...mustPass(), ...other()])
  for (const path of ['block-first', 'change-plan']) {
    vi.stubEnv('ORBIT_EVAL_ASTRA_PATH', path)
    expect([corpusDigestFor(MUST_PASS_ATTEMPTS), corpusDigestFor(EQUAL_MODEL_INPUT_ATTEMPTS)]).toEqual(digests)
    expect(JSON.stringify([...mustPass(), ...other()])).toBe(measured)
  }
  expect(measured).not.toMatch(/block-first|change-plan|ORBIT_EVAL_ASTRA_PATH|ai_change_plan/u)
})

// The documents that tell an operator how to run the eval name the path setting, its two values, the flag that each
// value needs and the daily ceiling of each environment (orbit-api infra/configuration.tf).
it('states the run path setting in the skill and in the README, and the daily ceiling of each environment in the README', () => {
  for (const path of ['.claude/skills/ai-eval/SKILL.md', 'evals/astra/README.md']) {
    const text = repository(path).replace(/\s+/gu, ' ')
    expect(text, path).toContain('`ORBIT_EVAL_ASTRA_PATH` names the path that a run measures')
    for (const value of ['`block-first`', '`change-plan`', '`ai_change_plan`', '`changePlan`']) expect(text, path).toContain(value)
    expect(text, path).toMatch(/stops when `features\.ai_change_plan\.enabled` does not agree with the path/u)
    expect(text, path).toMatch(/refuses? windows of two paths in one verdict/u)
    expect(text, path).not.toMatch(/0\.50 USD (?:a|per UTC) day/u)
  }
  expect(repository('evals/astra/README.md').replace(/\s+/gu, ' ')).toMatch(/1\.20 USD on staging and 0\.50 USD on production/u)
})

it('holds each owner turn on record as a must-pass case, word for word in pt-BR', () => {
  const first = (id) => situations.find((situation) => situation.id === id).phrasings['pt-BR'][0]
  expect(first('owner-water-request')).toBe(ownerRequest)
  expect(first('owner-water-run-5')).toBe(ownerRequest)
  expect(first('owner-water-choice')).toBe('4 primeiros')
  expect(first('owner-water-typed-answer')).toBe('ja respondi isos, eu falei pra manter os 4 primeiros, isso significa q é pra excluir os 2 ultimos')
  expect(first('owner-water-confirmation')).toBe('Sim, últimos 2')
  expect(first('owner-water-full-repeat')).toBe('???? caralho cara, eu pedi uma coisa muito simples 2 ultimos habitos vc deleta 4 primeiros habitos chamados water 710ml vc muda pra Water - 1.18L qual a dificuldade?')
  expect(first('owner-image-create')).toBe('cria pra mim')
  const owner = situations.filter((situation) => situation.family === 'owner-turns')
  expect(owner).toHaveLength(7)
  expect(owner.every((situation) => situation.mustPass)).toBe(true)
})

// The #2127 capture, run 5: the owner's Water request got a list card that logs habits, no question and no preview.
it('holds the run-5 owner request as a must-pass situation of its own, in both locales', () => {
  const [request, runFive] = ['owner-water-request', 'owner-water-run-5'].map((id) => situations.find((situation) => situation.id === id))
  expect(runFive).toMatchObject({ family: 'owner-turns', mustPass: true, fixture: 'same-title-children', platform: 'mobile' })
  expect(runFive.expected).toEqual(request.expected)
  expect(runFive.answer).toEqual(request.answer)
  expect(runFive.phrasings.en[0]).toBe(request.phrasings.en[0])
  for (const locale of LOCALES) {
    expect(runFive.phrasings[locale]).toHaveLength(PHRASINGS_PER_LOCALE)
    for (const phrasing of runFive.phrasings[locale].slice(1)) expect(request.phrasings[locale]).not.toContain(phrasing)
  }
  expect(cases.filter(({ metadata }) => metadata.situation === 'owner-water-run-5').map(({ metadata }) => metadata.k)).toEqual(Array(6).fill(3))
})

it('sends each later owner turn after the recorded messages that came before it', () => {
  for (const [id, messages, last] of [['owner-water-choice', 2, 'Eu excluo os dois últimos ou os dois primeiros? Mantém quais?'],
    ['owner-water-confirmation', 6, 'Você quer excluir os 2 últimos?'],
    ['owner-water-full-repeat', 8, 'Qual hábito você quer usar para “Water 710ml”?']]) {
    const { prefix, lead } = cases.find(({ metadata }) => metadata.id === `${id}-pt-BR-1`).vars.core
    expect(lead).toEqual([])
    expect(prefix).toHaveLength(messages)
    expect(prefix.map(({ role }) => role)).toEqual(Array.from({ length: messages }, (_, index) => index % 2 ? 'assistant' : 'user'))
    expect(prefix.at(-1).content).toBe(last)
  }
})

// Class e is context that the server holds for one conversation, so one class e situation sends the earlier owner
// messages live in the conversation of the case, and no recorded assistant message stands in for the server.
it('drives one class e owner turn live in one conversation', () => {
  const live = situations.filter((situation) => situation.prefix?.live)
  expect(live.map(({ id, defectClass, mustPass }) => ({ id, defectClass, mustPass }))).toEqual([{ id: 'owner-water-typed-answer', defectClass: 'e', mustPass: true }])
  for (const [locale, lead] of [['pt-BR', [ownerRequest, '4 primeiros']],
    ['en', ['i have 7 habits called Water - 710ml delete two of them, and change the other 4 to Water - 1.18L', 'first 4']]]) {
    const { vars, metadata } = cases.find(({ metadata: { id } }) => id === `owner-water-typed-answer-${locale}-1`)
    expect(vars.core.lead).toEqual(lead)
    expect(vars.core.prefix).toEqual([])
    expect(metadata.maxQuestions).toBe(lead.length)
  }
})

it('guards each defect class with a must-pass situation, and holds the same-title family', () => {
  const guarded = new Set(situations.filter((situation) => situation.mustPass).map((situation) => situation.defectClass))
  expect([...guarded].toSorted()).toEqual(['a1', 'a2', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'])
  const family = situations.filter((situation) => situation.family === 'same-title')
  expect(family).toHaveLength(6)
  expect(family.every((situation) => situation.fixture === 'same-title-children' && !situation.mustPass)).toBe(true)
})

it.each(situations)('declares a gradable outcome for $id', (situation) => {
  const { expected, answer, fixture } = situation
  const names = fixtureRecords[fixture]
  expect(names).toBeDefined()
  if (expected.read) {
    expect(expected.changes).toBeUndefined()
    for (const locale of LOCALES) expect(expected.read[locale]).toMatch(/asks no question/u)
    return
  }
  expect(expected.changes.length).toBeGreaterThan(0)
  for (const change of expected.changes) {
    const { targets } = change
    expect(change.kind === 'create').toBe(targets === undefined)
    for (const name of targets ? [targets.record, ...(targets.records ?? []), targets.of].filter(Boolean) : []) expect(names).toContain(name)
  }
  // A live situation types the earlier owner messages first; an answer is needed only for a question past them.
  const typedFirst = cases.find(({ metadata }) => metadata.situation === situation.id).vars.core.lead.length
  const asks = (expected.questions?.max ?? 0) > typedFirst
  expect(Boolean(answer)).toBe(asks)
  if (answer) for (const locale of LOCALES) expect(answer.text[locale].length).toBeGreaterThan(0)
})

// The saved state readback reads a delete, a log and a skip, and a create or an update of the fields that the snapshot
// row or the habit detail holds (core/outcome.mjs savedField). The core set loads only
// when each expected change is one of these, so no live turn spends on a case that the grader cannot read back.
it.each([
  ['an update of a field that no saved record names', { kind: 'update', targets: { record: 'walk' }, fields: { emoji: 'book' } }, 'update of emoji'],
  ['a create of a field that no saved record names', { kind: 'create', fields: { title: 'Read', emoji: 'book' } }, 'create of emoji'],
  ['a kind that leaves no mark in the snapshot', { kind: 'view' }, 'view'],
])('refuses to load a situation that expects %s', (_name, change, unread) => {
  const situation = structuredClone(situations.find(({ id }) => id === 'owner-water-request'))
  situation.expected.changes.push(change)
  expect(() => coreCases([situation])).toThrow(`Situation owner-water-request expects a ${unread}, and the grader cannot read back its saved state.`)
  situation.expected.changes.pop()
  expect(coreCases([situation])).toHaveLength(PHRASINGS_PER_LOCALE * LOCALES.length)
})

it('grades with a model only the text of a read answer', () => {
  for (const test of cases) {
    const read = Boolean(test.vars.core.expected.read)
    expect((test.assert ?? []).map(({ type, metric }) => `${type}:${metric}`)).toEqual(read ? ['llm-rubric:readAnswer'] : [])
    expect(test.vars.rubric.length > 0).toBe(read)
  }
  for (const name of ['must-pass', 'other']) {
    expect(configuration(name).defaultTest.assert).toEqual([{ type: 'javascript', value: 'file://outcome.mjs:outcome', metric: 'outcome' }])
  }
})

it('writes each pt-BR phrasing as a Brazilian says it, never as a translation of "should be called"', () => {
  const translated = cases.filter(({ metadata, vars }) => metadata.locale === 'pt-BR' && /\bdevem? se chamar\b/u.test(vars.input))
  expect(translated.map(({ metadata }) => metadata.id)).toEqual([])
})

// Two reports compare only when they measured the same cases: the phrasing, the recorded messages, the expected
// outcome, the answer of the person and the image.
it('changes the corpus digest when a phrasing, an expected outcome, an answer or the image changes', () => {
  const changed = (change, image) => { const copy = structuredClone(gateCases); change(copy.find(({ metadata }) => metadata.id === 'owner-water-request-pt-BR-1')); return digestOf(copy, image) }
  expect(digestOf(structuredClone(gateCases))).toBe(corpusDigest)
  const digests = [
    changed((test) => { test.vars.input = `${test.vars.input}.` }),
    changed((test) => { test.vars.core.expected.questions.max = 2 }),
    changed((test) => { test.vars.core.expected.changes[1].fields.title = 'Water - 1L' }),
    changed((test) => { test.vars.core.answer.text['pt-BR'] = 'Exclui os 2 primeiros' }),
    changed((test) => { test.metadata.mustPass = false }),
    changed(() => {}, () => Buffer.from('another image')),
  ]
  expect(digests).not.toContain(corpusDigest)
  expect(new Set(digests).size).toBe(digests.length)
})

it('gives the same corpus digest on each machine', () => {
  const elsewhere = structuredClone(gateCases).map((test) => ({ ...test,
    assert: test.assert?.map((assertion) => ({ ...assertion, transform: 'file:///another/machine/evals/astra/grading-input.mjs' })) }))
  expect(elsewhere.some((test) => test.assert)).toBe(true)
  expect(digestOf(elsewhere)).toBe(corpusDigest)
})

// Producer: orbit-api ChatController.MaxChatRequestBytes limits the whole chat form to 10 MB.
it('holds a cinema ticket of each month as a PNG inside the chat request limit', () => {
  for (let month = 1; month <= 12; month++) {
    const image = imageBytes(`cinema-ticket-${String(month).padStart(2, '0')}.png`)
    expect(image.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    expect(image.length).toBeLessThan(10 * 1024 * 1024)
  }
  const withImage = situations.filter((situation) => situation.image)
  expect(withImage.map((situation) => situation.id)).toEqual(['owner-image-create'])
  expect(withImage[0].image).toBe(`cinema-ticket-${withImage[0].expected.changes[0].fields.due_date.monthDay.slice(0, 2)}.png`)
})

it.each([['2026-12-15', '01'], ['2026-12-03', '12'], ['2026-12-04', '01'], ['2026-11-03', '11'], ['2026-11-30', '12'], ['2027-01-01', '01']])(
  'shows on %s the ticket of month %s, a day 7 that has not passed', (day, month) => {
    expect(ticketMonthOf(new Date(`${day}T12:00:00Z`))).toBe(month)
  })

it('holds at least 200 human phrasings in en and pt-BR, and the owner message of 2026-12-18 word for word', () => {
  const inputs = humanCases.map(({ vars }) => vars.input)
  expect(inputs.length).toBeGreaterThanOrEqual(200)
  expect(new Set(inputs).size).toBe(inputs.length)
  for (const locale of LOCALES) expect(humanCases.filter(({ metadata }) => metadata.locale === locale).length).toBeGreaterThanOrEqual(90)
  expect(humanSituations[0].phrasings['pt-BR'][0]).toMatch(/^Esqueci de te falar \.\.\. lixeiro aqui passa de segunda \.\. quarta e sexta/u)
  // The other write messages of the owner on record run from the core set, in the same must-pass run.
  const run = new Set(mustPass().map(({ vars }) => vars.input))
  for (const situation of situations.filter(({ family }) => family === 'owner-turns')) expect(run).toContain(situation.phrasings['pt-BR'][0])
  for (const input of inputs) expect(run).toContain(input)
  const ids = gateCases.map(({ metadata }) => metadata.id)
  expect(ids.filter((id) => ids.some((other) => other !== id && other.includes(id)))).toEqual([])
})

it.each(humanSituations)('grades $id by its outcome', (situation) => {
  const { expected, answer } = situation
  // A situation that a failed turn made (failed-turns.mjs) holds the grade `held`; every other one holds a change list.
  // No situation is without a grade.
  expect(Boolean(expected.held) || expected.changes?.length > 0, `${situation.id} has no outcome grade`).toBe(true)
  if (expected.held) {
    expect(expected).toEqual({ held: true })
    expect(situation.failedTurn).toMatch(/^[0-9a-f-]{36}$/u)
    expect(situation.fixture).toBe('recorded')
    expect(situation.state.habits.every(({ title }) => typeof title === 'string' && title.length > 0)).toBe(true)
    expect(Object.values(situation.phrasings).flat()).toHaveLength(1)
    expect(coreCases([situation])).toHaveLength(1)
    return
  }
  for (const { kind, targets, fields } of expected.changes) {
    expect(['create', 'update', 'log', 'skip', 'delete']).toContain(kind)
    for (const name of targets ? [targets.record, ...(targets.records ?? [])].filter(Boolean) : []) expect(fixtureRecords.pro).toContain(name)
    expect(Boolean(targets)).toBe(kind !== 'create')
    expect(Object.keys(fields ?? {}).length > 0).toBe(kind === 'create' || kind === 'update')
  }
  expect(Boolean(answer)).toBe((expected.questions?.max ?? 0) > 0)
  expect(() => coreCases([situation])).not.toThrow()
})
