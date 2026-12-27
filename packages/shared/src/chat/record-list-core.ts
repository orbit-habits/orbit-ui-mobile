import type { StateHook } from '../hooks/state-adapter'
import type { RecordListCard } from '../types/chat'
import { getDateTimeFormat, getNumberFormat } from '../utils/intl-format-cache'

type RecordItem = RecordListCard['items'][number]
type RecordStateHook = StateHook

export function filterRecordListItems(items: RecordItem[], query: string, locale: string): RecordItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase(locale)
  return normalizedQuery
    ? items.filter((item) => `${item.title} ${item.detail ?? ''}`.toLocaleLowerCase(locale).includes(normalizedQuery))
    : items
}

export function isUnreadRecord(kind: RecordListCard['kind'], item: RecordItem, readIds: ReadonlySet<string>): boolean {
  return kind === 'notifications' && item.isRead === false && !readIds.has(item.id)
}

export function createUseRecordListController({
  useState,
  useEffect,
  getAccountGeneration,
  subscribeToAccountGeneration,
  fetchPage,
}: {
  useState: RecordStateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  getAccountGeneration: () => number
  subscribeToAccountGeneration: (listener: () => void) => () => void
  fetchPage: (kind: RecordListCard['kind'], cursor: string) => Promise<RecordListCard>
}) {
  return function useRecordListController({
    recordList,
    locale,
    markRead,
    t,
  }: {
    recordList: RecordListCard
    locale: string
    markRead: (id: string) => Promise<unknown>
    t: (key: string, values?: Record<string, string | number | Date>) => string
  }) {
    const [items, setItems] = useState(recordList.items)
    const [nextCursor, setNextCursor] = useState(recordList.nextCursor)
    const [readIds, setReadIds] = useState<Set<string>>(new Set())
    const [failure, setFailure] = useState<string | null>(null)
    const [loadingMore, setLoadingMore] = useState(false)
    const [query, setQuery] = useState('')

    useEffect(() => subscribeToAccountGeneration(() => {
      setItems(recordList.items)
      setNextCursor(recordList.nextCursor)
      setReadIds(new Set())
      setFailure(null)
      setLoadingMore(false)
      setQuery('')
    }), [recordList])

    async function markNotification(id: string) {
      const generation = getAccountGeneration()
      setReadIds((current) => new Set(current).add(id))
      setFailure(null)
      try {
        await markRead(id)
      } catch {
        if (generation !== getAccountGeneration()) return
        setReadIds((current) => {
          const next = new Set(current)
          next.delete(id)
          return next
        })
        setFailure(t('chat.recordList.markReadError'))
      }
    }

    async function showMore() {
      if (!nextCursor || loadingMore) return
      const generation = getAccountGeneration()
      setLoadingMore(true)
      setFailure(null)
      try {
        const page = await fetchPage(recordList.kind, nextCursor)
        if (generation !== getAccountGeneration()) return
        setItems((current) => [...current, ...page.items])
        setNextCursor(page.nextCursor)
      } catch {
        if (generation === getAccountGeneration()) setFailure(t('chat.recordList.moreError'))
      } finally {
        if (generation === getAccountGeneration()) setLoadingMore(false)
      }
    }

    const displayedItems = recordList.read ? recordList.items : items
    const dateFormatter = getDateTimeFormat(locale, { dateStyle: 'medium' })
    const visibleItems = filterRecordListItems(displayedItems, query, locale)
    const rowsData = visibleItems.map((item) => {
      const unread = isUnreadRecord(recordList.kind, item, readIds)
      const keyState = recordList.kind === 'keys' && item.state ? t(`chat.recordList.keyState.${item.state}`) : null
      const itemCount = recordList.kind === 'templates' && item.count != null
        ? t('chat.recordList.templateCount', { count: item.count })
        : null
      const details = [
        unread ? t('chat.recordList.unread') : null,
        item.detail,
        item.value == null ? null : getNumberFormat(locale).format(item.value),
        item.date ? dateFormatter.format(new Date(item.date)) : null,
        itemCount,
        keyState,
      ].filter(Boolean)
      return {
        item,
        unread,
        meta: details.join(' · '),
        markReadLabel: t('notifications.markRead', { title: item.title }),
      }
    })

    return {
      items,
      nextCursor,
      failure,
      loadingMore,
      query,
      setQuery,
      displayedItems,
      visibleItems,
      rowsData,
      markNotification,
      showMore,
      hasTemplateOverLimit: recordList.kind === 'templates' && items.some((item) => (item.count ?? 0) > 20),
    }
  }
}
