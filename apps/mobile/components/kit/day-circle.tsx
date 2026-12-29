import { StyleSheet, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import type { DayCircleProps } from '@orbit/shared/contracts/kit'
import { ICE } from '@orbit/shared/theme'
import { dayCircleLine, dayCirclePoints } from '@orbit/shared/utils'
import { usePaperTokens } from './paper'
import { useSceneAnchor } from './scene-slot'

/** The last days as points round one thing. The last point is today. */
export function DayCircle({ days, size = 230, label, children }: Readonly<DayCircleProps>) {
  const tokens = usePaperTokens()
  const circle = useSceneAnchor('day-circle')
  const hub = useSceneAnchor('hub')
  const moment = tokens.title !== tokens.fg1
  const line = dayCircleLine(days, { size })
  const colors = { done: tokens.fg1, frozen: ICE.month, open: moment ? tokens.bgElev : tokens.bgElev2, today: moment ? tokens.title : tokens.primarySoft }
  return (
    <View ref={circle} collapsable={false} accessible accessibilityRole="image" accessibilityLabel={label} style={[styles.circle, { width: size, height: size }]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={StyleSheet.absoluteFill}>
        {line === null ? null : <Circle cx={size / 2} cy={size / 2} r={line} fill="none" stroke={colors.open} strokeWidth={2} />}
        {dayCirclePoints(days, { size }).map((point, index) => <Circle key={index} cx={point.x} cy={point.y} r={point.r} fill={colors[point.state]} />)}
      </Svg>
      <View ref={hub} collapsable={false} style={styles.hub} />
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  circle: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  hub: { position: 'absolute', left: '50%', top: '50%', width: 1, height: 1 },
})
