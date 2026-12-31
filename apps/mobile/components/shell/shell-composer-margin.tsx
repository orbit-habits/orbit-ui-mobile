import type { ReactNode } from 'react'
import { View } from 'react-native'
import { SHELL_CONTENT_MAX_WIDTH, WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { useScreen } from '@/components/kit/use-screen'

/** The composer of the shell stands inside the page margin and inside the side cut-outs, like the desk of the conversation. */
export function ShellComposerMargin({ children }: Readonly<{ children: ReactNode }>) {
  const { left, right, width } = useScreen()
  return <View style={[{ paddingLeft: left, paddingRight: right, paddingBottom: 8 }, width >= WIDE_DESKTOP_BREAKPOINT && { width: '100%', maxWidth: SHELL_CONTENT_MAX_WIDTH, alignSelf: 'center' }]}>{children}</View>
}
