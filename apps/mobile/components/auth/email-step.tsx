import { View, Text } from 'react-native'
import { Trans } from 'react-i18next'
import { AppleSignInButton } from './apple-sign-in-button'
import { GoogleMark } from '@/components/auth/google-mark'
import { Caption, ErrorText } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import { usePaperTokens } from '@/components/kit/paper'

type Translate = (key: string, params?: Record<string, unknown>) => string

/** The two provider ways in, with the offline reason and the provider failure under them. */
export function LoginProviderActions({ disabled, isGoogleLoading, isAppleLoading, isOnline, error, onSignInWithGoogle, onSignInWithApple, t }: Readonly<{
  disabled: boolean; isGoogleLoading: boolean; isAppleLoading: boolean; isOnline: boolean; error: string | null
  onSignInWithGoogle: () => void; onSignInWithApple: () => void; t: Translate
}>) {
  return <>
    <View style={{ alignSelf: 'flex-start', width: 290, maxWidth: '100%', gap: 12 }}>
      {/* eslint-disable-next-line local/max-button-words -- Google's approved sign-in wording is required. */}
      <PillButton brand="google" leadingIcon={<GoogleMark />} variant="ghost" onClick={onSignInWithGoogle} disabled={disabled}
        loading={isGoogleLoading}>{t('auth.signInWithGoogle')}</PillButton>
      <AppleSignInButton disabled={disabled} loading={isAppleLoading} onPress={onSignInWithApple} />
    </View>
    {!isOnline && <Caption>{t('auth.googleOffline')}</Caption>}
    {error && <ErrorText>{error}</ErrorText>}
  </>
}

/** The legal consent line: the one place a person agrees to anything. */
export function LoginLegalConsent({ onOpenTerms, onOpenPrivacy }: Readonly<{ onOpenTerms: () => void; onOpenPrivacy: () => void }>) {
  const tokens = usePaperTokens()
  const link = { textDecorationLine: 'underline', color: tokens.fg1 } as const
  return (
    <Caption>
      <Trans i18nKey="auth.legalConsent" components={{
        terms: <Text accessibilityRole="link" style={link} onPress={onOpenTerms} />,
        privacy: <Text accessibilityRole="link" style={link} onPress={onOpenPrivacy} />,
      }} />
    </Caption>
  )
}
