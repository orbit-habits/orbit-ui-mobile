'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useOffline as useRouterOffline } from 'next/offline'
import { useOffline } from '@/hooks/use-offline'

// WHY: A page that the router holds in memory commits well before this, so only a page that needs the network shows the offline state. https://nextjs.org/docs/app/api-reference/config/next-config-js/staleTimes
const COMMIT_TIME_MS = 600

function linkTarget(event: MouseEvent): URL | null {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return null
  const link = event.target.closest('a[href]')
  if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return null
  const url = new URL(link.href)
  return url.origin === location.origin ? url : null
}

/**
 * Tells when a tap on a link waits for the network, so the shell shows its offline state in the place of the page.
 * The router keeps the navigation and finishes it when the connection returns.
 * https://nextjs.org/docs/app/api-reference/config/next-config-js/useOffline
 */
export function useOfflineNavigation(): { waiting: boolean; retry: () => void } {
  const router = useRouter()
  const pathname = usePathname()
  const { isOnline } = useOffline()
  const routerOffline = useRouterOffline()
  const offline = !isOnline || routerOffline
  const [held, setHeld] = useState<{ from: string; href: string } | null>(null)

  useEffect(() => {
    if (!offline) return undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = (event: MouseEvent) => {
      const url = linkTarget(event)
      if (!url) return
      clearTimeout(timer)
      setHeld(null)
      const from = location.pathname
      timer = setTimeout(() => {
        const stayed = location.pathname === from && url.pathname !== from && !document.querySelector('[role="dialog"], [role="alertdialog"]')
        if (stayed || document.querySelector('[data-page-skeleton]')) setHeld({ from: location.pathname, href: `${url.pathname}${url.search}` })
      }, COMMIT_TIME_MS)
    }
    document.addEventListener('click', follow, { capture: true })
    return () => {
      clearTimeout(timer)
      document.removeEventListener('click', follow, { capture: true })
      setHeld(null)
    }
  }, [offline])

  const href = held?.href
  const retry = useCallback(() => { if (href) router.push(href) }, [href, router])
  return { waiting: offline && held !== null && held.from === pathname, retry }
}
