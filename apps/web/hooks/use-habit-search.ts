'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useAccountScopedState } from './use-session-reset'
import { useSearchHabits } from './use-habit-queries'
import { useProfile } from './use-profile'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'

const HISTORY_KEY = 'orbitSearch'

function rememberedText(): string {
  const state = window.history.state as Record<string, unknown> | null
  const words = state?.[HISTORY_KEY]
  return typeof words === 'string' ? words : ''
}

/** Searches the habits. With `remember` the words stay in the browser history of this tab, never in the address, because the name of a habit is private. */
export function useHabitSearch({ remember = false }: Readonly<{ remember?: boolean }> = {}) {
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

  const restore = useEffectEvent(() => {
    const words = remember ? rememberedText() : ''
    if (!words) return
    setText(words)
    setQuery(words.trim())
  })
  useEffect(() => { restore() }, [])

  function changeText(value: string) {
    if (remember) window.history.replaceState({ ...(window.history.state as Record<string, unknown> | null), [HISTORY_KEY]: value }, '')
    setText(value)
    setPage(1)
  }

  return { ...response, today, text, query, page, setPage, changeText, busy, showLoading: busy && showLoading }
}
