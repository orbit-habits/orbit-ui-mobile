import { WifiOff } from '@/components/ui/icons'
import { BelowPage } from '@/components/kit/below-page'
import { Caption, ErrorText } from '@/components/kit/words'
import { usePaperTokens } from '@/components/kit/paper'
import { View } from 'react-native'

type Translate = (key: string, params?: Record<string, unknown>) => string

/** The reason that the device cannot sign in now. */
export function LoginOfflineNotice({ t }: Readonly<{ t: Translate }>) {
  const tokens = usePaperTokens()
  return (
    <View accessibilityLiveRegion="polite" testID="offline-notice" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <WifiOff size={20} color={tokens.fg2} accessible={false} />
      <Caption>{t('auth.errors.offline')}</Caption>
    </View>
  )
}

/** The error of the form that no field names. It stays in the live region for a screen reader. */
export function LoginValidationMessage({ message, isOnline }: Readonly<{ message?: string; isOnline: boolean }>) {
  const visibleMessage = isOnline ? message : undefined
  return <View accessibilityLiveRegion="polite">{visibleMessage ? <BelowPage><ErrorText>{visibleMessage}</ErrorText></BelowPage> : null}</View>
}
