import { useTranslation } from 'react-i18next'
import { useRouter } from 'expo-router'
import { getOrbitRest } from '@orbit/shared/chat'
import { getReturningInterval, getTodayAiSlot } from '@orbit/shared/utils'
import { useOffline } from '@/hooks/use-offline'
import { useProactiveItem } from '@/hooks/use-proactive-item'
import { useUIStore } from '@/stores/ui-store'
import { useProfile } from '@/hooks/use-profile'
import { TodayQuietLine } from './today-quiet-line'
import { TodayAISummary } from './today-ai-summary'

interface TodayAiProps {
  today: string
  isTodaySelected: boolean
  suppressed: boolean
}

export function TodayAi({ today, isTodaySelected, suppressed }: Readonly<TodayAiProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const router = useRouter()
  const { profile } = useProfile()
  const { item: proactive, openItem } = useProactiveItem()
  const { isOnline } = useOffline()
  const rest = getOrbitRest({ isOnline, profile })
  const line = getTodayAiSlot({
    isTodaySelected, inDrillOrSurface: suppressed, item: proactive,
    returning: getReturningInterval(profile?.lastCompletionDate, profile?.timeZone),
  }, t)

  if (!line) return null
  if (rest && line !== 'summary') return <TodayQuietLine text={t(rest)} destination={t('todayAi.openConversation')} onPress={() => useUIStore.getState().setAiConversationOpen(true)} />
  if (line === 'summary') return <TodayAISummary date={today} />
  return <TodayQuietLine text={line.text} destination={line.destination} role={line.item ? 'button' : 'link'}
    onPress={() => { if (line.item) openItem(line.item); else router.navigate('/progress') }} />
}
