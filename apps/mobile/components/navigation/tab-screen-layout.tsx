import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { usePathname } from 'expo-router'
import { Freeze } from 'react-freeze'
import { SHELL_ROOT_PATHS } from '@orbit/shared/utils'
import { orbitScreenLayout } from '@/components/navigation/orbit-screen-layout'
import { useRootScrollReselect } from '@/components/shell/root-scroll-context'
import { useUIStore } from '@/stores/ui-store'
import { TAB_SWITCH_DURATION, getTabRoutePath } from '@/lib/tab-scene-motion'

/**
 * Stops the renders of a tab while another tab shows, after its fade out. `Freeze` keeps state, native views,
 * passive effects and query subscriptions, so the tab draws its latest data when it returns. A route above the tabs
 * leaves the selected tab live, because a transition or a transparent route can still show it.
 * Expo Router ignores `freezeOnBlur`, and its `activityEnabled` hides a tab before the fade.
 * https://github.com/software-mansion/react-freeze
 * https://docs.expo.dev/router/migrate/sdk-57-to-58/
 */
function FreezeWhileAnotherTabShows({ path, children }: Readonly<{ path: string; children: ReactNode }>) {
  const pathname = usePathname()
  const onATab = SHELL_ROOT_PATHS.some((tabPath) => tabPath === pathname)
  const [selected, setSelected] = useState(!onATab || pathname === path)
  if (onATab && selected !== (pathname === path)) setSelected(pathname === path)
  const [faded, setFaded] = useState(false)

  useEffect(() => {
    if (selected) return undefined
    const timer = setTimeout(() => setFaded(true), TAB_SWITCH_DURATION)
    return () => {
      clearTimeout(timer)
      setFaded(false)
    }
  }, [selected])

  const frozen = !selected && faded
  const scrollToTop = useRootScrollReselect()

  // WHY: a frozen Hoje has no list ref, so a Hoje tap scrolls it again after React attaches it https://react.dev/reference/react/Suspense#caveats
  useEffect(() => {
    if (path !== '/' || !frozen) return undefined
    const version = useUIStore.getState().todayResetVersion
    return () => {
      if (useUIStore.getState().todayResetVersion !== version) scrollToTop?.('hoje')
    }
  }, [frozen, path, scrollToTop])

  return <Freeze freeze={frozen}>{children}</Freeze>
}

export function tabScreenLayout({ route, children }: Readonly<{ route: { name: string }; children: ReactNode }>): ReactElement {
  return orbitScreenLayout({ children: <FreezeWhileAnotherTabShows path={getTabRoutePath(route.name)}>{children}</FreezeWhileAnotherTabShows> })
}
