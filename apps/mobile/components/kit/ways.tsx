import { StyleSheet, View } from 'react-native'
import type { NextWayProps, RetryWayProps, WaysProps } from '@orbit/shared/contracts/kit'
import { PillButton } from '@/components/ui/pill-button'
import { ArrowRight } from '@/components/ui/icons'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'

/** The ways on, in one line from the left. An arrow to the next step ends the line at the right. The screen or the desk around them gives their margin. */
export function Ways({ children }: Readonly<WaysProps>) {
  const anchor = useSceneAnchor('ways')
  return <View ref={anchor} collapsable={false} style={styles.ways}>{children}</View>
}

export function RetryWay({ label, onRetry, ...state }: Readonly<RetryWayProps>) {
  return <PillButton {...state} onClick={onRetry}>{label}</PillButton>
}

/** The way to the next step of a flow: an arrow at the right, near the thumb. */
export function NextWay({ label, onNext, ...state }: Readonly<NextWayProps>) {
  return <View style={styles.next}><PillButton {...state} iconOnly label={label} minimumHeight={SIZES.ways.next} onClick={onNext}><ArrowRight size={24} strokeWidth={2} accessible={false} /></PillButton></View>
}

const styles = StyleSheet.create({
  next: { marginLeft: 'auto' },
  ways: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: SIZES.ways.row, columnGap: SIZES.ways.column },
})
