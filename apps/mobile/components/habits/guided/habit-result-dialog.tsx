import type { Href } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { agreeHourArticle, describeHabitResult, formatHabitCadence, type HabitResultItem, formatLocaleDayInSentence, getAccountDay, resolveResultDestination } from '@orbit/shared/utils'
import { ResultDialog } from '@/components/ui/result-dialog'
import { useHabitDetail } from '@/hooks/use-habit-queries'
import { useProfile } from '@/hooks/use-profile'
import { useTimeFormat } from '@/hooks/use-time-format'

interface HabitResultDialogProps {
  habitId: string
  change: 'created' | 'updated'
  onClose: () => void
  onOpenDestination: (path: Href) => void
  optimistic?: HabitResultItem
  onCreateAnother?: () => void
}

/**
 * The result dialog of a saved habit. The sentence names the facts of the saved record, read back from
 * the query cache, never the draft. The dialog opens only once the saved record is there.
 */
export function HabitResultDialog({ habitId, change, optimistic, onClose, onOpenDestination, onCreateAnother }: Readonly<HabitResultDialogProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const { profile } = useProfile()
  const { displayTime } = useTimeFormat()
  const queued = habitId.startsWith('offline-')
  const { data: saved } = useHabitDetail(queued ? null : habitId)
  const item: HabitResultItem | null = saved ? {
    itemType: saved.frequencyUnit || saved.isFlexible ? 'habit' : 'task',
    isGeneral: saved.isGeneral,
    dueDate: saved.dueDate || null,
    dueTime: saved.dueTime,
    frequencyUnit: saved.frequencyUnit,
    frequencyQuantity: saved.frequencyQuantity,
    isFlexible: saved.isFlexible,
    days: saved.days,
    monthDays: saved.monthDays,
    intervalWeeks: saved.intervalWeeks,
  } : optimistic ?? null
  if (!item) return null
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
      onPrimary={() => onOpenDestination(destination === 'today' || !item.dueDate ? '/(tabs)' : { pathname: '/(tabs)/calendar', params: { date: item.dueDate } })}
      secondaryLabel={onCreateAnother ? t('result.createAnother') : undefined}
      onSecondary={onCreateAnother}
      onClose={onClose}
      quiet={change === 'updated'}
    />
  )
}
