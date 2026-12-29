import type { SwitchProps } from '@orbit/shared/contracts/forms'
import { StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { MARK_WHITE, motionPresets } from '@orbit/shared/theme'
import { toCssTransition, usePrefersReducedMotion } from '@/lib/motion'
import { ListRow } from './list-row'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'

export function Switch({ label, checked, disabled = false, onChange }: Readonly<SwitchProps>) {
  return <ListRow title={label} disabled={disabled} toggle={{ checked, onChange }} />
}

export function SwitchTrack({ checked, pending }: Readonly<{ checked: boolean; pending?: boolean }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const reducedMotion = usePrefersReducedMotion()
  const { enterDuration, enterEasing } = motionPresets.selection
  return <View accessible={false} importantForAccessibility="no-hide-descendants" data-slot="switch-track" data-checked={checked ? '' : undefined} data-pending={pending ? '' : undefined} style={[styles.track, { backgroundColor: checked ? tokens.primary : tokens.trackEmpty }]}>
    <Animated.View data-slot="switch-thumb" style={[styles.thumb, { backgroundColor: MARK_WHITE, transform: [{ translateX: checked ? 21 : 3 }], transition: toCssTransition(['transform'], reducedMotion ? 0 : enterDuration, enterEasing) }]} />
  </View>
}

const styles = StyleSheet.create({
  track: { width: 44, height: 26, borderRadius: 13, justifyContent: 'center' },
  thumb: { width: 20, height: 20, borderRadius: 10 },
})
