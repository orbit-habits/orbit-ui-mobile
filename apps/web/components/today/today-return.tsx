'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { pickReturnHabit } from '@orbit/shared/utils'
import { HabitCheck } from '@/components/kit/habit-check'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useTimeFormat } from '@/hooks/use-time-format'

function Waiting({ habit, onOpen, onLog }: Readonly<{ habit: NormalizedHabit; onOpen: () => void; onLog?: () => void }>) {
  const t = useTranslations()
  const { displayTime } = useTimeFormat()
  return (
    <div data-scene="row" className="k-row k-lead1">
      <button type="button" className="k-open text-start" onClick={onOpen}>
        <span className="k-txt"><b>{habit.title}</b>{habit.dueTime ? <small>{displayTime(habit.dueTime)}</small> : null}</span>
      </button>
      {onLog ? <HabitCheck checked={false} slip={habit.isBadHabit} label={`${t('habits.logHabit')}: ${habit.title}`} onPress={onLog} /> : null}
    </div>
  )
}

/** The day after days away: the paper is orange, Orbit says that it kept everything, and one habit waits. */
export function TodayReturn({ top, line, habits, onOpen, onProgress, onDay }: Readonly<{ top: ReactNode; line: string; habits: readonly NormalizedHabit[]; onOpen: (habitId: string) => void; onProgress: () => void; onDay: () => void }>) {
  const t = useTranslations()
  const { mutate } = useLogHabit()
  const waiting = pickReturnHabit(habits)
  const log = (habitId: string) => {
    mutate({ habitId, intent: 'log' })
    onDay()
  }
  return (
    <MomentScreen name={t('nav.today')} paper="moment" top={top} title={t('today.return.title')} line={line} max={44} talk scene={{ act: 'lift', options: { target: 'sky', name: 'bottle', thing: 2.1, size: 1.3 } }}
      ways={<><PillButton onClick={onProgress}>{t('today.return.seeProgress')}</PillButton><PillButton variant="ghost" onClick={onDay}>{t('today.return.seeDay')}</PillButton></>}>
      {waiting ? <Waiting habit={waiting.habit} onOpen={() => onOpen(waiting.habit.id)} onLog={waiting.onePress ? () => log(waiting.habit.id) : undefined} /> : null}
    </MomentScreen>
  )
}
