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
import { createUseRecordListController } from '@orbit/shared/chat'
import type { BlockFrameItem } from '@orbit/shared/contracts/blocks'
import { BlockFrame } from './read-block-frame'
import { Check, ChevronDown, Filter, X } from '@/components/ui/icons'
import { apiClient } from '@/lib/api-client'
import { useMarkNotificationRead } from '@/hooks/use-notifications'
import { getAccountGeneration, subscribeToAccountGeneration } from '@/lib/session-epoch'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const useRecordListController = createUseRecordListController({
  useState,
  useEffect,
  getAccountGeneration,
  subscribeToAccountGeneration,
  fetchPage: (kind, cursor) => apiClient(`${API.chat.records}/${kind}?cursor=${encodeURIComponent(cursor)}`, undefined, recordListCardSchema),
})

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
  const [filterFocused, setFilterFocused] = useState(false)
  const filterRef = useRef<TextInput>(null)
  const state = useRecordListController({ recordList, locale: i18n.language, markRead: markRead.mutateAsync, t })
  const rows: BlockFrameItem[] = state.rowsData.map(({ item, unread, meta, markReadLabel }) => ({
    id: item.id,
    label: <RecordTitle item={item} unread={unread} locale={i18n.language} />,
    wrapLabel: true,
    meta,
    wrapMeta: true,
    control: unread ? <IconButton label={markReadLabel} onClick={() => void state.markNotification(item.id)}><Check size={20} strokeWidth={2} color={tokens.fg2} /></IconButton> : undefined,
  }))
  return <View style={{ width: '100%' }}>
    <BlockFrame state={state.failure ? 'partiallyFailed' : 'resting'} title={t(`chat.recordList.title.${recordList.kind}`)}
      count={t('chat.recordList.count', { shown: state.displayedItems.length, total: recordList.totalCount })} items={rows}
      body={<View style={{ gap: 8 }} accessibilityLiveRegion="polite">{recordList.totalCount > 20 ? <View><IconButton label={t('chat.recordList.filterAction')} accessibilityRole="button" onPress={() => filterRef.current?.focus()}><Filter size={20} strokeWidth={1.5} accessible={false} /></IconButton><TypedTextInput ref={filterRef} accessibilityLabel={t('chat.recordList.filter')} value={state.query} onChangeText={state.setQuery} onFocus={() => setFilterFocused(true)} onBlur={() => setFilterFocused(false)} style={recordFilterStyle(tokens, filterFocused)} /></View> : null}{state.displayedItems.length === 0 ? <Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.recordList.empty')}</Text> : null}{state.displayedItems.length > 0 && state.visibleItems.length === 0 ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}><Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.recordList.noMatches', { query: state.query.trim() })}</Text><IconButton label={t('chat.recordList.clearFilter')} onClick={() => state.setQuery('')}><X size={20} strokeWidth={1.5} accessible={false} /></IconButton></View> : null}{state.hasTemplateOverLimit ? <Text style={{ color: tokens.fg3, fontSize: 14 }}>{t('chat.recordList.templateLimit')}</Text> : null}<Text accessibilityRole="summary" style={{ color: tokens.statusBadText, fontSize: 14 }}>{state.failure ?? ''}</Text></View>}
      actions={<>{!recordList.read && state.nextCursor ? <IconButton label={t('chat.recordList.more')} loading={state.loadingMore} onClick={() => void state.showMore()}><ChevronDown size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}</>} />
  </View>
}
