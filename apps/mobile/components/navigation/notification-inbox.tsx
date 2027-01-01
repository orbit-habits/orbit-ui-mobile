import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { useNotificationInbox } from '@/hooks/use-notification-inbox'
import { useMarkNotificationRead, useMarkAllNotificationsRead, useDeleteNotification, useDeleteAllNotifications } from '@/hooks/use-notifications'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useBackLabel } from '@/hooks/use-back-label'
import { cancelPendingNotificationDelete, clearFailedNotificationDeletes, queuePendingNotificationDelete } from '@orbit/shared/utils/pending-notification-deletes'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { PageScreen, MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { StyleSheet } from 'react-native'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { MoreVertical } from '@/components/ui/icons'
import * as Menu from '@/components/ui/dropdown-menu'
import { RetryWay } from '@/components/kit/ways'
import { NotificationDetailModal } from './notification-detail-modal'
import { NotificationList } from './notification-list'

function NoAlerts({ top, failed, retrying, onRetry }: Readonly<{ top: ReactNode; failed: boolean; retrying: boolean; onRetry: () => void }>) {
  const { t } = useTranslation()
  const scene = { act: 'line', options: { target: 'sky', props: ['bottle', 'glass'], gap: 3 } } as const
  if (!failed) return <MomentScreen top={top} scene={scene} title={t('notifications.empty')} />
  return <MomentScreen announce="alert" top={top} scene={scene} title={t('notifications.loadError')} line={t('notifications.loadErrorNext')} ways={<RetryWay label={t('common.retry')} loading={retrying} focusableWhenLoading onRetry={onRetry} />} />
}

export function NotificationInbox() {
  const { t } = useTranslation()
  const goBack = useGoBackOrFallback()
  const backLabel = useBackLabel('/')
  const tokens = usePaperTokens()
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

  const deleteMutate = deleteNotification.mutateAsync
  const requestDeleteNotification = useCallback((item: NotificationItem) => {
    queuePendingNotificationDelete(item.id, () => deleteMutate(item.id))
  }, [deleteMutate])
  const markRead = markAsRead.mutate
  const openNotification = useCallback((item: NotificationItem) => { if (detailOpening.current) return; detailOpening.current = true; if (!item.isRead) markRead(item.id); setSelected(item); setDetailOpen(true) }, [markRead])

  const back = <TopBar onBack={() => goBack('/')} backLabel={backLabel} />
  // WHY: A read that fails and starts again sets the query back to pending, so the skeleton would return in a loop and the error would never stay. https://tanstack.com/query/v5/docs/framework/react/guides/query-retries
  const failedBefore = !inbox.data && inbox.errorUpdateCount > 0
  if (inbox.isLoading && !failedBefore) return <PageSkeleton shape="list" label={t('common.loading')} top={back} />
  if (inbox.visibleNotifications.length === 0) return <NoAlerts top={back} failed={inbox.isError || failedBefore} retrying={inbox.isFetching} onRetry={() => void inbox.refetch()} />
  const unreadCount = inbox.visibleUnreadCount
  const title = unreadCount > 0 ? `${t('notifications.title')}|${t('notifications.newCount', { count: unreadCount })}` : t('notifications.title')
  const menu = <Menu.Trigger asChild>
    <Press accessibilityRole="button" accessibilityLabel={t('notifications.options')} accessibilityState={{ expanded: menuOpen }} style={styles.options}>
      <MoreVertical size={20} color={tokens.fg2} />
    </Press>
  </Menu.Trigger>

  return (
    <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
      <PageScreen long title={title} scene={{ act: 'home' }} top={<TopBar onBack={() => goBack('/')} backLabel={backLabel} tools={menu} />}>
        <NotificationList items={inbox.visibleNotifications} hasMore={inbox.hasMore} isLoadingMore={inbox.isLoadingMore} loadMoreFailed={inbox.loadMoreFailed} onLoadMore={inbox.loadMore} onDelete={requestDeleteNotification} onOpen={openNotification} />
      </PageScreen>
      <Menu.Content title={t('notifications.title')} shortTitle={t('notifications.title')}
        items={[
          ...(unreadCount > 0 ? [{ id: 'read', label: t('notifications.markAllReadMenu') }] : []),
          { id: 'clear', label: t('notifications.deleteAll'), destructive: true },
        ]}
        onSelect={(id) => {
          if (id === 'read') markAllAsRead.mutate()
          else if (id === 'clear') setConfirmOpen(true)
        }} />
      {selected ? <NotificationDetailModal open={detailOpen} onClose={() => { detailOpening.current = false; setDetailOpen(false) }}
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

const styles = StyleSheet.create({
  options: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
