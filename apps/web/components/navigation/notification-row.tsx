'use client'

import { useTranslations } from 'next-intl'
import type { NotificationItem } from '@orbit/shared/types/notification'
import { formatNotificationRelativeTime, getNotificationTargetKey } from '@orbit/shared/utils'
import { X } from '@/components/ui/icons'

function focusAfterDelete(row: Element | null): Element | null {
  for (let next = row?.nextElementSibling; next; next = next.nextElementSibling) if (!next.hasAttribute('inert')) return next.querySelector('button')
  for (let previous = row?.previousElementSibling; previous; previous = previous.previousElementSibling) if (!previous.hasAttribute('inert')) return previous.querySelector('button')
  return row?.closest('ul') ?? null
}

/** One notice: its title with a dot while it is unread, its words and its age, and a way to delete it. */
export function NotificationRow({ item, onOpen, onDelete, element: Row = 'li' }: Readonly<{
  item: NotificationItem
  onOpen: (item: NotificationItem) => void
  onDelete: (item: NotificationItem) => void
  element?: 'li' | 'div'
}>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const targetKey = getNotificationTargetKey(item.url, item.habitId)
  const unread = !item.isRead
  const age = formatNotificationRelativeTime(item.createdAtUtc, (key, values) => t(`notifications.${key}`, values))
  return (
    <Row data-read={item.isRead} data-scene="row" className={`k-row${unread ? ' k-unread' : ''}`} style={{ minHeight: 64, paddingBlock: 8 }}>
      <button type="button" className="k-open text-start" onClick={() => onOpen(item)}
        aria-label={`${item.title}. ${t(item.isRead ? 'notifications.read' : 'notifications.unread')}${targetKey ? `. ${t(targetKey)}` : ''}`}>
        <span className="k-txt min-w-0">
          <b data-notification-title="" data-personal-text="" style={{ fontWeight: unread ? 600 : 400, color: unread ? 'var(--fg-1)' : 'var(--fg-2)', overflowWrap: 'anywhere' }}>{item.title}</b>
          <small style={{ overflowWrap: 'anywhere' }}>{[item.body, age, ...(targetKey ? [t(targetKey)] : [])].join(' · ')}</small>
        </span>
      </button>
      <button type="button" className="k-ib k-more" aria-label={t('notifications.deleteNotification', { title: item.title })}
        onClick={(event) => {
          const destination = focusAfterDelete(event.currentTarget.closest('li'))
          if (destination instanceof HTMLElement) destination.focus()
          onDelete(item)
        }}>
        <X size={16} strokeWidth={2} aria-hidden="true" focusable="false" />
      </button>
    </Row>
  )
}
