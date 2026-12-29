import { WifiOff } from '@/components/ui/icons'
import { BelowPage } from '@/components/kit/below-page'
import { Caption, ErrorText } from '@/components/kit/words'
import { usePaperTokens } from '@/components/kit/paper'
import { View } from 'react-native'
import { suggestEmailDomain } from '@orbit/shared/utils'
import { PillButton } from '@/components/ui/pill-button'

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

/** A quiet offer of the common domain that the typed one is close to. It never blocks: Continue sends to the typed address. */
export function LoginEmailSuggestion({ email, disabled, onUse, t }: Readonly<{ email: string; disabled: boolean; onUse: (email: string) => void; t: Translate }>) {
  const suggestion = suggestEmailDomain(email)
  if (!suggestion) return null
  return (
    <View testID="email-suggestion" accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <View style={{ flex: 1 }}><Caption>{t('auth.emailSuggestion', { email: suggestion })}</Caption></View>
      <PillButton variant="ghost" size="sm" disabled={disabled} onPress={() => onUse(suggestion)}>{t('auth.emailSuggestionUse')}</PillButton>
    </View>
  )
}
