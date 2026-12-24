import { describe, expect, it } from 'vitest'
import { bandOutcomes } from '../chat/band-outcomes'

const of = (...metas: string[]) => metas.map((meta) => ({ meta }))

describe('bandOutcomes', () => {
  it.each([
    { name: 'one change alone is large', changes: of('Tomorrow, 7:00'), seen: ['large'] },
    { name: 'the changes of one day share one line over them', changes: of('Today', 'Today', 'Tomorrow', 'Tomorrow', 'Tomorrow'), seen: ['lead', 'none', 'lead', 'none', 'none'] },
    { name: 'changes with different outcomes keep a small line each', changes: of('Every day', 'Monday'), seen: ['small', 'small'] },
    { name: 'one change of its own beside a shared day', changes: of('Today', 'Tomorrow', 'Tomorrow'), seen: ['small', 'lead', 'none'] },
    { name: 'a change with no outcome shows none', changes: of('', ''), seen: ['none', 'none'] },
  ])('$name', ({ changes, seen }) => { expect(bandOutcomes(changes)).toEqual(seen) })

  it('starts again under a new group and never joins a sub-habit', () => {
    expect(bandOutcomes([
      { meta: 'Every day', groupHeading: 'Habits' }, { meta: 'Every day', indented: true },
      { meta: 'Every day', groupHeading: 'Tasks' }, { meta: 'Every day' },
    ])).toEqual(['small', 'small', 'lead', 'none'])
  })
})
