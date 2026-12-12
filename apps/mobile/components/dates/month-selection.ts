import { createContext, useState } from 'react'
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { MONTH_GRID_TARGET_MIN } from '@orbit/shared/theme'
import type { SelectionBounds } from '@/components/ui/selection-indicator'
import { resolveDayCircle } from './day-circle-size'

export const MovingDaySelection = createContext(false)
export const DayColumnPosition = createContext(0.5)
export const DayFocusReport = createContext<(focused: boolean) => void>(() => undefined)

export function useMonthSelection(selectedIndex?: number) {
  const [rows, setRows] = useState<Record<number, number>>({})
  const [cells, setCells] = useState<Record<number, SelectionBounds>>({})
  const { fontScale } = useWindowDimensions()
  const columnWidth = cells[0]?.width || MONTH_GRID_TARGET_MIN
  const row = selectedIndex === undefined ? undefined : rows[Math.floor(selectedIndex / 7)]
  const cell = selectedIndex === undefined ? undefined : cells[selectedIndex]
  const size = cell ? resolveDayCircle(fontScale, cell.width).size : 0
  const allocation = cell ? Math.min(Math.max(MONTH_GRID_TARGET_MIN, size), cell.width) : 0
  const bounds = cell && row !== undefined ? {
    x: cell.x + (cell.width - allocation) / 2 + (allocation - size) * (selectedIndex! % 7) / 6,
    y: row + (cell.height - size) / 2,
    width: size,
    height: size,
  } : undefined
  return {
    bounds,
    columnWidth,
    measureRow: (index: number, event: LayoutChangeEvent) => {
      const y = event.nativeEvent.layout.y
      setRows((previous) => previous[index] === y ? previous : { ...previous, [index]: y })
    },
    measureCell: (index: number, event: LayoutChangeEvent) => {
      const layout = event.nativeEvent.layout
      setCells((previous) => JSON.stringify(previous[index]) === JSON.stringify(layout) ? previous : { ...previous, [index]: layout })
    },
  }
}
