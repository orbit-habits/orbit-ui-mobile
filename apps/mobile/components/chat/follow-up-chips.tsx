import { useRef, useState } from 'react'
import { ScrollView, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { getChatFollowUps } from '@orbit/shared/chat'
import type { ChatMessage } from '@orbit/shared/types/chat'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

/** The follow-ups are plain words in one row, as the ideas of the desk. */
export function FollowUpChips({ followUps, followUpContext, onSelect }: Readonly<{
  followUps: readonly string[]
  followUpContext?: ChatMessage['followUpContext']
  onSelect: (text: string) => void
}>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const selected = useRef(false)
  const [submitted, setSubmitted] = useState(false)
  const chips = getChatFollowUps({ followUps: [...followUps], followUpContext })
  if (!chips.length) return null
  return <ScrollView horizontal style={{ width: '100%' }} showsHorizontalScrollIndicator={false} accessibilityLabel={t('chat.followUps.label')}
    contentContainerStyle={{ alignItems: 'center', gap: 22, minHeight: TOUCH_TARGET_MIN }}>
    {chips.map(item => <InsetFocusPressable key={item.question} accessibilityRole="button" accessibilityLabel={item.label} disabled={submitted} accessibilityState={{ disabled: submitted }}
      style={{ minHeight: TOUCH_TARGET_MIN, justifyContent: 'center', opacity: submitted ? 0.5 : 1 }} onPress={() => {
        if (selected.current) return
        selected.current = true
        setSubmitted(true)
        onSelect(item.question)
      }}><Text style={{ color: tokens.fg2, fontFamily: 'Geist_500Medium', fontSize: 15 }}>{item.label}</Text></InsetFocusPressable>)}
  </ScrollView>
}
