import { describe, expect, it } from 'vitest'
import { families, familyProblems, legacyPathsOf } from '../families.mjs'
import { readCorpus } from '../grade-method.mjs'

const corpus = readCorpus()
const without = (id) => corpus.filter((entry) => entry.metadata.id !== id)
const casesWith = (paths) => corpus.filter((entry) => paths.every((path) => legacyPathsOf(entry).includes(path)))

describe('the request families with code of their own', () => {
  it('lists the 22 families, each with an old code path of orbit-api', () => {
    expect(families).toHaveLength(22)
    expect(new Set(families.map(({ name }) => name)).size).toBe(22)
    for (const { name, paths } of families) {
      expect(paths.length, name).toBeGreaterThan(0)
      for (const entry of paths) expect(entry, name).toMatch(/^src\/Orbit\.Application\/Chat\/.+\.cs: [A-Za-z]+(?:, [A-Za-z]+)*$/u)
    }
  })

  it('gives each family an English case and a pt-BR case', () => {
    expect(familyProblems(corpus)).toEqual([])
  })

  it.each([['Habit month', 'composition-habit-month-en', 'en'], ['Placement', 'composition-placement-pt-BR', 'pt-BR'],
    ['Recovery of a create preview', 'composition-preview-recovery-en', 'en'], ['No changes', 'composition-no-changes-pt-BR', 'pt-BR'],
    ['Denied writes', 'composition-denied-writes-en', 'en'], ['Capacity', 'edge-free-limit-pt', 'pt-BR']])(
    'fails for the family %s without its case %s', (name, id, locale) => {
      expect(familyProblems(without(id))).toEqual([`${name}: no ${locale} case`])
    })

  it('reads the old code paths of a case from the family that it covers', () => {
    const entry = corpus.find(({ metadata }) => metadata.id === 'composition-habit-month-en')
    expect(legacyPathsOf(entry)).toEqual(families.find(({ name }) => name === 'Habit month').paths)
  })

  it.each([['Brain dump', 6, 2], ['Restart', 8, 1], ['One small step', 14, 1], ['Habit month', 2, 1], ['Ranking', 2, 1], ['Suggestions', 6, 2],
    ['Offers', 70, 1], ['Offers in a preview', 30, 1], ['Placement', 2, 1], ['Pending parents', 4, 1], ['Explicit headings', 2, 1],
    ['Habit proposals', 6, 1], ['Revision of a held preview', 2, 1], ['Recovery of a create preview', 2, 1], ['Day summary', 2, 1],
    ['Feature help', 4, 1], ['Empty read', 3, 1], ['No changes', 2, 1], ['Capacity', 2, 1], ['Record selection', 36, 3],
    ['Answered selection', 8, 1], ['Denied writes', 2, 1]])('gives the family %s its %i cases and %i old code paths', (name, cases, count) => {
    const { paths } = families.find((family) => family.name === name)
    expect(paths).toHaveLength(count)
    expect(casesWith(paths)).toHaveLength(cases)
  })

  it('holds no record id and no tool name in a new family case', () => {
    const added = corpus.filter((entry) => ['habit-month', 'no-changes', 'denied-writes', 'preview-recovery', 'placement', 'capacity'].includes(entry.metadata.family))
    expect(added).toHaveLength(11)
    for (const { metadata, vars } of added) {
      expect(JSON.stringify(vars.outcome), metadata.id).not.toMatch(/\{(?:habitId|secondHabitId)\}|[0-9a-f]{8}-[0-9a-f]{4}-/u)
      expect(vars.expectations, metadata.id).toBeUndefined()
    }
  })
})
