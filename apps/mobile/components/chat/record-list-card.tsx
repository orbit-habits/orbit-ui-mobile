import { IconButton } from '@/components/ui/icon-button'
import { TypedTextInput } from '@/components/ui/typed-text-input'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Text, type TextInput, View } from 'react-native'
import { API } from '@orbit/shared/api'
import { recordListCardSchema, type RecordListCard as RecordListCardData } from '@orbit/shared/types/chat'
import { formatReadWindow } from '@orbit/shared/chat/read-block-core'
import { filterRecordListItems, isUnreadRecord } from '@orbit/shared/chat'
import type { BlockFrameItem } from '@orbit/shared/contracts/blocks'
import { BlockFrame } from './read-block-frame'
import { Check, X, ChevronDown, Filter } from '@/components/ui/icons'
import { apiClient } from '@/lib/api-client'
import { useMarkNotificationRead } from '@/hooks/use-notifications'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { getDateTimeFormat, getNumberFormat } from '@orbit/shared/utils'

function recordFilterStyle(tokens: ReturnType<typeof createTokensV2>, focused: boolean) {
  return {
    minHeight: TOUCH_TARGET_MIN,
    borderWidth: focused ? 2 : 1,
    borderColor: focused ? tokens.primary : tokens.borderControl,
    borderRadius: 8,
    paddingHorizontal: SPACING.s12,
    color: tokens.fg1,
    fontSize: 14,
  }
}

function RecordTitle({ item, unread, locale }: Readonly<{ item: RecordListCardData['items'][number]; unread: boolean; locale: string }>) {
  const typography = { size: 'sm', weight: unread ? 600 : 400, tone: unread ? 'fg1' : 'fg2' } as const
  if (item.logDate) return <PersonalText {...typography}>{formatReadWindow({ from: item.logDate, to: item.logDate }, locale)}</PersonalText>
  return <PersonalTextDetails outset typography={{ ...typography, leading: 'readable' }}>{item.title}</PersonalTextDetails>
}

export function RecordListCard({ recordList }: Readonly<{ recordList: RecordListCardData }>) {
  const { t, i18n } = useTranslation()
  const markRead = useMarkNotificationRead()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [items, setItems] = useState(recordList.items)
  const [nextCursor, setNextCursor] = useState(recordList.nextCursor)
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [failure, setFailure] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [query, setQuery] = useState('')
  const [filterFocused, setFilterFocused] = useState(false)
  const filterRef = useRef<TextInput>(null)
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
      await markRead.mutateAsync(id)
    } catch {
      if (generation !== getAccountGeneration()) return
      setReadIds((current) => { const next = new Set(current); next.delete(id); return next })
      setFailure(t('chat.recordList.markReadError'))
    }
  }

  async function showMore() {
    if (!nextCursor || loadingMore) return
    const generation = getAccountGeneration()
    setLoadingMore(true)
    setFailure(null)
    try {
      const page = await apiClient(`${API.chat.records}/${recordList.kind}?cursor=${encodeURIComponent(nextCursor)}`, undefined, recordListCardSchema)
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
  const date = getDateTimeFormat(i18n.language, { dateStyle: 'medium' })
  const visibleItems = filterRecordListItems(displayedItems, query, i18n.language)
  const rows: BlockFrameItem[] = visibleItems.map((item) => {
    const unread = isUnreadRecord(recordList.kind, item, readIds)
    const keyState = recordList.kind === 'keys' && item.state ? t(`chat.recordList.keyState.${item.state}`) : null
    const itemCount = recordList.kind === 'templates' && item.count != null
      ? t('chat.recordList.templateCount', { count: item.count }) : null
    const details = [unread ? t('chat.recordList.unread') : null, item.detail, item.value == null ? null : getNumberFormat(i18n.language).format(item.value), item.date ? date.format(new Date(item.date)) : null, itemCount, keyState].filter(Boolean)
    return {
      id: item.id,
      label: <RecordTitle item={item} unread={unread} locale={i18n.language} />,
      wrapLabel: true,
      meta: details.join(' · '),
      wrapMeta: true,
      control: unread ? <IconButton label={t('notifications.markRead', { title: item.title })} onClick={() => void markNotification(item.id)}><Check size={20} strokeWidth={2} color={tokens.fg2} /></IconButton> : undefined,
    }
  })
  return <View style={{ width: '100%' }}>
    <BlockFrame state={failure ? 'partiallyFailed' : 'resting'} title={t(`chat.recordList.title.${recordList.kind}`)}
      count={t('chat.recordList.count', { shown: displayedItems.length, total: recordList.totalCount })} items={rows}
      body={<View style={{ gap: 8 }} accessibilityLiveRegion="polite">{recordList.totalCount > 20 ? <View><IconButton label={t('chat.recordList.filterAction')} accessibilityRole="button" onPress={() => filterRef.current?.focus()}><Filter size={20} strokeWidth={1.5} accessible={false} /></IconButton><TypedTextInput ref={filterRef} accessibilityLabel={t('chat.recordList.filter')} value={query} onChangeText={setQuery} onFocus={() => setFilterFocused(true)} onBlur={() => setFilterFocused(false)} style={recordFilterStyle(tokens, filterFocused)} /></View> : null}{displayedItems.length === 0 ? <Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.recordList.empty')}</Text> : null}{displayedItems.length > 0 && visibleItems.length === 0 ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}><Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.recordList.noMatches', { query: query.trim() })}</Text><IconButton label={t('chat.recordList.clearFilter')} onClick={() => setQuery('')}><X size={20} strokeWidth={1.5} accessible={false} /></IconButton></View> : null}{recordList.kind === 'templates' && items.some((item) => (item.count ?? 0) > 20) ? <Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.recordList.templateLimit')}</Text> : null}<Text accessibilityRole="summary" style={{ color: tokens.statusBadText, fontSize: 14 }}>{failure ?? ''}</Text></View>}
      actions={<>{!recordList.read && nextCursor ? <IconButton label={t('chat.recordList.more')} loading={loadingMore} onClick={() => void showMore()}><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}</>} />
  </View>
}
