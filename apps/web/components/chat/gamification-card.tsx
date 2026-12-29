'use client'

import { useTranslations } from 'next-intl'
import type { GamificationCard as GamificationCardData } from '@orbit/shared/types/chat'
import { calculateXpProgress } from '@orbit/shared/utils'
import { gamificationCardTitleKey } from '@orbit/shared/chat/gamification-card-core'
import { GamificationStreak } from '@/components/gamification/gamification-streak'
import { LevelSummary } from '@/components/gamification/level-summary'
import { Medal } from '@/components/progress/medal'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { BlockFrame } from './read-block-frame'

type Achievement = NonNullable<GamificationCardData['state']['achievements']>['achievements'][number]

function Achievements({ items }: Readonly<{ items: readonly Achievement[] }>) {
  const t = useTranslations()
  const earned = items.filter((item) => item.isEarned)
  const open = items.filter((item) => !item.isEarned)
  return <>
    {earned.length > 0 ? <div className="k-medals">{earned.map((item) => <Medal key={item.id} achievement={item} name={t(`gamification.achievements.${item.id}.name`)} description={t(`gamification.achievements.${item.id}.description`)} />)}</div> : null}
    {open.length > 0 ? <SettingsGroup>{open.map((item) => {
      const name = t(`gamification.achievements.${item.id}.name`)
      const description = t(`gamification.achievements.${item.id}.description`)
      const progress = item.progressCurrent != null && item.progressTarget != null ? { name, current: item.progressCurrent, target: item.progressTarget } : null
      return progress
        ? <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={description} value={t('progressScreen.achievements.progress', progress)} accessibilityLabel={t('progressScreen.achievements.progressLabel', progress)} />
        : <ListRow key={item.id} placement="column" textMode="label" readOnly title={name} description={description} accessibilityLabel={t('progressScreen.achievements.unearnedState', { name })} />
    })}</SettingsGroup> : null}
  </>
}

export function GamificationCard({ card }: Readonly<{ card: GamificationCardData }>) {
  const t = useTranslations()
  const { profile, achievements, streak } = card.state
  return <BlockFrame wrapTitle title={t(gamificationCardTitleKey(card))} state="resting" count={null} items={[]}
    body={<div className="flex min-w-0 flex-col gap-6">
      {profile ? <LevelSummary profile={profile} xpProgress={calculateXpProgress(profile)} /> : null}
      {achievements && achievements.achievements.length > 0 ? <Achievements items={achievements.achievements} /> : null}
      {achievements?.achievements.length === 0 ? <p className="text-sm text-[var(--fg-2)]">{t('progressScreen.achievements.empty')}</p> : null}
      {streak ? <GamificationStreak streak={streak} read={card.read} showHeading={profile !== null || achievements !== null} /> : null}
    </div>} />
}
