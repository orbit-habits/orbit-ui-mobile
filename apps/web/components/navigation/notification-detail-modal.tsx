'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  formatNotificationRelativeTime,
  getNotificationDetailActionVisibility,
  getNotificationTargetKey,
  getNotificationDestination,
} from '@orbit/shared/utils'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { Button } from '@/components/ui/pill-button'
import { useQueryClient } from '@tanstack/react-query'
import { openCurrentProactiveItem } from '@/lib/proactive-item'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'

interface NotificationDetailModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  notification: NotificationItem
  onMarkAsRead: (id: string) => void
  onDelete: (id: string) => void
}

export function NotificationDetailModal({
  open,
  onOpenChange,
  notification,
  onMarkAsRead,
  onDelete,
}: Readonly<NotificationDetailModalProps>) {
  const t = useTranslations()
  const wide = useIsWideDesktop()
  const targetKey = getNotificationTargetKey(notification.url, notification.habitId)
  const router = useRouter()
  const queryClient = useQueryClient()
  const { canView, canMarkAsRead } = getNotificationDetailActionVisibility(notification)
  const { sheetRef, closeSheet } = useSheetHost()

  function handleView() {
    const destination = getNotificationDestination(notification.url, notification.habitId)
    if (!destination) return
    closeSheet(() => {
      onOpenChange(false)
      router.push(destination.url)
      if (destination.opensAstra) void openCurrentProactiveItem(queryClient)
    })
  }

  function handleDelete() {
    closeSheet(() => {
      onOpenChange(false)
      onDelete(notification.id)
    })
  }

  return (
    open ? (<Sheet
      ref={sheetRef}
      open
      onClose={() => onOpenChange(false)}
      title={notification.title}
      titleMode="typed"
      actions={
        <>
          {canMarkAsRead && (
            /* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Avisos.dc.html markRead (D42) */
            <Button variant="ghost" size="sm" onClick={() => onMarkAsRead(notification.id)}>
              {t('notifications.markAsRead')}
            </Button>
          )}
          {canView && (
            /* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Avisos.dc.html openIn (D42) */
            <Button variant={wide ? 'secondary' : 'primary'} size="sm" onClick={handleView}>
              {targetKey ? t('notifications.openIn', { target: t(targetKey) }) : t('notifications.view')}
            </Button>
          )}
          <Button variant="destructive" size="sm" onClick={handleDelete}>{t('notifications.delete')}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 pb-2">
        <div>
          <p
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 12,
              color: 'var(--fg-2)',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {formatNotificationRelativeTime(notification.createdAtUtc, (key, values) =>
              t(`notifications.${key}`, values),
            )}
            {targetKey ? ` · ${t(targetKey)}` : null}
          </p>
        </div>
        <div>
          <p
            className="whitespace-pre-wrap"
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 17,
              color: 'var(--fg-2)',
              lineHeight: 1.55,
            }}
          >
            {notification.body}
          </p>
        </div>
      </div>
    </Sheet>) : null
  )
}
