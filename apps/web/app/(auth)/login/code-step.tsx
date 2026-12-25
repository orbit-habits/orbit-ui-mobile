import * as m from 'motion/react-m'
import type { useTranslations } from 'next-intl'
import { useReducedMotion } from 'motion/react'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import { formatLoginCountdown } from '@orbit/shared/utils'
import { OtpInput } from '@/components/ui/otp-input'
import { PillButton } from '@/components/ui/pill-button'

/** The code field. A rejected code shakes it over the shared slow duration, and reduced motion keeps it still. */
export function LoginCodeField({ label, value, error, hint, disabled, expired, focusRequest, onChange, onBlur }: Readonly<{
  label: string; value: string; error: string | undefined; hint: string | undefined; disabled: boolean; expired: boolean
  focusRequest: number | undefined; onChange: (value: string) => void; onBlur: (() => void) | undefined
}>) {
  const reduced = useReducedMotion()
  const shake = Boolean(error) && !reduced
  return (
    <m.div animate={shake ? { x: [0, -4, 4, -4, 4, 0] } : { x: 0 }} data-code-shake={shake ? '' : undefined}
      transition={{ duration: reduced ? 0 : motionDurations.slow / 1000, ease: motionEasings.standard }} data-mock={expired || undefined}>
      <OtpInput label={label} value={value} onChange={onChange} onBlur={onBlur} focusRequest={focusRequest} error={error} hint={hint} disabled={disabled} />
    </m.div>
  )
}

/** After a wrong code the error replaces the hint, so the wait for another code stays visible under it. */
export function LoginWrongCodeCountdown({ error, canResend, countdown, t }: Readonly<{ error: string | undefined; canResend: boolean; countdown: number; t: ReturnType<typeof useTranslations> }>) {
  if (!error || canResend) return null
  return <p className="k-cap tabular-nums">{t('auth.resendIn', { time: formatLoginCountdown(countdown) })}</p>
}

/** The resend control: one quiet action once the window is open. While it is closed, the countdown sits in the hint of the field. */
export function LoginResend({ ready, disabled, loading, onResend, t }: Readonly<{
  ready: boolean; disabled: boolean; loading: boolean; onResend: () => void; t: ReturnType<typeof useTranslations>
}>) {
  if (!ready) return null
  return <PillButton variant="ghost" size="sm" onClick={onResend} disabled={disabled} loading={loading}>{t('auth.resendCode')}</PillButton>
}
