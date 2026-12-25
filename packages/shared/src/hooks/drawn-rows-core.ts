import type { CommandHabitEntry } from '../utils/command-habit-list'
import type { SearchSection } from '../utils/search-presentation'
import type { StateHook } from './state-adapter'

/** The rows that one piece of work draws. */
export const DRAWN_ROWS = 12

export interface DrawnSection extends Omit<SearchSection, 'entries'> {
  pieces: readonly (readonly CommandHabitEntry[])[]
}

interface DrawnRowsAdapters {
  useState: StateHook
  useMemo: <Value>(make: () => Value, dependencies: readonly unknown[]) => Value
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
  startTransition: (update: () => void) => void
}

function cutIntoPieces(sections: readonly SearchSection[]): DrawnSection[] {
  return sections.map(({ entries, ...section }) => ({
    ...section,
    pieces: Array.from({ length: Math.ceil(entries.length / DRAWN_ROWS) }, (_, index) => entries.slice(index * DRAWN_ROWS, (index + 1) * DRAWN_ROWS)),
  }))
}

/** Gives the first rows of a search at once and the others piece by piece, so the time of one letter does not grow with the number of results. */
export function createUseDrawnRows({ useState, useMemo, useEffect, startTransition }: DrawnRowsAdapters) {
  return function useDrawnRows(sections: readonly SearchSection[]): DrawnSection[] {
    const cut = useMemo(() => cutIntoPieces(sections), [sections])
    const total = cut.reduce((count, section) => count + section.pieces.length, 0)
    const [drawn, setDrawn] = useState(1)
    useEffect(() => {
      if (drawn < total) startTransition(() => setDrawn(drawn + 1))
    }, [drawn, total])
    let left = drawn
    const visible: DrawnSection[] = []
    for (const section of cut) {
      if (left <= 0) break
      visible.push({ ...section, pieces: section.pieces.slice(0, left) })
      left -= section.pieces.length
    }
    return visible
  }
}
