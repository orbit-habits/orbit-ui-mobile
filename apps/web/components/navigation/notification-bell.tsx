'use client'

import { SMALL_PILL_VISIBLE_MIN } from '@orbit/shared/theme'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Bell } from '@/components/ui/icons'
import { IconButton } from '@/components/ui/icon-button'
import { useNotificationInbox } from '@/hooks/use-notification-inbox'
import { plural } from '@/lib/plural'
import { setRouteTransitionIntent } from '@/lib/motion/route-intent'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'

type CountPlacement = 'inline' | 'corner'

function NotificationBellDot({ count }: Readonly<{ count: number }>) {
  if (count <= 0) return null
  return <span aria-hidden="true" data-notification-dot="" className="pointer-events-none absolute -right-px -top-px size-2 rounded-full bg-[var(--fg-1)]" style={{ boxShadow: '0 0 0 2px var(--bg)' }} />
}

export function NotificationBell({ countPlacement = 'inline' }: { countPlacement?: CountPlacement }) {
  const router = useRouter()
  const pathname = usePathname()
  const { visibleUnreadCount: count } = useNotificationInbox()
  return <NotificationBellDisplay countPlacement={countPlacement} count={count} onClick={pathname === '/notifications' ? undefined : () => requestHabitCreateNavigation(() => {
    setRouteTransitionIntent('forward')
    router.push('/notifications')
  })} />
}

export function NotificationBellDisplay({ count, onClick, countPlacement = 'inline' }: { count: number; onClick?: () => void; countPlacement?: CountPlacement }) {
  const t = useTranslations()
  const label = count > 0 ? plural(t('notifications.bellWithCount', { count }), count) : t('notifications.bell')
  const corner = countPlacement === 'corner'
  const layout = corner ? 'inline-flex items-center justify-center rounded-full font-medium text-[var(--fg-3)]' : 'min-h-[48px] inline-flex rounded-full text-[var(--fg-2)] min-w-[48px] items-center justify-center gap-[4px] px-2 py-1'
  const content = <span className="relative inline-flex">
      <Bell size={corner ? 20 : 24} strokeWidth={2} aria-hidden="true" />
      <NotificationBellDot count={count} />
  </span>
  if (onClick) return <IconButton label={label} onClick={onClick}><span className="contents">{content}</span></IconButton>
  return <span role="img" aria-label={label}
      className={`relative shrink-0 ${layout}`} style={corner ? { width: SMALL_PILL_VISIBLE_MIN, height: SMALL_PILL_VISIBLE_MIN } : undefined}>{content}</span>
}
