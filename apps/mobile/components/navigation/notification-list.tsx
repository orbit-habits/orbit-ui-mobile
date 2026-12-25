import { memo, useCallback } from 'react'
import { View, type ListRenderItemInfo } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { LongRows } from '@/components/kit/long-rows'
import { Caption } from '@/components/kit/words'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { NotificationRow } from './notification-row'

const MemoRow = memo(NotificationRow)
const keyOf = (item: NotificationItem) => item.id

/** The notices as one column that draws only the rows near the screen. The empty, loading and error states are whole screens of the inbox. */
export function NotificationList({ items, onOpen, onDelete, hasMore, isLoadingMore, loadMoreFailed, onLoadMore }: Readonly<{
  items: NotificationItem[]
  onOpen: (item: NotificationItem) => void
  onDelete: (item: NotificationItem) => void
  hasMore: boolean
  isLoadingMore: boolean
  loadMoreFailed: boolean
  onLoadMore: () => void
}>) {
  const { t } = useTranslation()
  const renderRow = useCallback(({ item, index }: ListRenderItemInfo<NotificationItem>) => (
    <MemoRow item={item} index={index} onOpen={onOpen} onDelete={onDelete} />
  ), [onOpen, onDelete])
  return <>
    <LongRows label={t('notifications.title')} testID="notification-rows" rows={items} keyOf={keyOf} renderRow={renderRow} onNearEnd={hasMore && !isLoadingMore && !loadMoreFailed ? onLoadMore : undefined} />
    {isLoadingMore ? <View accessible accessibilityLiveRegion="polite"><Caption>{t('common.loading')}</Caption></View> : null}
    {loadMoreFailed && !isLoadingMore ? <InlineLoadError message={t('notifications.loadMoreError')} onRetry={onLoadMore} /> : null}
  </>
}
