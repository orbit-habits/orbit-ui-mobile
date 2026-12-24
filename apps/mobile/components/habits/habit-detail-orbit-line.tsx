import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import type { HabitDayValue } from '@orbit/shared/contracts/dates'
import { prepareChatRequest } from '@orbit/shared/stores'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { countDoneInRecentDays } from '@orbit/shared/utils'
import { Lead } from '@/components/kit/words'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

const RECENT_DAYS = 7

export type HabitAsk = 'review' | 'pause' | 'rename'

/** Opens the conversation with one request about this habit: its review, a pause for the week, or a new name. */
export function useHabitAsk(habit: NormalizedHabit) {
  const { t } = useTranslation()
  return (kind: HabitAsk) => {
    const request = {
      review: { label: t('habits.detail.askAstra'), prompt: t('habits.detail.askAstraSeedDefault', { title: habit.title }) },
      pause: { label: t('shell.composer.chips.habitDetail.pauseThisWeek'), prompt: t('shell.composer.prompts.habitDetail.pauseThisWeek', { title: habit.title }) },
      rename: { label: t('shell.composer.chips.habitDetail.rename'), prompt: t('shell.composer.prompts.habitDetail.rename', { title: habit.title }) },
    }[kind]
    prepareChatRequest(useChatStore.getState(), { id: `habit-detail:${kind}:${habit.id}`, ...request })
    useUIStore.getState().setAstraConversationOpen(true)
  }
}

/** One fact of the last seven days, as a line of text. A habit with no day done shows nothing, because a count of zero reads as a miss. A day of a habit to avoid counts as done when it has no slip, so its line says that the person avoided it. */
export function HabitDetailOrbitLine({ habit, days }: Readonly<{ habit: NormalizedHabit; days: readonly HabitDayValue[] | undefined }>) {
  const { t } = useTranslation()
  const done = days ? countDoneInRecentDays(days, RECENT_DAYS) : 0
  const fact = habit.isBadHabit ? 'habits.detail.orbit.lastSevenDaysFree' : 'habits.detail.orbit.lastSevenDays'
  return (
    <View testID="habit-detail-orbit-line" style={{ alignItems: 'flex-start', gap: 4 }}>
      {done > 0 ? <Lead>{t(fact, { done })}</Lead> : null}
    </View>
  )
}
