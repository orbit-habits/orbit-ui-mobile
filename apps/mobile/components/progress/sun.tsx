import { Pressable, StyleSheet, View } from 'react-native'
import Svg, { Line } from 'react-native-svg'
import type { SunRay } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'

export interface SunReading extends SunRay {
  reading: string
}

interface SunChartProps {
  rays: readonly SunReading[]
  label: string
  size: number
  box: number
  selected?: string | null
  onSelect?: (startDate: string) => void
  off?: boolean
}

/** The thirty days as the rays of a sun. A touch on a ray reads its day, and each ray has its own name for a screen reader. */
export function SunChart({ rays, label, size, box, selected = null, onSelect, off = false }: Readonly<SunChartProps>) {
  const tokens = usePaperTokens()
  const hub = useSceneAnchor('hub')
  const scale = size / box
  const ink = (ray: SunReading) => {
    if (off) return tokens.bgElev2
    if (ray.startDate === selected || ray.last) return tokens.primarySoft
    return ray.rate ? tokens.fg1 : tokens.trackEmpty
  }
  return (
    <View accessibilityLabel={off ? undefined : label} accessibilityRole={off ? undefined : 'summary'} importantForAccessibility={off ? 'no-hide-descendants' : 'yes'} style={{ width: size, height: size, alignSelf: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
        {rays.map((ray) => <Line key={ray.key} x1={ray.from[0]} y1={ray.from[1]} x2={ray.to[0]} y2={ray.to[1]} stroke={ink(ray)} strokeWidth={7} strokeLinecap="round" />)}
      </Svg>
      <View ref={hub} collapsable={false} pointerEvents="none" style={styles.hub} />
      {off ? null : rays.map((ray) => (
        <Pressable key={ray.key} accessibilityRole="button" accessibilityLabel={ray.reading} accessibilityState={{ selected: ray.startDate === selected }} onPress={() => onSelect?.(ray.startDate)} hitSlop={4} style={[styles.hit, { left: ray.to[0] * scale - 14, top: ray.to[1] * scale - 14 }]} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  hub: { position: 'absolute', left: '50%', top: '50%', width: 1, height: 1 },
  hit: { position: 'absolute', width: 28, height: 28 },
})
