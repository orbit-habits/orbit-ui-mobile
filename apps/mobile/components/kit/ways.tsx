import { StyleSheet, View } from 'react-native'
import type { RetryWayProps, WaysProps } from '@orbit/shared/contracts/kit'
import { PillButton } from '@/components/ui/pill-button'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'

/** The ways on, at the left and in one line. The screen or the desk around them gives their margin. */
export function Ways({ children }: Readonly<WaysProps>) {
  const anchor = useSceneAnchor('ways')
  return <View ref={anchor} collapsable={false} style={styles.ways}>{children}</View>
}

export function RetryWay({ label, onRetry, ...state }: Readonly<RetryWayProps>) {
  return <PillButton {...state} onClick={onRetry}>{label}</PillButton>
}

const styles = StyleSheet.create({
  ways: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: SIZES.ways.row, columnGap: SIZES.ways.column },
})
