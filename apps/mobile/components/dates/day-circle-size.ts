import { createContext, useContext } from 'react'
import { useWindowDimensions } from 'react-native'
import { MONTH_GRID_TARGET_MIN } from '@orbit/shared/theme'

const RESTING_CIRCLE = 34
const RING_WIDTH = 2
export const DAY_NUMERAL_FONT_SIZE = 14
const NUMERAL_LINE_HEIGHT_EM = 1.3

export const DayColumnWidth = createContext<number>(MONTH_GRID_TARGET_MIN)

export function resolveDayCircle(fontScale: number, columnWidth: number) {
  const size = Math.min(Math.round(RESTING_CIRCLE * Math.max(1, fontScale)), columnWidth)
  const numeralScaleLimit = Math.max(1, (size - 2 * RING_WIDTH) / (DAY_NUMERAL_FONT_SIZE * NUMERAL_LINE_HEIGHT_EM))
  return { size, numeralScaleLimit }
}

export function useDayCircle() {
  const { fontScale } = useWindowDimensions()
  return resolveDayCircle(fontScale, useContext(DayColumnWidth))
}
