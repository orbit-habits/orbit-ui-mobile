'use client'

import { useTranslations } from 'next-intl'
import { TRIAL_PAUSED_FEATURE_KEYS } from '@orbit/shared/utils'
import { Caption } from '@/components/kit/words'
import { HasList } from '@/components/upgrade/has-list'

/** What rests after the trial, and what the yearly plan saves. */
export function TrialPaused({ savingsPercent }: Readonly<{ savingsPercent: number | undefined }>) {
  const t = useTranslations()
  return <>
    <HasList off label={t('trial.expired.heading')} items={TRIAL_PAUSED_FEATURE_KEYS.map((key) => `${t(key)} · ${t('trial.expired.paused')}`)} />
    {savingsPercent === undefined ? null : <Caption>{t('trial.expired.savings', { percent: savingsPercent })}</Caption>}
  </>
}
