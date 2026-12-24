import type { ComponentProps } from 'react'
import { MotionPressable } from '@/components/ui/motion-pressable'

/** The press of the redesign: the part gets smaller under the finger on the UI thread, before any render. */
export function Press({ pressScale = 0.95, ...props }: Readonly<ComponentProps<typeof MotionPressable>>) {
  return <MotionPressable focusInset pressScale={pressScale} {...props} />
}
