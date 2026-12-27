import { useCallback, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { Trash2 } from '@/components/ui/icons'
import { Toast } from '@/components/ui/app-toast'
import {
  cancelPendingNotificationDelete,
  dismissFailedNotificationDelete,
  FAILED_DELETE_NOTICE_LIFE_MS,
  getNotificationDeleteNoticeSnapshot,
  dismissPendingNotificationDeleteNotice,
  retryFailedNotificationDelete,
  subscribePendingNotificationDeleteIds,
} from '@orbit/shared/utils/pending-notification-deletes'

function FailedDeleteToast({ notificationId }: Readonly<{ notificationId: string }>) {
  const { t } = useTranslation()
  const retry = useCallback(() => {
    retryFailedNotificationDelete(notificationId)
  }, [notificationId])
  const dismiss = useCallback(() => {
    dismissFailedNotificationDelete(notificationId)
  }, [notificationId])

  return (
    <Toast kind="neutral" message={t('notifications.deleteError')}
      actionLabel={t('common.retry')} actionIcon="refresh" onAction={retry}
      doneAfterMs={FAILED_DELETE_NOTICE_LIFE_MS} onDone={dismiss} />
  )
}

export function NotificationDeleteNotice() {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const notice = useSyncExternalStore(
    subscribePendingNotificationDeleteIds,
    getNotificationDeleteNoticeSnapshot,
    getNotificationDeleteNoticeSnapshot,
  )
  if (!notice) return null
  if (notice.kind === 'failed') return <FailedDeleteToast key={`failed-${notice.id}`} notificationId={notice.id} />
  return (
    <Toast key={notice.id} kind="neutral" icon={<Trash2 size={20} color={tokens.fg2} />} message={t('notifications.deleteQueued')}
      actionLabel={t('notifications.deleteUndo')}
      onAction={() => cancelPendingNotificationDelete(notice.id)} onDismiss={() => dismissPendingNotificationDeleteNotice(notice.id)} />
  )
}
