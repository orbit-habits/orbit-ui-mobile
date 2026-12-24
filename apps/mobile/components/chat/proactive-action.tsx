import { Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ProactiveItem } from '@orbit/shared/types'
import { createAstraAllowanceTranslator, proactiveActionLabelKey } from '@orbit/shared/utils'
import { useProactiveAction } from '@/hooks/use-proactive-action'
import { usePaperTokens } from '@/components/kit/paper'
import { SkeletonFace } from '@/components/ui/skeleton'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'

export function ProactiveAction({ item, acted, isOnline, onSend }: Readonly<{
  item: ProactiveItem
  acted: boolean
  isOnline: boolean
  onSend: (prompt: string) => Promise<void>
}>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  const press = usePressValue()
  const { reason, waiting, allowance, act, aiMessagesPeriod } = useProactiveAction(item, acted, isOnline, onSend)
  const allowanceText = createAstraAllowanceTranslator(t, { aiMessagesPeriod }, i18n.language)
  const label = item.actionLabel || t(proactiveActionLabelKey(item.trigger))
  const explanation = reason ? allowanceText(reason, { allowance }) : undefined
  return <View style={{ alignItems: 'flex-start', gap: 8, paddingVertical: 8 }}>
    <InsetFocusPressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={explanation} accessibilityState={{ disabled: reason !== null || waiting, busy: waiting }} disabled={reason !== null || waiting} onPress={act} onPressIn={press.onPressIn} onPressOut={press.onPressOut} style={{ minHeight: 44, maxWidth: '100%', justifyContent: 'center', overflow: 'hidden', opacity: reason ? 0.5 : 1 }}>{waiting ? <SkeletonFace /> : null}<PressScale pressed={press.pressed} disabled={reason !== null || waiting}><Text style={{ color: tokens.primaryText, fontFamily: 'Geist_500Medium', fontSize: 15, lineHeight: 21 }}>{label}</Text></PressScale></InsetFocusPressable>
    <Text accessibilityLiveRegion="polite" style={[{ color: tokens.fg2, fontSize: 14, lineHeight: 14 * 1.55, fontFamily: 'Geist_400Regular' }, !explanation ? { position: 'absolute', width: 0, height: 0 } : null]}>{explanation}</Text>
  </View>
}
