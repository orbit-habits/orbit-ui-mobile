import { View } from 'react-native'
import { useScreen } from './use-screen'

const HEIGHTS = { near: [8, 8], small: [16, 10], medium: [28, 22], large: [44, 30] } as const

/** The empty line between two groups of a page. A small phone has a shorter one. */
export function Space({ size }: Readonly<{ size: keyof typeof HEIGHTS }>) {
  const { small } = useScreen()
  return <View style={{ height: HEIGHTS[size][small ? 1 : 0] }} />
}
