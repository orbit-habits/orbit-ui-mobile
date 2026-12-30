import { useEffect } from 'react'
import { createUseHabitSearch } from '@orbit/shared/hooks'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'
import { useAccountScopedState } from './use-session-reset'
import { useSearchHabits } from './use-habit-queries'
import { useProfile } from './use-profile'

const useSearch = createUseHabitSearch({ useScopedState: useAccountScopedState, useEffect, useSearchHabits })

export function useHabitSearch() {
  'use no memo' // WHY: React Compiler would cache this clock read, so the day would not advance. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { profile } = useProfile()
  const today = formatAPIDateInTimeZone(new Date(), profile?.timeZone)
  return { ...useSearch(), today }
}
