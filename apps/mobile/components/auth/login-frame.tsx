import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'

/** The root of a sign-in screen: the paper behind the system bars. */
export function FlowScreenFrame({ label, testID, children }: Readonly<{ label: string; testID?: string; children: ReactNode }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return <View testID={testID} accessibilityLabel={label} style={{ flex: 1, backgroundColor: tokens.bg }}>{children}</View>
}
