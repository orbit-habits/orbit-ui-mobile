'use client'

import { HABIT_SHEET_SCENES } from '@orbit/shared/utils/habit-moments'
import { useTranslations } from 'next-intl'
import { formatLocaleDate, getHabitLogDateConfirmationKeys, parseAPIDate } from '@orbit/shared/utils'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'

export interface PendingDateLog { habitId: string; intent: 'log' | 'unlog'; date: string; name: string; permanent: boolean }

/** The question after the last checklist item: log the habit, or not now. */
export function ChecklistCompletePrompt({ open, name, onCancel, onConfirm }: Readonly<{ open: boolean; name: string; onCancel: () => void; onConfirm: () => void }>) {
  const t = useTranslations()
  return (
    <ConfirmSheet scene={HABIT_SHEET_SCENES.allDone}
      open={open}
      title={t('habits.checklistCompleteTitle')}
      message={t('habits.checklistCompleteMessage', { name })}
      confirmLabel={t('habits.checklistCompleteConfirm')}
      cancelLabel={t('common.notNow')}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

/** The question before a log on another date. A removal that cannot be undone keeps its confirmation. */
export function LogDatePrompt({ pending, fallbackName, fallbackDate, language, onCancel, onConfirm }: Readonly<{ pending: PendingDateLog | null; fallbackName: string; fallbackDate: string; language: string; onCancel: () => void; onConfirm: () => void }>) {
  const t = useTranslations()
  const question = !pending?.permanent
  const keys = getHabitLogDateConfirmationKeys(pending?.intent, pending?.permanent)
  const values = { name: pending?.name ?? fallbackName, date: formatLocaleDate(parseAPIDate(pending?.date ?? fallbackDate), language, { dateStyle: 'long' }) }
  return (
    <ConfirmSheet scene={HABIT_SHEET_SCENES.takenAt}
      open={pending !== null}
      quickOptions={question}
      title={question ? t(pending?.intent === 'unlog' ? 'habits.detail.logDateUnlogQuestion' : 'habits.detail.logDateQuestion', values) : t('habits.detail.logDateConfirmTitle')}
      message={question ? '' : t(keys.message, values)}
      confirmLabel={t(keys.action)}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}
