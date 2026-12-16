import { useTranslation } from 'react-i18next'
import { useRouter } from 'expo-router'
import { getOrbitRest } from '@orbit/shared/chat'
import { getReturningInterval, getTodayAstraSlot } from '@orbit/shared/utils'
import { useFlag } from '@/hooks/use-flag'
import { useOffline } from '@/hooks/use-offline'
import { useProactiveItem } from '@/hooks/use-proactive-item'
import { useUIStore } from '@/stores/ui-store'
import { useProfile } from '@/hooks/use-profile'
import { TodayAstraLine } from './today-astra-line'
import { TodayAISummary } from './today-ai-summary'

interface TodayAstraProps {
  today: string
  isTodaySelected: boolean
  suppressed: boolean
}

export function TodayAstra({ today, isTodaySelected, suppressed }: Readonly<TodayAstraProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const router = useRouter()
  const { profile } = useProfile()
  const { item: proactive, openItem } = useProactiveItem()
  const guided = useFlag('orbit_guided_flows')
  const { isOnline } = useOffline()
  const rest = guided ? getOrbitRest({ isOnline, profile }) : null
  const line = getTodayAstraSlot({
    isTodaySelected, inDrillOrSurface: suppressed, item: proactive, guided,
    returning: getReturningInterval(profile?.lastCompletionDate, profile?.timeZone),
  }, t)

  if (!line) return null
  if (rest && line !== 'summary') return <TodayAstraLine mascotState="descansando" text={t(rest)} destination={t('todayAstra.openConversation')} onPress={() => useUIStore.getState().setAstraConversationOpen(true)} />
  if (line === 'summary') return <TodayAISummary date={today} />
  return <TodayAstraLine text={line.text} destination={line.destination} role={line.item ? 'button' : 'link'}
    onPress={() => { if (line.item) openItem(line.item); else router.navigate('/progress') }} />
}
