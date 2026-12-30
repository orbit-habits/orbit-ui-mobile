'use client'

import { useEffect, useState } from 'react'
import { createStore, useStore } from 'zustand'
import { createHabitViewSearchField, isHabitViewFiltering, type HabitViewSearchField } from '@orbit/shared/hooks'
import { useUIStore } from '@/stores/ui-store'

export function clearHabitViewFrequency(field: HabitViewSearchField) {
  useUIStore.getState().setFilters({ frequencyUnit: undefined })
  field.requestFocus()
}

/** The filter of one list view. The letters live in `field`, so a letter renders the field and never the page. */
export function useHabitViewSearch(view: string) {
  const [held, setHeld] = useState(() => ({ view, field: createHabitViewSearchField(view, createStore) }))
  const current = held.view === view ? held : { view, field: createHabitViewSearchField(view, createStore) }
  if (current !== held) setHeld(current)
  const { field } = current
  const query = useStore(field.store, (state) => state.query)
  const filtering = useStore(field.store, isHabitViewFiltering)
  useEffect(() => field.stop, [field])
  return { view, field, query, filtering, clearFrequency: () => clearHabitViewFrequency(field), clear: field.clear, changeText: field.changeText }
}
