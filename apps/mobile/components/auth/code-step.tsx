import { useEffect, useMemo } from 'react'
import { Animated, BackHandler } from 'react-native'
import { motionDurations } from '@orbit/shared/theme'
import { formatLoginCountdown } from '@orbit/shared/utils'
import { easings } from '@/lib/theme'
import { toAnimatedEasing, usePrefersReducedMotion } from '@/lib/motion'
import { PillButton } from '@/components/ui/pill-button'
import { OtpInput } from '@/components/ui/otp-input'
import { Caption } from '@/components/kit/words'

const SHAKE_OFFSETS = [-4, 4, -4, 4, 0] as const

/** The code field. A rejected code shakes it over the shared slow duration, and reduced motion keeps it still. */
export function LoginCodeField({ label, value, error, hint, disabled, focusRequest, onChange, onBlur }: Readonly<{
  label: string; value: string; error: string | undefined; hint: string | undefined; disabled: boolean
  focusRequest: number | undefined; onChange: (value: string) => void; onBlur: (() => void) | undefined
}>) {
  const reduced = usePrefersReducedMotion()
  const shake = useMemo(() => new Animated.Value(0), [])
  useEffect(() => {
    shake.setValue(0)
    if (!error || reduced) return
    const animation = Animated.sequence(SHAKE_OFFSETS.map((toValue) => Animated.timing(shake, {
      toValue, duration: motionDurations.slow / SHAKE_OFFSETS.length, easing: toAnimatedEasing(easings.smooth), useNativeDriver: true,
    })))
    animation.start()
    return () => animation.stop()
  }, [error, reduced, shake])
  return (
    <Animated.View testID="login-code-field" style={{ transform: [{ translateX: shake }] }}>
      <OtpInput label={label} value={value} onChange={onChange} onBlur={onBlur} focusRequest={focusRequest} error={error} hint={hint} disabled={disabled} />
    </Animated.View>
  )
}

/** After a wrong code the error replaces the hint, so the wait for another code stays visible under it. */
export function LoginWrongCodeCountdown({ error, canResend, countdown, t }: Readonly<{ error: string | undefined; canResend: boolean; countdown: number; t: (key: string, params?: Record<string, unknown>) => string }>) {
  if (!error || canResend) return null
  return <Caption>{t('auth.resendIn', { time: formatLoginCountdown(countdown) })}</Caption>
}

/** The resend control: one quiet action once the window is open. While it is closed, the countdown sits in the hint of the field. */
export function LoginResend({ ready, disabled, loading, onResend, t }: Readonly<{
  ready: boolean; disabled: boolean; loading: boolean; onResend: () => void
  t: (key: string, params?: Record<string, unknown>) => string
}>) {
  if (!ready) return null
  return <PillButton variant="ghost" onClick={onResend} disabled={disabled} loading={loading}>{t('auth.resendCode')}</PillButton>
}

/** Android back on the code step returns to the email step and keeps the typed address. */
export function useBackToEmail(onBackToEmail: () => void) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onBackToEmail(); return true })
    return () => subscription.remove()
  }, [onBackToEmail])
}
