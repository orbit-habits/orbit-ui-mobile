import type { Href } from 'expo-router'
import { isGoalPagePath } from '@orbit/shared/utils'
import { getUpgradeFallbackRoute } from '@/lib/upgrade-route'

interface BackNavigationOptions {
  isAuthenticated?: boolean
  upgradeFrom?: string | string[]
}

interface DismissibleRouter {
  canDismiss: () => boolean
  dismiss: (count?: number) => void
  dismissTo: (href: Href) => void
  push: (href: Href) => void
}

export function dismissOrFallback(
  router: DismissibleRouter,
  fallbackRoute: Href,
  options: { replace?: boolean } = {},
): void {
  const { replace = true } = options

  if (router.canDismiss()) {
    router.dismiss()
    return
  }

  if (replace) {
    router.dismissTo(fallbackRoute)
    return
  }

  router.push(fallbackRoute)
}

export function getAndroidBackFallbackRoute(
  pathname: string | null | undefined,
  options: BackNavigationOptions = {},
): Href | null {
  const currentPath = pathname ?? ''

  if (isGoalPagePath(currentPath)) return '/progress/goals'

  switch (currentPath) {
    case '/':
      return null
    case '/notifications':
    case '/calendar':
    case '/chat':
    case '/profile':
      return '/'
    case '/profile/account':
    case '/profile/preferences':
    case '/profile/ai':
    case '/profile/notifications':
    case '/about':
    case '/support':
      return '/profile'
    case '/progress/streak':
    case '/progress/goals':
    case '/progress/achievements':
      return '/progress'
    case '/privacy':
      return options.isAuthenticated ? '/' : '/login'
    case '/upgrade':
      return getUpgradeFallbackRoute(options.upgradeFrom, '/profile')
    default:
      return null
  }
}
