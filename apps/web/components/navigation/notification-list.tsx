'use client'

import { useCallback, useMemo } from 'react'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { useTranslations } from 'next-intl'
import { ListScope } from '@/components/motion/list-motion'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { noticeRowHeight } from '@/lib/row-heights'
import type { RowRoom } from '@/lib/text-lines'
import { NotificationRow } from './notification-row'

interface NotificationListProps {
  items: NotificationItem[]
  scope: string
  onOpen: (item: NotificationItem) => void
  onDelete: (item: NotificationItem) => void
  hasMore: boolean
  isLoadingMore: boolean
  loadMoreFailed: boolean
  onLoadMore: () => void
}

const rowHeight = ({ item }: { item: NotificationItem }, room: RowRoom) => noticeRowHeight(item, room)

/** The notices as one plain column. The empty, loading and error states are whole screens of the inbox. */
export function NotificationList({ items, scope, onOpen, onDelete, hasMore, isLoadingMore, loadMoreFailed, onLoadMore }: Readonly<NotificationListProps>) {
  const t = useTranslations()
  const rows = useMemo(() => items.map((item) => ({ key: item.id, item })), [items])
  const renderRow = useCallback(({ item }: (typeof rows)[number]) => <NotificationRow item={item} onOpen={onOpen} onDelete={onDelete} />, [onOpen, onDelete])
  return (
    <>
      <div role="list" tabIndex={-1} aria-label={t('notifications.title')} className="k-list lg:max-w-[640px]">
        <ListScope scope={scope}><VirtualRows rows={rows} estimate={rowHeight} renderRow={renderRow} onNearEnd={hasMore && !isLoadingMore && !loadMoreFailed ? onLoadMore : undefined} /></ListScope>
      </div>
      {isLoadingMore ? <p role="status" className="k-cap">{t('common.loading')}</p> : null}
      {loadMoreFailed && !isLoadingMore ? <InlineLoadError message={t('notifications.loadMoreError')} onRetry={onLoadMore} /> : null}
    </>
  )
}
