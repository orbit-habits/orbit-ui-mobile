import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { pickReturnHabit } from '@orbit/shared/utils'
import { HabitCheck } from '@/components/kit/habit-check'
import { MomentScreen } from '@/components/kit/screens'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { PillButton } from '@/components/ui/pill-button'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useTimeFormat } from '@/hooks/use-time-format'
import { kitType } from '@/lib/theme'

function Waiting({ habit, onOpen, onLog }: Readonly<{ habit: NormalizedHabit; onOpen: () => void; onLog?: () => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { displayTime } = useTimeFormat()
  return (
    <View style={styles.row}>
      <Press pressScale={0.98} accessibilityRole="button" accessibilityLabel={habit.title} onPress={onOpen} style={styles.open}>
        <Text maxFontSizeMultiplier={1.3} numberOfLines={2} style={[kitType.bandTitle, { color: tokens.fg1 }]}>{habit.title}</Text>
        {habit.dueTime ? <Text maxFontSizeMultiplier={1.3} style={[kitType.note, { color: tokens.fg1 }]}>{displayTime(habit.dueTime)}</Text> : null}
      </Press>
      {onLog ? <HabitCheck checked={false} slip={habit.isBadHabit} label={`${t('habits.logHabit')}: ${habit.title}`} onPress={onLog} /> : null}
    </View>
  )
}

/** The day after days away: the paper is orange, Orbit says that it kept everything, and one habit waits. */
export function TodayReturn({ top, line, habits, onOpen, onProgress, onDay }: Readonly<{ top: ReactNode; line: string; habits: readonly NormalizedHabit[]; onOpen: (habitId: string) => void; onProgress: () => void; onDay: () => void }>) {
  const { t } = useTranslation()
  const { mutate } = useLogHabit()
  const waiting = pickReturnHabit(habits)
  const log = (habitId: string) => {
    mutate({ habitId, intent: 'log' })
    onDay()
  }
  return (
    <MomentScreen paper="moment" top={top} title={t('today.return.title')} line={line} max={44} talk scene={{ act: 'lift', options: { target: 'sky', name: 'bottle', thing: 2.1, size: 1.3 } }}
      ways={<><PillButton variant="primary" onClick={onProgress}>{t('today.return.seeProgress')}</PillButton><PillButton variant="ghost" onClick={onDay}>{t('today.return.seeDay')}</PillButton></>}>
      {waiting ? <Waiting habit={waiting.habit} onOpen={() => onOpen(waiting.habit.id)} onLog={waiting.onePress ? () => log(waiting.habit.id) : undefined} /> : null}
    </MomentScreen>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', marginRight: -12 },
  open: { flex: 1, minHeight: 48, justifyContent: 'center' },
})
