import { StyleSheet, View } from 'react-native'
import { Plus } from '@/components/ui/icons'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { useSceneState } from '@/components/scene'
import { SIZES } from '@/components/kit/sizes'

/**
 * The create button in the middle of the bar. When Orbit waits there, the round button makes room for it and a small
 * plus stays: the press creates in both cases.
 */
export function CreateButton({ label, onPress }: Readonly<{ label: string; onPress: () => void }>) {
  const { onCreate: orbitHere } = useSceneState()
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('plus')
  return (
    <Press ref={anchor} collapsable={false} pressScale={0.86} testID="fab" accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={orbitHere ? SEATED_SLOP : undefined} style={styles.target}>
      {orbitHere
        ? <View style={[styles.badge, { backgroundColor: tokens.fg1, borderColor: tokens.bg }]}><Plus size={16} strokeWidth={2.6} color={tokens.bg} /></View>
        : <View style={[styles.round, { backgroundColor: tokens.fg1 }]}><Plus size={20} strokeWidth={2.6} color={tokens.bg} /></View>}
    </Press>
  )
}

// WHY: Orbit takes the left of the button for the conversation, so the plus keeps the 44 at its right and the two targets meet at one line. A negative left slop cuts the covered part away. https://reactnative.dev/docs/view#hitslop
const SEATED_SLOP = { left: -34, right: 22, top: 7, bottom: 7 }
const BADGE = SIZES.bar.badge + 6

const styles = StyleSheet.create({
  target: { width: SIZES.bar.create, height: SIZES.bar.height, alignItems: 'center', justifyContent: 'center' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: -4, bottom: 0, width: BADGE, height: BADGE, borderRadius: BADGE / 2, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
})
