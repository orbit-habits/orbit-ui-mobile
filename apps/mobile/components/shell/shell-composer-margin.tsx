import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useScreen } from '@/components/kit/use-screen'

/** The composer of the shell stands inside the page margin and inside the side cut-outs, like the desk of the conversation. */
export function ShellComposerMargin({ children }: Readonly<{ children: ReactNode }>) {
  const { left, right } = useScreen()
  return <View style={{ paddingLeft: left, paddingRight: right, paddingBottom: 8 }}>{children}</View>
}
