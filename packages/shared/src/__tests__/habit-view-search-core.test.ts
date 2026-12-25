import { describe, expect, it } from 'vitest'
import { createHabitViewSearchState, isHabitViewFiltering, updateHabitViewSearch } from '../hooks/habit-view-search-core'

describe('scoped habit search', () => {
  it.each(['today', 'all', 'general'])('publishes trimmed search text only when the %s debounce flushes', (view) => {
    const initial = createHabitViewSearchState(view)
    expect(initial).toEqual({ view, text: '', query: '' })
    const typed = updateHabitViewSearch(initial, { type: 'text', text: '  walk  ' })
    expect(typed).toEqual({ view, text: '  walk  ', query: '' })
    const searched = updateHabitViewSearch(typed, { type: 'flush', view })
    expect(searched).toEqual({ view, text: '  walk  ', query: 'walk' })
    expect(updateHabitViewSearch(searched, { type: 'clear' })).toEqual(initial)
  })

  it('empties the search on clear and rejects a stale flush from the previous view', () => {
    const typed = updateHabitViewSearch(createHabitViewSearchState('all'), { type: 'text', text: 'walk' })
    const cleared = updateHabitViewSearch(typed, { type: 'clear' })
    expect(updateHabitViewSearch(cleared, { type: 'flush', view: 'all' })).toEqual({ view: 'all', text: '', query: '' })
    const next = updateHabitViewSearch(createHabitViewSearchState('general'), { type: 'text', text: 'read' })
    expect(updateHabitViewSearch(next, { type: 'flush', view: 'all' })).toEqual({ view: 'general', text: 'read', query: '' })
    expect(updateHabitViewSearch(next, { type: 'flush', view: 'general' }).query).toBe('read')
  })

  it('removes a previous query when its replacement contains only whitespace', () => {
    const searched = { view: 'all', text: 'walk', query: 'walk' }
    const cleared = updateHabitViewSearch(searched, { type: 'text', text: '   ' })
    expect(updateHabitViewSearch(cleared, { type: 'flush', view: 'all' })).toEqual({ view: 'all', text: '   ', query: '' })
  })
})

describe('the filter field of the habit list', () => {
  it('counts as a filter from the first typed letter until the request of the cleared text is gone', () => {
    const empty = createHabitViewSearchState('all')
    expect(isHabitViewFiltering(empty)).toBe(false)
    expect(isHabitViewFiltering({ ...empty, text: '   ' })).toBe(false)
    const typed = updateHabitViewSearch(empty, { type: 'text', text: 'vit' })
    expect(isHabitViewFiltering(typed)).toBe(true)
    const searched = updateHabitViewSearch(typed, { type: 'flush', view: 'all' })
    const cleared = updateHabitViewSearch(searched, { type: 'text', text: '' })
    expect(isHabitViewFiltering(cleared)).toBe(true)
    expect(isHabitViewFiltering(updateHabitViewSearch(cleared, { type: 'flush', view: 'all' }))).toBe(false)
  })
})
