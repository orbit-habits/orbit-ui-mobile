'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { useNotificationInbox } from '@/hooks/use-notification-inbox'
import { useMarkNotificationRead, useMarkAllNotificationsRead, useDeleteNotification, useDeleteAllNotifications } from '@/hooks/use-notifications'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useBackLabel } from '@/hooks/use-back-label'
import { useResetOnAccountChange } from '@/hooks/use-session-reset'
import { cancelPendingNotificationDelete, clearFailedNotificationDeletes, queuePendingNotificationDelete } from '@orbit/shared/utils/pending-notification-deletes'
import { PageScreen, MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { MoreVertical } from '@/components/ui/icons'
import * as Menu from '@/components/ui/dropdown-menu'
import { RetryWay } from '@/components/kit/ways'
import { NotificationDetailModal } from './notification-detail-modal'
import { NotificationList } from './notification-list'

function NoAlerts({ top, failed, retrying, onRetry }: Readonly<{ top: ReactNode; failed: boolean; retrying: boolean; onRetry: () => void }>) {
  const t = useTranslations()
  const scene = { act: 'line', options: { target: 'sky', props: ['bottle', 'glass'], gap: 3 } } as const
  if (!failed) return <MomentScreen top={top} scene={scene} title={t('notifications.empty')} />
  return <MomentScreen announce="alert" top={top} scene={scene} title={t('notifications.loadError')} line={t('notifications.loadErrorNext')} ways={<RetryWay label={t('common.retry')} loading={retrying} focusableWhenLoading onRetry={onRetry} />} />
}

export function NotificationInbox() {
  const t = useTranslations()
  const goBack = useGoBackOrFallback()
  const backLabel = useBackLabel('/')
  const inbox = useNotificationInbox()
  const markAsRead = useMarkNotificationRead()
  const markAllAsRead = useMarkAllNotificationsRead()
  const deleteNotification = useDeleteNotification()
  const deleteAll = useDeleteAllNotifications()
  const [selected, setSelected] = useState<NotificationItem | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const detailOpening = useRef(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const menuAnchorRef = useRef<HTMLButtonElement>(null)

  const emptied = !inbox.isLoading && inbox.visibleNotifications.length === 0
  const wasFilled = useRef(false)
  useEffect(() => {
    const active = document.activeElement
    if (emptied && wasFilled.current && (!active || active === document.body)) document.querySelector<HTMLElement>('[data-screen="moment"] h1')?.focus()
    wasFilled.current = !inbox.isLoading && !emptied
  }, [emptied, inbox.isLoading])

  useResetOnAccountChange(() => {
    setSelected(null)
    setDetailOpen(false)
    detailOpening.current = false
    setConfirmOpen(false)
    setMenuOpen(false)
  })

  function requestDeleteNotification(item: NotificationItem) {
    queuePendingNotificationDelete(item.id, () => deleteNotification.mutateAsync(item.id))
  }

  const back = <TopBar onBack={() => goBack('/')} backLabel={backLabel} />
  // WHY: A read that fails and starts again sets the query back to pending, so the skeleton would return in a loop and the error would never stay. https://tanstack.com/query/v5/docs/framework/react/guides/query-retries
  const failedBefore = !inbox.data && inbox.errorUpdateCount > 0
  if (inbox.isLoading && !failedBefore) return <PageSkeleton shape="list" label={t('common.loading')} top={back} />
  if (inbox.visibleNotifications.length === 0) return <NoAlerts top={back} failed={inbox.isError || failedBefore} retrying={inbox.isFetching} onRetry={() => void inbox.refetch()} />
  const unreadCount = inbox.visibleUnreadCount
  const title = unreadCount > 0 ? `${t('notifications.title')}|${t('notifications.newCount', { count: unreadCount })}` : t('notifications.title')
  const menu = <Menu.Trigger asChild><button ref={menuAnchorRef} type="button" className="k-ib" aria-label={t('notifications.options')} aria-expanded={menuOpen} aria-controls={menuId}>
    <MoreVertical size={20} aria-hidden="true" />
  </button></Menu.Trigger>

  return (
    <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
      <PageScreen title={title} scene={{ act: 'home' }} top={<TopBar onBack={() => goBack('/')} backLabel={backLabel} tools={menu} />}>
        <NotificationList items={inbox.visibleNotifications} scope={inbox.notifications.map((item) => item.id).join(' ')}
          hasMore={inbox.hasMore} isLoadingMore={inbox.isLoadingMore} loadMoreFailed={inbox.loadMoreFailed} onLoadMore={inbox.loadMore}
          onDelete={requestDeleteNotification} onOpen={(item) => { if (detailOpening.current) return; detailOpening.current = true; if (!item.isRead) markAsRead.mutate(item.id); setSelected(item); setDetailOpen(true) }} />
      </PageScreen>
      <Menu.Content id={menuId} title={t('notifications.title')} shortTitle={t('notifications.title')}
        items={[
          ...(unreadCount > 0 ? [{ id: 'read', label: t('notifications.markAllReadMenu') }] : []),
          { id: 'clear', label: t('notifications.deleteAll'), destructive: true },
        ]}
        onSelect={(id) => {
          if (id === 'read') markAllAsRead.mutate()
          else if (id === 'clear') setConfirmOpen(true)
        }} />
      {selected ? <NotificationDetailModal open={detailOpen} onOpenChange={(open) => { detailOpening.current = open; setDetailOpen(open) }}
        notification={inbox.notifications.find((item) => item.id === selected.id) ?? selected}
        onMarkAsRead={(id) => markAsRead.mutate(id)}
        onDelete={() => requestDeleteNotification(selected)} /> : null}
      <ConfirmSheet open={confirmOpen} title={t('notifications.deleteAllAction')}
        message={t('notifications.deleteAllConfirmDescription', { count: Math.max(inbox.visibleNotifications.length, (inbox.data?.totalCount ?? 0) - inbox.pendingDeleteIds.length) })}
        confirmLabel={t('notifications.deleteAllAction')} minimumActionHeight={48} destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false)
          inbox.pendingDeleteIds.forEach(cancelPendingNotificationDelete)
          clearFailedNotificationDeletes()
          deleteAll.mutate()
        }} />
    </Menu.Root>
  )
}
