import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import { prepareChatRequest } from '@orbit/shared/stores'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { HabitRecentTurns } from '@orbit/shared/utils'
import { Lead } from '@/components/kit/words'
import { useChatStore } from '@/stores/chat-store'
import { useUIStore } from '@/stores/ui-store'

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

/** One fact of the last turns, as a line of text. A habit with no turn done shows nothing, because a count of zero reads as a miss. A turn of a habit to avoid counts as done when it has no slip, so its line says that the person avoided it. `keepsRoom` holds the place of the line while it is not known, so the page under it never moves. */
export function HabitDetailOrbitLine({ habit, recent, keepsRoom = false }: Readonly<{ habit: Pick<NormalizedHabit, 'isBadHabit'>; recent: HabitRecentTurns | null; keepsRoom?: boolean }>) {
  const { t } = useTranslation()
  const facts = habit.isBadHabit ? 'habits.detail.orbit.turnsFree' : 'habits.detail.orbit.turns'
  return (
    <View testID="habit-detail-orbit-line" style={{ alignItems: 'flex-start', gap: 4 }}>
      {recent ? <Lead>{t(`${facts}.${recent.unit}`, { done: recent.done, total: recent.total, every: recent.every })}</Lead> : keepsRoom ? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Lead>{'\u00a0'}</Lead></View> : null}
    </View>
  )
}
