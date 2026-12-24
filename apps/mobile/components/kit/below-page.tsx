import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useScreen } from './use-screen'

/** A message under a page that fills its window. It stays above the system bar. */
export function BelowPage({ children }: Readonly<{ children: ReactNode }>) {
  const { left, right } = useScreen()
  const { bottom } = useSafeAreaInsets()
  return <View style={{ paddingLeft: left, paddingRight: right, paddingTop: 8, paddingBottom: bottom + 8 }}>{children}</View>
}
