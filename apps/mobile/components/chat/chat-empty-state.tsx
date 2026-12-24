import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { BigTitle } from '@/components/kit/big-title'
import { Lead } from '@/components/kit/words'
import { Ways } from '@/components/kit/ways'
import { usePaperTokens } from '@/components/kit/paper'
import { kitType } from '@/lib/theme'
import { useScreen } from '@/components/kit/use-screen'

/** The empty thread: its title stands above Orbit, and Orbit lives in the scene of the conversation. A thread that rests (offline or at the limit) says why in one line. */
export function ChatEmptyState({ title, line, ways }: Readonly<{ title: string; line?: string; ways?: ReactNode }>) {
  const { left, right } = useScreen()
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return <View style={[styles.root, { paddingLeft: left, paddingRight: right }]}>
    <BigTitle>{title}</BigTitle>
    {line ? <Lead>{line}</Lead> : null}
    {ways ? <Ways>{ways}</Ways> : null}
    <Text testID="astra-ai-disclosure" style={[kitType.note, { color: tokens.fg3 }]}>{t('aiDisclosure.notMedicalAdvice')}</Text>
  </View>
}

const styles = StyleSheet.create({ root: { gap: 12, paddingBottom: 16 } })
