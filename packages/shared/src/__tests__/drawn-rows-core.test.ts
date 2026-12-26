import { createElement, startTransition, useEffect, useMemo, useState } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createUseDrawnRows, DRAWN_ROWS } from '../hooks/drawn-rows-core'
import type { SearchSection } from '../utils/search-presentation'
import { createMockHabit } from './factories'

const useDrawnRows = createUseDrawnRows({ useState, useMemo, useEffect, startTransition })
const entriesOf = (count: number, name: string) => Array.from({ length: count }, (_, index) => ({ habit: createMockHabit({ id: `${name}-${index}` }), parentTitle: null }))

beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => vi.unstubAllGlobals())

it('draws a long search in pieces, in order, and ends with every row of both sections', () => {
  const sections: SearchSection[] = [
    { id: 'habits', headingKey: 'command.groups.search', entries: entriesOf(30, 'open') },
    { id: 'completed', headingKey: 'charts.bar.completed', entries: entriesOf(15, 'done') },
  ]
  const drawings: string[][] = []
  function Rows() {
    const ids = useDrawnRows(sections).flatMap((section) => section.pieces.flat().map(({ habit }) => habit.id))
    useEffect(() => { drawings.push(ids) }, [ids.length])
    return null
  }
  void act(() => { create(createElement(Rows)) })
  const every = sections.flatMap(({ entries }) => entries.map(({ habit }) => habit.id))
  expect(drawings[0]).toEqual(every.slice(0, DRAWN_ROWS))
  drawings.forEach((ids, index) => {
    expect(ids).toEqual(every.slice(0, ids.length))
    expect(ids.length - (drawings[index - 1]?.length ?? 0)).toBeLessThanOrEqual(DRAWN_ROWS)
  })
  expect(drawings.at(-1)).toEqual(every)
})
