import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { SHELL_ROOT_PATHS } from '@orbit/shared/utils'

const FULL_PREFETCH_KIND = 'full' as NonNullable<Parameters<AppRouterInstance['prefetch']>[1]>['kind']
const DESTINATION_INTENT_EVENTS = ['pointerover', 'touchstart', 'focusin'] as const

function resolveDestinationHref(target: EventTarget | null): string | null {
  const href = target instanceof Element ? target.closest('a[href]')?.getAttribute('href') : null
  if (!href) return null
  const url = new URL(href, globalThis.location.href)
  if (url.origin !== globalThis.location.origin || !SHELL_ROOT_PATHS.includes(url.pathname)) return null
  return `${url.pathname}${url.search}`
}

/** Loads the full route payload and its chunks when the user points at, touches or focuses a destination link. Next.js `Link` does the same on `onMouseEnter` and `onTouchStart` (`next/dist/client/app-dir/link.js`). */
export function useDestinationIntentPrefetch() {
  const router = useRouter()
  useEffect(() => {
    const prefetchDestination = (event: Event) => {
      const href = resolveDestinationHref(event.target)
      if (href) router.prefetch(href, { kind: FULL_PREFETCH_KIND })
    }
    for (const type of DESTINATION_INTENT_EVENTS) {
      document.addEventListener(type, prefetchDestination, { capture: true, passive: true })
    }
    return () => {
      for (const type of DESTINATION_INTENT_EVENTS) {
        document.removeEventListener(type, prefetchDestination, { capture: true })
      }
    }
  }, [router])
}
