import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { Pressable, Text, View } from 'react-native'
import { PillButton } from '@/components/ui/pill-button'

/** One step of the guided habit flow in the smallest frame: the question, the Orbit line, the answers, the free part and the ways. */
export function StepFrame({ view, backLabel = 'Back', onBack }: Readonly<{ view: FlowStepView; backLabel?: string; onBack?: () => void }>) {
  return (
    <View testID="step-frame">
      <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={view.onBack ?? onBack} />
      <Text accessibilityRole="header" accessibilityHint={view.line ?? undefined}>{view.question}</Text>
      {view.line ? <Text testID="step-line">{view.line}</Text> : null}
      {view.options}
      {view.free}
      {view.primary ? <PillButton loading={view.primary.loading} disabled={view.primary.disabled} hint={view.primary.hint} onClick={view.primary.onPress}>{view.primary.label}</PillButton> : null}
      {view.secondary ? <PillButton variant="ghost" onClick={view.secondary.onPress}>{view.secondary.label}</PillButton> : null}
      {view.footer}
    </View>
  )
}
