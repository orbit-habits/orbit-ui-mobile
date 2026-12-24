'use client'

import type { CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getGamificationLevelTitleKey, visibleProgressAchievements } from '@orbit/shared/utils'
import type { Achievement } from '@orbit/shared/types/gamification'
import { BigTitle } from '@/components/kit/big-title'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, SectionHeading } from '@/components/kit/words'
import { Medal } from '@/components/progress/medal'
import { useWide } from '@/components/progress/split'
import { ListRow } from '@/components/ui/list-row'
import { PillLink } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import type { GamificationAccess } from './progress-gamification-content'

function OpenRows({ items, near }: Readonly<{ items: readonly Achievement[]; near: boolean }>) {
  const t = useTranslations()
  if (items.length === 0) return null
  return (
    <>
      <SectionHeading>{t(near ? 'progressSun.almost' : 'progressSun.notYet')}</SectionHeading>
      <SettingsGroup>
        {items.map((item) => {
          const name = t(`gamification.achievements.${item.id}.name`)
          return near
            ? <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={t(`gamification.achievements.${item.id}.description`)} value={t('progressScreen.achievements.progress', { current: item.progressCurrent ?? 0, target: item.progressTarget ?? 0 })} accessibilityLabel={t('progressScreen.achievements.progressLabel', { name, current: item.progressCurrent ?? 0, target: item.progressTarget ?? 0 })} />
            : <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={t(`gamification.achievements.${item.id}.description`)} accessibilityLabel={t('progressScreen.achievements.unearnedState', { name })} />
        })}
      </SettingsGroup>
    </>
  )
}

/** The achievements: the level as a line to its flag, the earned medals and what is almost there. */
export function AchievementsPage({ access }: Readonly<{ access: GamificationAccess }>) {
  const t = useTranslations()
  const router = useRouter()
  const wide = useWide()
  const { gamification, available } = access
  const back = <TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} />
  if (!available) {
    return <MomentScreen bar={false} top={back} scene={{ act: 'cup', options: { target: 'sky', party: false } }} title={t('progressSun.awardsTitle')} line={t('progressScreen.achievements.lockedBody')} ways={<PillLink href="/upgrade?from=%2Fprogress">{t('progressScreen.achievements.lockedAction')}</PillLink>} />
  }
  const profile = gamification.profile
  if (!profile) return null
  const visible = visibleProgressAchievements(profile.achievements)
  const earned = visible.filter((item) => item.isEarned)
  const open = visible.filter((item) => !item.isEarned)
  const near = open.filter((item) => item.progressCurrent != null && item.progressTarget != null)
  const rest = open.filter((item) => !near.includes(item))
  const main = (
    <>
      <BigTitle level={2}>{`${t('progressSun.levelWord', { level: profile.level })}|${t(getGamificationLevelTitleKey(profile.level))}`}</BigTitle>
      <div className="k-s44" />
      <div className="k-s16" />
      <div className="k-goal" role="progressbar" aria-label={t('progressScreen.achievements.xpProgress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(gamification.xpProgress)}>
        <span className="k-lane" data-scene="lane"><i style={{ '--go': gamification.xpProgress / 100 } as CSSProperties} /><em /></span>
        <small>{t('progressScreen.achievements.xp', { current: profile.totalXp, next: profile.xpForNextLevel })}<span>{t('progressSun.levelWord', { level: profile.level + 1 })}</span></small>
      </div>
      <div className="k-s44" />
      {earned.length === 0
        ? <><Caption>{t('progressScreen.achievements.empty')}</Caption><div className="k-s16" /><PillLink href="/">{t('progressScreen.achievements.emptyAction')}</PillLink></>
        : <div className="k-medals">{earned.map((item) => <Medal key={item.id} achievement={item} name={t(`gamification.achievements.${item.id}.name`)} description={t(`gamification.achievements.${item.id}.description`)} />)}</div>}
    </>
  )
  const list = (
    <>
      <OpenRows items={near} near />
      <OpenRows items={rest} near={false} />
      <div className="k-s16" />
      <Caption>{`${profile.achievementsEarned} / ${profile.achievementsTotal}`}</Caption>
    </>
  )
  return (
    <div data-page-viewport={wide ? '' : undefined} className="contents lg:[&_.k-columns]:min-h-0 lg:[&_.k-columns]:flex-1 lg:[&_.k-columns]:grid-rows-[minmax(0,1fr)]">
      <PageScreen top={back} talk scene={{ act: 'perch', options: { target: 'lane', x: Math.max(0.06, Math.min(1, gamification.xpProgress / 100)), size: 0.5, looks: [['lane', 0.5, 0.5], ['medal', 0.5, 0.5, 0], ['medal', 0.5, 0.5, 2]] } }} side={wide ? list : undefined}>{main}{wide ? null : list}</PageScreen>
    </div>
  )
}
