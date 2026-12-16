'use client'

import { useEffect, useState } from 'react'
import { useAccountScopedState } from './use-session-reset'
import { useSearchHabits } from './use-habit-queries'
import { useProfile } from './use-profile'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'

export function useHabitSearch() {
  'use no memo' // WHY: React Compiler would cache this clock read, so the day would not advance. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { profile } = useProfile()
  const today = formatAPIDateInTimeZone(new Date(), profile?.timeZone)
  const [text, setText] = useAccountScopedState('')
  const [query, setQuery] = useAccountScopedState('')
  const [page, setPage] = useAccountScopedState(1)
  const [showLoading, setShowLoading] = useState(false)
  const response = useSearchHabits({ search: query, page, pageSize: 20 })
  const busy = text.trim() !== query || response.isFetching || response.isPending

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [setQuery, text])

  useEffect(() => {
    const timer = setTimeout(() => setShowLoading(busy), busy ? 300 : 0)
    return () => clearTimeout(timer)
  }, [busy])

  function changeText(value: string) {
    setText(value)
    setPage(1)
  }

  return { ...response, today, text, query, page, setPage, changeText, busy, showLoading: busy && showLoading }
}
