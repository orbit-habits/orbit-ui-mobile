import { useSheetTokens } from '@/components/kit/paper'
import { SPACING } from '@orbit/shared/theme'
import { useMemo } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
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
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { createTokensV2 } from '@/lib/theme'

interface NotificationDetailModalProps {
  open: boolean
  onClose: () => void
  notification: NotificationItem
  onMarkAsRead: (id: string) => void
  onDelete: (id: string) => void
}

export function NotificationDetailModal({
  open,
  onClose,
  notification,
  onMarkAsRead,
  onDelete,
}: Readonly<NotificationDetailModalProps>) {
  const { t } = useTranslation()
  const { width } = useWindowDimensions()
  const targetKey = getNotificationTargetKey(notification.url, notification.habitId)
  const router = useRouter()
  const queryClient = useQueryClient()
  const tokens = useSheetTokens()
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const { sheetRef, closeSheet } = useSheetHost()
  const { canView, canMarkAsRead } = getNotificationDetailActionVisibility(
    notification,
  )

  function handleView() {
    const destination = getNotificationDestination(notification.url, notification.habitId)
    if (!destination) return
    closeSheet(() => {
      onClose()
      router.push(destination.url)
      if (destination.opensAstra) void openCurrentProactiveItem(queryClient)
    })
  }

  function handleDelete() {
    closeSheet(() => {
      onClose()
      onDelete(notification.id)
    })
  }

  return (
    open ? (<Sheet
      ref={sheetRef}
      open
      onClose={onClose}
      title={notification.title}
      titleMode="typed"
      actions={
        <>
          {canMarkAsRead ? (
            /* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Avisos.dc.html markRead (D42) */
            <Button variant="ghost" size="sm" onClick={() => onMarkAsRead(notification.id)}>
              {t('notifications.markAsRead')}
            </Button>
          ) : null}
          {canView ? (
            /* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Avisos.dc.html openIn (D42) */
            <Button variant={width >= 1024 ? 'secondary' : 'primary'} size="sm" onClick={handleView}>
              {targetKey ? t('notifications.openIn', { target: t(targetKey) }) : t('notifications.view')}
            </Button>
          ) : null}
          <Button variant="destructive" size="sm" onClick={handleDelete}>{t('notifications.delete')}</Button>
        </>
      }
    >
      <View style={styles.container}>
        <Text style={styles.timestamp}>
          {formatNotificationRelativeTime(
            notification.createdAtUtc,
            (key, values) => t(`notifications.${key}`, values),
          )}
          {targetKey ? ` · ${t(targetKey)}` : null}
        </Text>
        <Text style={styles.bodyText}>{notification.body}</Text>
      </View>
    </Sheet>) : null
  )
}

function createStyles(tokens: ReturnType<typeof createTokensV2>) {
  return StyleSheet.create({
    container: {
      paddingBottom: SPACING.s8,
      gap: 12,
    },
    timestamp: {
      fontFamily: 'Geist_400Regular',
      fontSize: 12,
      color: tokens.fg2,
      fontVariant: ['tabular-nums'],
    },
    bodyText: {
      fontFamily: 'Geist_400Regular',
      fontSize: 17,
      color: tokens.fg2,
      lineHeight: 26.35,
    },
  })
}
