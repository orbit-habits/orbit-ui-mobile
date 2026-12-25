import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { SceneSlot, useSceneAnchor } from '@/components/kit/scene-slot'

const LOADING_SCENE = { act: 'busy', options: { target: 'title', fy: 0.3, size: 0.4 } } as const

const VIEW_SHAPE = { month: 'month', week: 'week', range: 'range', agenda: 'hours' } as const

/** The calendar waits as one shape, and Orbit works on its title. */
export function CalendarLoading({ label, top, weekdays, view }: Readonly<{ view: CalendarView; label: string; top: ReactNode; weekdays: readonly string[] }>) {
  const anchor = useSceneAnchor('title')
  const inset = useSafeAreaInsets()
  return (
    <View style={styles.page}>
      <PageSkeleton shape={VIEW_SHAPE[view]} label={label} top={top} weekdays={weekdays} />
      <View ref={anchor} collapsable={false} pointerEvents="none" style={[styles.title, { top: inset.top + 49 }]} />
      <SceneSlot scene={LOADING_SCENE} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  title: { position: 'absolute', left: '55%', right: 0, height: 48 },
})
