'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import type { CSSProperties } from 'react'
import { buildUpgradeHref, createAiAllowanceTranslator } from '@orbit/shared/utils'
import { getProfileTrialEndHint } from '@orbit/shared/utils/profile-navigation'
import type { Profile } from '@orbit/shared/types/profile'
import { Caption } from '@/components/kit/words'

/** The AI messages of the period in one line that opens the plan. The numbers stay on this line. The renewal day is in the name of the link for a screen reader. */
export function ProfileUsage({ profile }: Readonly<{ profile: Profile }>) {
  const t = useTranslations()
  const locale = useLocale()
  const translate = createAiAllowanceTranslator(t, profile, locale)
  const used = profile.aiMessagesUsed
  const limit = profile.aiMessagesLimit
  const left = Math.max(0, limit - used)
  const spent = limit > 0 && used >= limit
  const manage = profile.hasProAccess && !profile.isTrialActive && !profile.isLifetimePro
  const usage = t('profile.allowance.usage', { used, limit })
  const trialHint = getProfileTrialEndHint(profile, locale, t)
  const renewal = profile.aiMessagesPeriod === 'week' ? `${translate('shell.composer.limit.renewal')} ` : ''
  const lane = (
    <>
      <span className="k-lane k-plain" aria-hidden="true"><i data-scene="lane" style={{ '--go': limit > 0 ? Math.min(1, used / limit) : 0, minWidth: 12 } as CSSProperties} /></span>
      <small>{usage}{' '}<span>{t('profile.allowance.left', { count: left })}</span></small>
    </>
  )
  return (
    <div data-testid="profile-usage" className="flex flex-col" style={{ gap: 12 }}>
      {profile.isLifetimePro ? (
        <div className="k-goal">{lane}</div>
      ) : (
        <Link href={buildUpgradeHref('/profile')} className="k-goal" aria-label={`${translate('profile.allowance.title')}. ${usage}. ${t('profile.allowance.left', { count: left })}. ${renewal}${t(manage ? 'profile.allowance.manageSubscription' : 'profile.allowance.seePro')}`}>{lane}</Link>
      )}
      {spent ? <Caption>{translate('profile.allowance.spent')}</Caption> : null}
      {trialHint ? <Caption>{trialHint}</Caption> : null}
    </div>
  )
}
