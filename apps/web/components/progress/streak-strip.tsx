'use client'

import { useLocale, useTranslations } from 'next-intl'
import { getDateTimeFormat, type buildStreakWeekDays } from '@orbit/shared/utils'

type StreakDay = ReturnType<typeof buildStreakWeekDays>[number]

const STATUS_CLASS = { active: 'k-on', frozen: 'k-ice', today: '', missed: '', 'not-scheduled': '' } as const

/**
 * The last days as circles: filled for an active day, ice for a frozen one, an open ring for the others. The last day is larger.
 * On the orange paper of Sequência the last day is ink. On plain paper it keeps the look of its state, because that ink is too dark on dark paper.
 */
export function DayStrip({ days, label, words, paper = 'plain' }: Readonly<{
  days: readonly StreakDay[]
  label: string
  words: Readonly<Record<StreakDay['status'], string>>
  paper?: 'moment' | 'plain'
}>) {
  const locale = useLocale()
  const last = paper === 'moment' ? ' k-last' : ' k-end'
  return (
    <fieldset className="min-w-0 k-strip" aria-label={label} data-streak-strip="">
      {days.map((day, index) => {
        const date = getDateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(day.date)
        return <i key={day.dateStr} data-scene="strip" data-state={day.status} role="img" aria-label={`${date}, ${words[day.status]}`} className={`${STATUS_CLASS[day.status]}${index === days.length - 1 ? last : ''}`.trim() || undefined} />
      })}
    </fieldset>
  )
}

/** The keys of the strip in one line, with the same circles. It wraps when the line is full. */
export function LegendKeys() {
  const t = useTranslations()
  return (
    <fieldset aria-label={t('progressScreen.streak.legend')} className="min-w-0 flex flex-wrap gap-x-6" data-streak-legend="">
      {([['k-on', 'active'], ['k-ice', 'frozen'], ['', 'missed']] as const).map(([cls, name]) => (
        <span key={name} className="k-keyed"><span className="k-strip"><i className={cls || undefined} /></span>{t(`progressScreen.streak.${name}`)}</span>
      ))}
    </fieldset>
  )
}
