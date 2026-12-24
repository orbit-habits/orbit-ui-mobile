import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { Scene } from '@/components/scene'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'

/** The place of Orbit on a screen. `talk` makes Orbit a control that opens the conversation. In a window the rail already shows Orbit, so `home` draws nothing there. */
export function SceneSlot({ scene, talk }: Readonly<{ scene?: SceneSpec; talk?: boolean }>) {
  const wide = useIsWideDesktop()
  if (wide && scene?.act === 'home') return null
  return scene ? <Scene spec={scene} talk={talk} /> : null
}
