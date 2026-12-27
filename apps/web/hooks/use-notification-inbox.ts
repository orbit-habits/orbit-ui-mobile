'use client'

import { useSyncExternalStore } from 'react'
import { createNotificationInboxHooks } from '@orbit/shared/hooks'
import { useNotifications, useOlderNotifications } from './use-notifications'

export const { useVisibleUnreadCount, useNotificationInbox } = createNotificationInboxHooks({
  useSyncExternalStore,
  useReadNotifications: () => useNotifications(),
  useReadOlderNotifications: (data) => useOlderNotifications(data),
})
