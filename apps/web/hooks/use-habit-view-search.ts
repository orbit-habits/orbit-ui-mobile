'use client'

import { useCallback, useEffect, useState } from 'react'
import { createHabitViewSearchState, updateHabitViewSearch } from '@orbit/shared/hooks'

export function useHabitViewSearch(view: string) {
  const [state, setState] = useState(() => createHabitViewSearchState(view))
  if (state.view !== view) setState(createHabitViewSearchState(view))
  useEffect(() => {
    const timer = setTimeout(() => setState((current) => updateHabitViewSearch(current, { type: 'flush', view })), 300)
    return () => clearTimeout(timer)
  }, [state.text, view])
  const clear = useCallback(() => setState((current) => updateHabitViewSearch(current, { type: 'clear' })), [])
  const changeText = useCallback((text: string) => setState((current) => updateHabitViewSearch(current, { type: 'text', text })), [])
  return { ...state, clear, changeText }
}
