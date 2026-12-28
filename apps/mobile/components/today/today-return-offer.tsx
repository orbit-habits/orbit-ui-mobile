import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ReturnBacklog } from '@orbit/shared/utils'
import { useOptionalShellChat } from '@/components/chat/chat-composer-context'
import { usePaperTokens } from '@/components/kit/paper'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { kitType } from '@/lib/theme'
import { useUIStore } from '@/stores/ui-store'

function Count({ label, count }: Readonly<{ label: string; count: number }>) {
  const tokens = usePaperTokens()
  if (!count) return null
  return (
    <View accessible accessibilityLabel={`${label}: ${count}`} style={styles.row}>
      <Text maxFontSizeMultiplier={1.3} style={[kitType.bandTitle, styles.label, { color: tokens.fg1 }]}>{label}</Text>
      <Text maxFontSizeMultiplier={1.3} style={[kitType.bandTitle, { color: tokens.fg1 }]}>{count}</Text>
    </View>
  )
}

/** The day after days away with a lot left behind: Orbit says how much there is, and one press lets it make the plan. */
export function TodayReturnOffer({ top, backlog, onAnswer }: Readonly<{ top: ReactNode; backlog: ReturnBacklog; onAnswer: () => void }>) {
  const { t } = useTranslation()
  const chat = useOptionalShellChat()
  const reorganize = () => {
    onAnswer()
    useUIStore.getState().setAiConversationOpen(true)
    void chat?.sendMessage(t('today.return.prompt'))
  }
  return (
    <MomentScreen paper="moment" top={top} title={t('today.return.offerTitle')} line={t('today.return.offerLine')} max={44} talk scene={{ act: 'lift', options: { target: 'sky', name: 'bottle', thing: 2.1, size: 1.3 } }}
      ways={<><PillButton variant="primary" onClick={reorganize}>{t('today.return.reorganize')}</PillButton><PillButton variant="ghost" onClick={onAnswer}>{t('today.return.seeDay')}</PillButton></>}>
      <Count label={t('today.return.lateTasks')} count={backlog.lateTasks} />
      <Count label={t('today.return.stoppedHabits')} count={backlog.stoppedHabits} />
    </MomentScreen>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { flex: 1, minWidth: 0 },
})
