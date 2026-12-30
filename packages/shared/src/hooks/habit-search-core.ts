import type { HabitsFilter } from '../types/habit'
import type { NormalizedHabitQueryData } from '../utils/habit-normalization'
import type { StateHook } from './state-adapter'

const SEARCH_DELAY = 300
const FIRST_REQUEST = { query: '', page: 1 }

interface SearchResponse {
  data: NormalizedHabitQueryData | undefined
  dataUpdatedAt: number
  isError: boolean
  isFetching: boolean
  isPending: boolean
}

interface Answer {
  data: NormalizedHabitQueryData
  updatedAt: number
  query: string
  page: number
}

export function createUseHabitSearch<Response extends SearchResponse>({
  useScopedState,
  useEffect,
  useSearchHabits,
}: {
  useScopedState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useSearchHabits: (filters: HabitsFilter) => Response
}) {
  return function useHabitSearchState() {
    const [text, setText] = useScopedState('')
    const [request, setRequest] = useScopedState(FIRST_REQUEST)
    const [previous, setPrevious] = useScopedState<Answer | null>(null)
    const [loadingForWords, setLoadingForWords] = useScopedState<boolean | null>(null)
    const { query, page } = request
    const response = useSearchHabits({ search: query, page, pageSize: 20 })
    const words = text.trim()
    const hasWords = words !== ''
    const isCurrent = words === query
    const isError = isCurrent && response.isError
    const busy = !isCurrent || response.isFetching || response.isPending
    const { data, dataUpdatedAt } = response
    const current = isCurrent && data ? { data, updatedAt: dataUpdatedAt, query, page } : null

    const displayed = current ?? (!isError && words ? previous : null)

    // https://github.com/orbit-habits/orbit-tickets/issues/3165
    useEffect(() => {
      if (!isCurrent || !query || !data) return
      setPrevious((held) => {
        return held && held.updatedAt === dataUpdatedAt && held.query === query && held.page === page
          ? held
          : { data, updatedAt: dataUpdatedAt, query, page }
      })
    }, [isCurrent, data, dataUpdatedAt, query, page, setPrevious])

    useEffect(() => {
      if (isCurrent) return
      const timer = setTimeout(() => setRequest({ query: words, page: 1 }), SEARCH_DELAY)
      return () => clearTimeout(timer)
    }, [isCurrent, setRequest, words])

    useEffect(() => {
      const timer = setTimeout(() => setLoadingForWords(busy ? hasWords : null), busy ? SEARCH_DELAY : 0)
      return () => clearTimeout(timer)
    }, [busy, hasWords, setLoadingForWords])

    function changeText(value: string) {
      setText(value)
      if (!value.trim()) {
        setPrevious(null)
        setLoadingForWords(null)
        setRequest(FIRST_REQUEST)
      }
    }

    return {
      ...response, text, query, isError, data: displayed?.data,
      resultQuery: displayed?.query ?? query, page: displayed?.page ?? page,
      setPage: (next: number) => setRequest({ query, page: next }),
      restoreText: (value: string) => { setText(value); setRequest({ query: value.trim(), page: 1 }) },
      changeText, busy, showLoading: busy && loadingForWords === hasWords,
    }
  }
}
