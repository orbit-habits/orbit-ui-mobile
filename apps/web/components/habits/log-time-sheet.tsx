'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { HABIT_SHEET_SCENES } from '@orbit/shared/utils/habit-moments'
import { getDateTimeFormat, toTime24 } from '@orbit/shared/utils'
import { useTimeFormat } from '@/hooks/use-time-format'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { Answers } from '@/components/kit/answers'
import { HourRuler } from '@/components/kit/hour-ruler'

function clockNow(timeZone?: string | null): string {
  const parts = getDateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timeZone ?? 'UTC' }).format(new Date())
  return parts.replace(/^24/, '00')
}

interface LogTimeSheetProps {
  open: boolean
  reminderTime?: string | null
  timeZone?: string | null
  onSave: (time: string) => Promise<unknown>
  onClose: () => void
}

/** The hour at which a habit was done: the ruler, the words "Now" and "Use reminder time", and Save. */
export function LogTimeSheet({ open, reminderTime, ...rest }: Readonly<LogTimeSheetProps>) {
  return open && reminderTime ? <LogTimeSheetOpen reminderTime={reminderTime} {...rest} /> : null
}

function LogTimeSheetOpen({ reminderTime, timeZone, onSave, onClose }: Readonly<Omit<LogTimeSheetProps, 'open' | 'reminderTime'> & { reminderTime: string }>) {
  const t = useTranslations()
  const { displayTime } = useTimeFormat()
  const uses12 = /[ap]\.?\s?m/i.test(displayTime('13:00'))
  const [time, setTime] = useState(() => clockNow(timeZone))
  const [pick, setPick] = useState<'now' | 'reminder' | null>(null)
  const [saving, setSaving] = useState(false)
  const { sheetRef, closeSheet } = useSheetHost()
  const choose = (value: 'now' | 'reminder') => {
    setPick(value)
    setTime(value === 'now' ? clockNow(timeZone) : toTime24(reminderTime))
  }
  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      if (await onSave(time) !== false) closeSheet(onClose)
    } finally { setSaving(false) }
  }
  return <Sheet ref={sheetRef} open title={t('habits.takenAtQuestion')} scene={HABIT_SHEET_SCENES.takenAt} onClose={saving ? undefined : onClose} actions={<ActionRow>
    <PillButton size="sm" loading={saving} disabled={saving} onClick={() => void save()}>{t('common.save')}</PillButton>
  </ActionRow>}>
    <HourRuler value={time} label={t('habits.sentence.hourLabel')} uses12HourClock={uses12} formatTime={displayTime} onChange={(value) => { setPick(null); setTime(value) }} />
    <Answers label={t('habits.takenAtQuestion')} value={pick} oneLine onChange={choose} options={[
      { value: 'now', label: t('calendar.timeGrid.now') },
      { value: 'reminder', label: t('habits.useReminderTime') },
    ]} />
  </Sheet>
}
