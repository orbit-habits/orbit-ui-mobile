import type { ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { dismissAllSheets } from '@/components/ui/sheet'
import { useTranslation } from 'react-i18next'
import { resolveShellChrome, DESTINATION_ICONS, SHELL_DESTINATION_IDS, SHELL_DESTINATION_PATHS, type ShellDestinationId } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { BottomTabBar } from './bottom-tab-bar'
import { DestinationIcon } from './destination-icon'
import { useRootScrollReselect } from '@/components/shell/root-scroll-context'

export function DestinationTabBar({ pathname, notFound = false, create }: Readonly<{ pathname: string; notFound?: boolean; create?: ReactNode }>) {
  const router = useRouter()
  const scrollToTop = useRootScrollReselect()
  // WHY: the store saves the destination after each tab press, and only the answer decides what the bar shows, so the bar renders one time. https://zustand.docs.pmnd.rs/hooks/use-store
  const active = useUIStore((s) => notFound ? '' : resolveShellChrome(pathname, s.lastDestination).activeId)

  const handleTab = (id: string) => {
    if (id === 'hoje') {
      const resetToday = () => {
        scrollToTop?.(id)
        useUIStore.getState().resetToday()
        if (!notFound && pathname === '/') router.setParams({ date: undefined })
        else router.navigate('/(tabs)')
      }
      if (useUIStore.getState().openOverlayIds.length > 0) void dismissAllSheets().then(resetToday)
      else resetToday()
      return
    }
    useUIStore.getState().setAstraConversationOpen(false)
    const rootPath = SHELL_DESTINATION_PATHS[id as ShellDestinationId]
    if (!notFound && id === active && pathname === rootPath) {
      scrollToTop?.(id)
      return
    }
    router.navigate(rootPath)
  }

  const { t } = useTranslation()
  return <BottomTabBar activeId={active} onSelect={handleTab} label={t('nav.mainNavigation')} create={create}
    items={SHELL_DESTINATION_IDS.map((id) => ({ id, label: t(DESTINATION_ICONS[id].labelKey), icon: ({ active: here }) => <DestinationIcon destination={id} active={here} /> }))} />
}
