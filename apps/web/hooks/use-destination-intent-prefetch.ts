import { useCallback, useContext } from 'react'
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { SHELL_ROOT_PATHS } from '@orbit/shared/utils'

const FULL_PREFETCH_KIND = 'full' as NonNullable<Parameters<AppRouterInstance['prefetch']>[1]>['kind']

/**
 * Returns a handler that loads the full route payload and its chunks of a destination link when the user points at, touches or focuses it.
 * Next.js `Link` reads `AppRouterContext` and prefetches on `onMouseEnter` and `onTouchStart` in the same way (`next/dist/client/app-dir/link.js`).
 */
export function useDestinationIntentPrefetch(): (href: string) => void {
  const router = useContext(AppRouterContext)
  return useCallback((href: string) => {
    if (!router) return
    const url = new URL(href, globalThis.location.href)
    if (url.origin !== globalThis.location.origin || !SHELL_ROOT_PATHS.includes(url.pathname)) return
    router.prefetch(`${url.pathname}${url.search}`, { kind: FULL_PREFETCH_KIND })
  }, [router])
}
