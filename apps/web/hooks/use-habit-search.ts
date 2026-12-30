'use client'

import { useEffect, useEffectEvent } from 'react'
import { createUseHabitSearch } from '@orbit/shared/hooks'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'
import { useAccountScopedState } from './use-session-reset'
import { useSearchHabits } from './use-habit-queries'
import { useProfile } from './use-profile'

const HISTORY_KEY = 'orbitSearch'
const useSearch = createUseHabitSearch({ useScopedState: useAccountScopedState, useEffect, useSearchHabits })

/** With remember set, the search words stay in the history of this tab. */
export function useHabitSearch({ remember = false }: Readonly<{ remember?: boolean }> = {}) {
  'use no memo' // WHY: React Compiler would cache this clock read, so the day would not advance. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { profile } = useProfile()
  const today = formatAPIDateInTimeZone(new Date(), profile?.timeZone)
  const { changeText, restoreText, ...search } = useSearch()
  const restore = useEffectEvent(() => {
    if (!remember) return
    const state = window.history.state as Record<string, unknown> | null
    const words = state?.[HISTORY_KEY]
    if (typeof words === 'string' && words) restoreText(words)
  })
  useEffect(() => { restore() }, [])

  return { ...search, today, changeText: (value: string) => {
    if (remember) window.history.replaceState({ ...(window.history.state as Record<string, unknown> | null), [HISTORY_KEY]: value }, '')
    changeText(value)
  } }
}
