'use client'

import { useLocale, useTranslations } from 'next-intl'
import { agreeHourArticle, describeHabitResult, formatHabitCadence, formatLocaleDayInSentence, getAccountDay, resolveResultDestination } from '@orbit/shared/utils'
import { ResultDialog } from '@/components/ui/result-dialog'
import { useHabitDetail } from '@/hooks/use-habits'
import { useProfile } from '@/hooks/use-profile'
import { useTimeFormat } from '@/hooks/use-time-format'

export type ResultDestinationPath = '/' | `/calendar?date=${string}`

interface HabitResultDialogProps {
  habitId: string
  change: 'created' | 'updated'
  onClose: () => void
  onOpenDestination: (path: ResultDestinationPath) => void
  onCreateAnother?: () => void
}

/**
 * The result dialog of a saved habit. The sentence names the facts of the saved record, read back from
 * the query cache, never the draft. The dialog opens only once the saved record is there. When the read fails,
 * the dialog still opens with a plain sentence, because the save worked and a person must never see silence.
 */
export function HabitResultDialog({ habitId, change, onClose, onOpenDestination, onCreateAnother }: Readonly<HabitResultDialogProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const locale = useLocale()
  const { profile } = useProfile()
  const { displayTime } = useTimeFormat()
  const { data: saved, error } = useHabitDetail(habitId)
  if (!saved && error) {
    return (
      <ResultDialog
        title={t('result.title')}
        sentence={t('result.savedUnread')}
        primaryLabel={t('result.seeToday')}
        onPrimary={() => onOpenDestination('/')}
        secondaryLabel={onCreateAnother ? t('result.createAnother') : undefined}
        onSecondary={onCreateAnother}
        onClose={onClose}
        quiet={change === 'updated'}
      />
    )
  }
  if (!saved) return null
  const item = {
    itemType: saved.frequencyUnit || saved.isFlexible ? 'habit' as const : 'task' as const,
    isGeneral: saved.isGeneral,
    dueDate: saved.dueDate || null,
    dueTime: saved.dueTime,
    frequencyUnit: saved.frequencyUnit,
    frequencyQuantity: saved.frequencyQuantity,
    isFlexible: saved.isFlexible,
    days: saved.days,
    monthDays: saved.monthDays,
    intervalWeeks: saved.intervalWeeks,
  }
  const sentence = describeHabitResult(item, change)
  const today = getAccountDay(new Date(), profile?.timeZone)
  const date = item.dueDate ? formatLocaleDayInSentence(item.dueDate, today, locale) : ''
  const sentenceText = agreeHourArticle(t(sentence.key, {
    date,
    start: date,
    time: displayTime(item.dueTime),
    cadence: sentence.cadence ? formatHabitCadence(sentence.cadence, locale, (key, values) => t(key, values)) : '',
  }))
  const destination = resolveResultDestination(item, today)
  return (
    <ResultDialog
      title={t('result.title')}
      sentence={sentenceText}
      primaryLabel={t(destination === 'today' ? 'result.seeToday' : 'result.seeCalendar')}
      onPrimary={() => onOpenDestination(destination === 'today' || !item.dueDate ? '/' : `/calendar?date=${item.dueDate}`)}
      secondaryLabel={onCreateAnother ? t('result.createAnother') : undefined}
      onSecondary={onCreateAnother}
      onClose={onClose}
      quiet={change === 'updated'}
    />
  )
}
