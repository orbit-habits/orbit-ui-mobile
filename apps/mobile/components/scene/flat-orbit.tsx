import { View } from 'react-native'
import type { Mode, Seat } from '@orbit/scene'
import { ORBIT_MASCOT_BOX_WIDTH, ORBIT_MASCOT_PLANET_RADIUS, orbitMascotHeight } from '@orbit/shared/contracts/brand'
import { resolvePaper } from '@orbit/shared/theme'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const SIZE = 128
const RADIUS = (SIZE / ORBIT_MASCOT_BOX_WIDTH) * ORBIT_MASCOT_PLANET_RADIUS

export interface Flat extends Seat { mode: Mode }

/** Orbit with no 3D, at the place where the scene puts it. */
export function FlatOrbit({ x, y, radius, mode }: Readonly<Flat>) {
  const { currentScheme, savedTheme } = useAppTheme()
  const paper = mode === 'flip' ? resolvePaper('flip', savedTheme, savedTheme) : mode
  return (
    <View testID="orbit-flat" style={{ position: 'absolute', left: x - SIZE / 2, top: y - orbitMascotHeight(SIZE) / 2, transform: [{ scale: radius / RADIUS }] }}>
      <OrbitMascot size={SIZE} still tokens={createTokensV2(currentScheme, paper)} />
    </View>
  )
}
