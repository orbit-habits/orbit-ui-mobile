import { useContext, type ReactNode } from 'react'
import { View } from 'react-native'
import { MONTH_GRID_TARGET_MIN } from '@orbit/shared/theme'
import { Skeleton } from '@/components/ui/skeleton'
import { useDayCircle } from './day-circle-size'
import { DayColumnPosition } from './month-selection'

export function DayColumnContent({ children }: Readonly<{ children: ReactNode }>) {
  const position = useContext(DayColumnPosition)
  const { size } = useDayCircle()
  return <View style={{ width: '100%', maxWidth: Math.max(MONTH_GRID_TARGET_MIN, size), minHeight: MONTH_GRID_TARGET_MIN, flexDirection: 'row', alignItems: 'center' }}>
    <View style={{ flex: position }} />{children}<View style={{ flex: 1 - position }} />
  </View>
}

export function DayCircleSkeleton({ label }: Readonly<{ label?: string }>) {
  const { size } = useDayCircle()
  return <DayColumnContent><View style={{ width: size, flexShrink: 0 }}>
    {label ? <Skeleton variant="grid" circular rows={1} cols={1} cell={size} gap={0} label={label} />
      : <Skeleton variant="grid" circular rows={1} cols={1} cell={size} gap={0} grouped />}
  </View></DayColumnContent>
}
