import { describe, expect, it } from 'vitest'
import { families, familyProblems, legacyPathsOf } from '../families.mjs'
import { readCorpus } from '../grade-method.mjs'

const corpus = readCorpus()
const without = (id) => corpus.filter((entry) => entry.metadata.id !== id)
const covering = (name) => corpus.filter((entry) => families.find((family) => family.name === name).covers(entry)
  && (name !== 'Offers in a preview' || entry.vars.outcome?.changes != null))

describe('the request families with code of their own', () => {
  it('lists the 22 families, each with an old code path of orbit-api', () => {
    expect(families).toHaveLength(22)
    expect(new Set(families.map(({ name }) => name)).size).toBe(22)
    for (const { name, paths } of families) {
      expect(paths.length, name).toBeGreaterThan(0)
      for (const entry of paths) expect(entry, name).toMatch(/^src\/Orbit\.Application\/Chat\/.+\.cs: [A-Za-z]+(?:, [A-Za-z]+)*$/u)
    }
  })

  it('gives each family an English case and a pt-BR case, and each case its old code paths', () => {
    expect(familyProblems(corpus)).toEqual([])
    for (const entry of corpus) expect(entry.metadata.legacyPaths ?? [], entry.metadata.id).toEqual(legacyPathsOf(entry))
  })

  it.each([['Habit month', 'composition-habit-month-en', 'en'], ['Placement', 'composition-placement-pt-BR', 'pt-BR'],
    ['Recovery of a create preview', 'composition-preview-recovery-en', 'en'], ['No changes', 'composition-no-changes-pt-BR', 'pt-BR'],
    ['Denied writes', 'composition-denied-writes-en', 'en'], ['Capacity', 'edge-free-limit-pt', 'pt-BR']])(
    'fails for the family %s without its case %s', (name, id, locale) => {
      expect(familyProblems(without(id))).toEqual([`${name}: no ${locale} case`])
    })

  it('fails for a family case with no old code path', () => {
    const stripped = corpus.map((entry) => entry.metadata.id !== 'composition-habit-month-en' ? entry
      : { ...entry, metadata: { ...entry.metadata, legacyPaths: [] } })
    expect(familyProblems(stripped)).toEqual([`composition-habit-month-en: no old code path ${families.find(({ name }) => name === 'Habit month').paths[0]}`])
  })

  it('fails for a family case that names only some of its old code paths', () => {
    const [first] = legacyPathsOf(corpus.find((entry) => entry.metadata.id === 'composition-existing-parents-en'))
    const partial = corpus.map((entry) => entry.metadata.id !== 'composition-existing-parents-en' ? entry
      : { ...entry, metadata: { ...entry.metadata, legacyPaths: [first] } })
    expect(familyProblems(partial)).toHaveLength(1)
  })

  it.each([['Habit month', 2], ['Recovery of a create preview', 2], ['No changes', 2], ['Denied writes', 2], ['Placement', 2], ['Capacity', 2],
    ['Offers in a preview', 30]])('counts the cases of %s', (name, count) => {
    expect(covering(name)).toHaveLength(count)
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
