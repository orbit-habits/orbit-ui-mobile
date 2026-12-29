'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { GamificationCard } from '@orbit/shared/types/chat'
import { gamificationStreakPresentation } from '@orbit/shared/chat/gamification-card-core'
import { DayStrip } from '@/components/progress/streak-strip'
import { StreakFacts } from '@/components/progress/streak-facts'
import { StreakFigure } from './streak-figure'

export function GamificationStreak({ streak, read, showHeading }: Readonly<{ streak: NonNullable<GamificationCard['state']['streak']>; read: GamificationCard['read']; showHeading: boolean }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const locale = useLocale()
  const presentation = gamificationStreakPresentation(streak, read, locale, t)
  return <div className="flex min-w-0 flex-col gap-4">
    {showHeading ? <h3 className="text-base font-medium text-[var(--fg-1)]">{t('progressScreen.sections.streak')}</h3> : null}
    <StreakFigure currentStreak={streak.currentStreak} />
    <DayStrip days={presentation.days} words={{ ...presentation.dayWords, 'not-scheduled': presentation.dayWords.notScheduled }} label={presentation.stripLabel} />
    <StreakFacts {...presentation.freeze} />
  </div>
}
