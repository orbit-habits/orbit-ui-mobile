import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { finishTodayLaunch } from '@/lib/today-launch'

export function TodayLaunchContent({ enabled, fromCache, empty, fill = false, children }: Readonly<{
  enabled: boolean
  fromCache: boolean
  empty: boolean
  fill?: boolean
  children: ReactNode
}>) {
  if (!enabled) return children
  return <View collapsable={false} style={fill ? styles.fill : undefined} onLayout={() => finishTodayLaunch(fromCache, empty)}>{children}</View>
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
