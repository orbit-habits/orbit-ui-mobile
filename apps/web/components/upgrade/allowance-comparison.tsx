import { createAstraAllowanceTranslator, type AstraAllowance } from '@orbit/shared/utils'
import { useLocale, useTranslations } from 'next-intl'
import { plural } from '@/lib/plural'

/** The plan fact of the person: the free plan, or the trial with its days left. */
export function planFactLine(profile: { isTrialActive?: boolean } | null, trialDaysLeft: number | null, t: ReturnType<typeof useTranslations>): string {
  if (!profile?.isTrialActive) return t('upgrade.convert.freeEyebrow')
  if (trialDaysLeft === null) return t('upgrade.convert.trialEyebrow')
  if (trialDaysLeft <= 1) return t('upgrade.convert.trialLastDay')
  return plural(t('upgrade.convert.trialDaysLeft', { days: trialDaysLeft }), trialDaysLeft)
}

/** The allowance comparison: free a day beside Pro a week, its note and the weekly renewal line. */
export function AllowanceComparison({ profile, t }: Readonly<{ profile: AstraAllowance | null; t: ReturnType<typeof useTranslations> }>) {
  const allowanceText = createAstraAllowanceTranslator(t, profile, useLocale())
  return (
    <section className="flex flex-col gap-3" aria-label={t('upgrade.convert.allowanceLabel')}>
      <div className="grid grid-cols-[1fr_1px_1fr] gap-4 rounded-[var(--r-card)] bg-[var(--bg-card)] p-4 shadow-[inset_0_0_0_1px_var(--hairline)] sm:p-6">
        <Allowance amount={t('upgrade.convert.freeAllowance')} label={t('upgrade.free')} perDay={t('upgrade.convert.perDay')} />
        <span aria-hidden="true" className="h-full w-px bg-[var(--hairline)]" />
        <Allowance amount={t('upgrade.convert.proAllowance')} label="Pro" perDay={t('upgrade.convert.perWeek')} />
      </div>
      <p className="text-pretty text-sm leading-[1.55] text-[var(--fg-3)]">
        {t('upgrade.convert.allowanceNote')}
      </p>
      {profile?.aiMessagesPeriod === 'week' ? <p className="text-sm text-[var(--fg-3)]">{allowanceText('shell.composer.limit.renewal')}</p> : null}
    </section>
  )
}

function Allowance({ amount, label, perDay }: Readonly<{ amount: string; label: string; perDay: string }>) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="tabular-nums text-xs tracking-[0.04em] text-[var(--fg-3)]">{label}</p>
      <p className="t-allowance">
        {amount}
      </p>
      <p className="text-sm leading-[1.4] text-[var(--fg-3)]">{perDay}</p>
    </div>
  )
}
