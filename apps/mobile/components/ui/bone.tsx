import type { StyleProp, ViewStyle } from 'react-native'
import { StyleSheet } from 'react-native'
import Animated from 'react-native-reanimated'
import type { AppTokensV2 } from '@/lib/theme'
import { useSkeletonBeat } from './skeleton-clock'

/** One shape of a page that loads. `line` is its place down the page: the beat goes from the first line to the last. */
export function Bone({ tokens, line, style }: Readonly<{ tokens: AppTokensV2; line?: number; style?: StyleProp<ViewStyle> }>) {
  const beat = useSkeletonBeat(line)
  return <Animated.View style={[styles.bone, { backgroundColor: tokens.bgElev }, style, beat]} />
}

const styles = StyleSheet.create({ bone: { borderRadius: 8 } })
