import { useSheetTokens } from '@/components/kit/paper'
import { useTranslation } from 'react-i18next'
import { Text, View } from 'react-native'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { useRef, useState } from 'react'
import { useAfterTypedTimes } from '@/hooks/use-after-typed-times'
import type { HabitLog } from '@orbit/shared/types/calendar'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { repeatReminderClock, repeatReminderInstant } from '@orbit/shared/utils/repeat-reminders'
import { agreeHourArticle, getAccountDateTime, toTime24 } from '@orbit/shared/utils'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useProfile } from '@/hooks/use-profile'
import { useCorrectHabitDose } from '@/hooks/use-correct-habit-dose'
import { ActionRow } from '@/components/ui/action-row'
import { DateField } from '@/components/ui/date-field'
import { TimeField } from '@/components/ui/time-field'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { PillButton } from '@/components/ui/pill-button'
import { IconButton } from '@/components/ui/icon-button'
import { Clock, Pencil } from '@/components/ui/icons'
import { ToolPill } from '@/components/kit/tool-pill'

export function RepeatReminderDetail({ habit, logs }: Readonly<{ habit: NormalizedHabit; logs: HabitLog[] }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { displayReminderClock: displayClock } = useTimeFormat()
  const [editing, setEditing] = useState<HabitLog | null>(null)
  return <View style={{ gap: 12 }}>
    {habit.nextReminderAtUtc ? <Text style={{ color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 20 }}>{agreeHourArticle(t('habits.nextReminder', { time: displayClock(habit.nextReminderAtUtc) }))}</Text> : null}
    {habit.repeatReminder ? logs.filter((log) => log.value > 0).map((log) => <View key={log.id} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <Text style={{ color: tokens.fg3, fontFamily: 'Geist_400Regular', fontSize: 12, lineHeight: 20 }}>{agreeHourArticle(t('habits.takenAt', { time: displayClock(log.takenAtUtc ?? log.createdAtUtc) }))}</Text>
      <IconButton label={t('habits.changeTakenAt')} onClick={() => setEditing(log)}><Pencil size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    </View>) : null}
    {editing ? <DoseTimeEditor key={editing.id} habitId={habit.id} log={editing} onClose={() => setEditing(null)} /> : null}
  </View>
}

function DoseTimeEditor({ habitId, log, onClose }: Readonly<{ habitId: string; log: HabitLog; onClose: () => void }>) {
  const { t } = useTranslation()
  const tokens = useSheetTokens()
  const { profile } = useProfile()
  const timeZone = profile?.timeZone
  const initial = log.takenAtUtc ?? log.createdAtUtc
  const [date, setDate] = useState(() => getAccountDateTime(new Date(initial), timeZone).date)
  const [clock, setClock] = useState(() => repeatReminderClock(initial, timeZone))
  const [exactInstant, setExactInstant] = useState<string | null>(() => new Date(initial).toISOString())
  const [error, setError] = useState('')
  const saving = useRef(false)
  const [answering, setAnswering] = useState(false)
  const mutation = useCorrectHabitDose(habitId)
  const { sheetRef, closeSheet } = useSheetHost()
  async function save(answer?: string) {
    if (saving.current) return
    const takenAtUtc = answer ?? exactInstant ?? repeatReminderInstant(date, clock, timeZone)
    if (!takenAtUtc) { setError(t('habits.form.invalidTime')); return }
    saving.current = true
    setAnswering(answer !== undefined)
    setError('')
    try {
      await mutation.mutateAsync({ logId: log.id, takenAtUtc })
      closeSheet(onClose, onClose)
    } catch { setError(t('habits.doseSaveError')) }
    finally { saving.current = false }
  }
  const saveTyped = useAfterTypedTimes(() => { void save() })
  return <Sheet ref={sheetRef} open title={t('habits.takenAtQuestion')} onClose={mutation.isPending ? undefined : onClose} actions={<ActionRow>
    <PillButton size="sm" variant="ghost" disabled={mutation.isPending} onClick={() => closeSheet()}>{t('common.cancel')}</PillButton>
    <PillButton size="sm" loading={mutation.isPending && !answering} disabled={mutation.isPending} onClick={saveTyped}>{t('common.save')}</PillButton>
  </ActionRow>}>
    <View style={{ gap: 12 }}>
      {error ? <Text accessibilityLiveRegion="polite" style={{ color: tokens.statusBadText, fontSize: 14, lineHeight: 20 }}>{error}</Text> : null}
      {log.reminderAtUtc ? <View role="group" accessibilityLabel={t('habits.takenAtQuestion')} testID="dose-quick-options" style={{ flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 12 }}>
        <ToolPill icon={Clock} disabled={mutation.isPending} onPress={() => void save(new Date(log.reminderAtUtc!).toISOString())}>{t('habits.useReminderTime')}</ToolPill>
      </View> : null}
      <DateField label={t('habits.doseDate')} value={date} onChange={(value) => { setExactInstant(null); setDate(value) }} disabled={mutation.isPending} />
      <TimeField label={t('habits.doseTime')} value={toTime24(clock)} onChange={(value) => { setExactInstant(null); setClock(value) }} disabled={mutation.isPending} />
    </View>
  </Sheet>
}
