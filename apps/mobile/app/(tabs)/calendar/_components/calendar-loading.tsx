import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { CalendarView } from '@orbit/shared/utils/calendar-navigation'
import { PageSkeleton, PeriodLoading } from '@/components/kit/page-skeleton'
import { useTopInset } from '@/components/kit/top-inset'
import { PageScreen } from '@/components/kit/screens'
import { SceneSlot, useSceneAnchor } from '@/components/kit/scene-slot'

const LOADING_SCENE = { act: 'busy', options: { target: 'title', fy: 0.5, size: 0.5 } } as const

const VIEW_SHAPE = { month: 'month', week: 'week', range: 'range', agenda: 'hours' } as const

function PeriodRow({ children }: Readonly<{ children: ReactNode }>) {
  const anchor = useSceneAnchor('title')
  return <View><View ref={anchor} collapsable={false} pointerEvents="none" style={styles.title} />{children}</View>
}

/** The calendar waits as one shape, and Orbit works on its title. `head` is the row of the period, which stays while a period loads. */
export function CalendarLoading({ view, label, top, head, weekdays }: Readonly<{ view: CalendarView; label: string; top: ReactNode; head?: ReactNode; weekdays: readonly string[] }>) {
  const anchor = useSceneAnchor('title')
  const inset = useTopInset()
  if (head) return <PageScreen top={top} head={<PeriodRow>{head}</PeriodRow>} scene={LOADING_SCENE}><PeriodLoading shape={VIEW_SHAPE[view]} label={label} weekdays={weekdays} /></PageScreen>
  return (
    <View style={styles.page}>
      <PageSkeleton shape={VIEW_SHAPE[view]} label={label} top={top} weekdays={weekdays} />
      <View ref={anchor} collapsable={false} pointerEvents="none" style={[styles.title, { top: inset + 49 }]} />
      <SceneSlot scene={LOADING_SCENE} />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  title: { position: 'absolute', left: '55%', right: 0, height: 48 },
})
