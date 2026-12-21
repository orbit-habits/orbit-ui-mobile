import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { HUMAN_PHRASINGS, run, take, taken } from '../failed-turns.mjs'
import { coreCases } from '../core/corpus.mjs'
import { gradePreview } from '../core/outcome.mjs'

const scratch = []
afterEach(() => { for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })

const original = readFileSync(HUMAN_PHRASINGS, 'utf8')
const record = (over = {}) => ({ id: '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b', createdAtUtc: '2026-12-21T10:00:00.1234567Z', message: 'muda a caminhada pra quarta e sexta',
  locale: 'pt-BR', errorCodes: ['unknown_reference'], apiCommit: null, requestId: 'r1',
  habits: [{ title: 'Caminhada', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isBadHabit: false, logs: [], parentHabitId: null }], ...over })
const situations = (text) => parse(text).situations
const generated = (text) => situations(text).filter((situation) => situation.failedTurn)

// The API is the network boundary: the tool reads the real file and writes the real corpus loader's input.
function serve(pages) {
  const asked = []
  const fetcher = async (url) => {
    asked.push(new URL(url).searchParams.get('after'))
    const page = pages.shift() ?? { items: [], hasMore: false }
    return new Response(JSON.stringify(page), { status: 200 })
  }
  return { fetcher, asked }
}
const fileWith = (text) => {
  const directory = mkdtempSync(join(tmpdir(), 'failed-turns-'))
  scratch.push(directory)
  const file = join(directory, 'human-phrasings.yaml')
  writeFileSync(file, text)
  return file
}

describe('the failed turns that become cases', () => {
  it('turns one record into one valid case with an outcome grade, state and locale', () => {
    const { text, added } = take(original, [record()])
    expect(added).toBe(1)
    const [situation] = generated(text)
    expect(situation).toMatchObject({ id: 'human-failed-3f2b8c1e', fixture: 'recorded', expected: { held: true },
      state: { habits: [{ title: 'Caminhada', frequencyUnit: 'Day', frequencyQuantity: 1, isBadHabit: false }] },
      phrasings: { en: [], 'pt-BR': ['muda a caminhada pra quarta e sexta'] } })
    expect(parse(text).failedTurnsAfter).toBe('2026-12-21T10:00:00.1234567Z')
    expect(situations(text).slice(0, situations(original).length)).toEqual(situations(original))
  })

  it('keeps a message with quotes and line breaks word for word, in English by default', () => {
    const message = 'add "gym"\nmon: wed # and fri'
    const { text } = take(original, [record({ message, locale: null })])
    expect(generated(text)[0].phrasings).toEqual({ en: [message], 'pt-BR': [] })
  })

  it('adds nothing when the same record comes again, or an older one', () => {
    const first = take(original, [record()]).text
    const again = take(first, [record()])
    expect(again).toMatchObject({ text: first, added: 0 })
    expect(take(first, [record({ id: '00000000-0000-4000-8000-000000000000', createdAtUtc: '2026-12-21T09:00:00Z', message: 'older' })]).added).toBe(0)
    expect(taken(first).ids.has(record().id)).toBe(true)
  })

  it('takes a record of a message that the set holds with no second case, and moves past it', () => {
    const { text, added } = take(original, [record({ message: 'trash m/w/f, recycling thu, create the habits', locale: 'en' })])
    expect(added).toBe(0)
    expect(parse(text).failedTurnsAfter).toBe('2026-12-21T10:00:00.1234567Z')
  })

  it('loads each generated case in the core set, where the grade of the turn is a preview or a question', () => {
    const { text } = take(original, [record(), record({ id: 'aaaaaaaa-5d4a-4e6f-9a7b-1c2d3e4f5a6b', createdAtUtc: '2026-12-21T11:00:00Z', message: 'make it later', locale: 'en' })])
    const cases = coreCases(generated(text).map((situation) => ({ family: 'human', defectClass: 'human', mustPass: true, platform: 'mobile', ...situation })))
    expect(cases.map(({ metadata }) => metadata.id)).toEqual(['human-failed-3f2b8c1e-pt-BR-1', 'human-failed-aaaaaaaa-en-1'])
    expect(cases[0].vars.core.state.habits[0].title).toBe('Caminhada')
    const vars = cases[0].vars
    expect(gradePreview({ previews: [], asked: false }, vars)).toMatchObject({ pass: false })
    expect(gradePreview({ previews: [], asked: true }, vars)).toMatchObject({ pass: true })
    expect(gradePreview({ previews: [{ id: 'p' }], asked: false }, vars)).toMatchObject({ pass: true })
  })

  it('reads after the last taken record, page after page, and a second run adds nothing', async () => {
    const file = fileWith(original)
    const second = record({ id: '4f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b', createdAtUtc: '2026-12-21T10:05:00.5Z', message: 'another' })
    const first = serve([{ items: [record()], hasMore: true }, { items: [second], hasMore: false }])
    expect(await run({ file, origin: 'https://api.test', token: 't', fetcher: first.fetcher })).toEqual({ read: 2, added: 2 })
    expect(first.asked).toEqual(['2000-01-01T00:00:00Z', '2026-12-21T10:00:00.1234567Z'])
    const written = readFileSync(file, 'utf8')
    expect(generated(written)).toHaveLength(2)

    const next = serve([{ items: [], hasMore: false }])
    expect(await run({ file, origin: 'https://api.test', token: 't', fetcher: next.fetcher })).toEqual({ read: 0, added: 0 })
    expect(next.asked).toEqual(['2026-12-21T10:05:00.5Z'])
    expect(readFileSync(file, 'utf8')).toBe(written)

    const replay = serve([{ items: [record(), second], hasMore: false }])
    expect(await run({ file, origin: 'https://api.test', token: 't', fetcher: replay.fetcher })).toEqual({ read: 2, added: 0 })
    expect(readFileSync(file, 'utf8')).toBe(written)
  })

  it('changes nothing while the API returns no record, and fails on a refused read', async () => {
    const file = fileWith(original)
    await run({ file, origin: 'https://api.test', token: 't', fetcher: serve([]).fetcher })
    expect(readFileSync(file, 'utf8')).toBe(original)
    await expect(run({ file, origin: 'https://api.test', token: 't', fetcher: async () => new Response('', { status: 403 }) })).rejects.toThrow('HTTP 403')
  })
})
