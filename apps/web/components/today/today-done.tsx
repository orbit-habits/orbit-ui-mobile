'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useWide } from '@/components/progress/split'

const SCENE = { act: 'system', options: { party: true, size: 1.4 } } as const
const WIDE_SCENE = { act: 'system', options: { party: true, size: 1.9, thing: 1.9, rx: 4.6, ry: 2.6 } } as const

/** The moment when every habit of today is done: the paper is orange, and Orbit throws the objects of the day around itself. */
export function TodayDone({ top, onTomorrow, onDay, children }: Readonly<{ top: ReactNode; onTomorrow?: () => void; onDay: () => void; children: ReactNode }>) {
  const t = useTranslations()
  const wide = useWide()
  return (
    <MomentScreen name={t('nav.today')} paper="moment" top={top} title={t('today.done.title')} line={t('habits.allDoneHint')} max={46} talk scene={wide ? WIDE_SCENE : SCENE}
      ways={<>{onTomorrow ? <PillButton onClick={onTomorrow}>{t('habits.seeUpcoming')}</PillButton> : null}<PillButton variant="ghost" onClick={onDay}>{t('today.return.seeDay')}</PillButton></>}>
      <div className="k-hidden-panel" hidden>{children}</div>
    </MomentScreen>
  )
}
