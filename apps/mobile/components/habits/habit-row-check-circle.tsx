import { InsetFocusPressable as Pressable } from '@/components/ui/inset-focus-pressable'
import { useState } from 'react'
import { PressScale } from '@/components/motion/press-scale'
import { triggerHaptic } from '@/lib/haptics'
import type { HabitStatus } from '@orbit/shared/contracts/lists'
import { HABIT_CHECK_SIZE } from '@orbit/shared/utils/habit-row-status'
import { HabitCheck } from './habit-check'

interface CheckCircleProps {
  state: HabitStatus
  unavailable?: boolean
  onToggle: () => void
  disabled: boolean
  accessibilityLabel: string
  accessibilityHint?: string
  slipped?: boolean
}

export function CheckCircle({
  state,
  unavailable = false,
  onToggle,
  disabled,
  accessibilityLabel,
  accessibilityHint,
  slipped,
}: Readonly<CheckCircleProps>) {
  const [hovered, setHovered] = useState(false)
  return (
    <Pressable
      onPress={() => {
        if (disabled) return
        onToggle()
        if (state !== 'done') void triggerHaptic('selection')
      }}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      disabled={disabled}
      hitSlop={0}
      focusInset={(48 - HABIT_CHECK_SIZE) / 2}
      focusOffset={2}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={disabled ? accessibilityHint : undefined}
      accessibilityState={{ disabled }}
      style={{
        width: 48,
        minHeight: 48,
        borderRadius: 12,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {({ press }) => <PressScale pressed={press} disabled={disabled}>
        <HabitCheck status={state} slipped={slipped} unavailable={unavailable} label={unavailable ? undefined : accessibilityLabel}
          feedback={hovered && !disabled} press={press} pressDisabled={disabled} />
      </PressScale>}
    </Pressable>
  )
}
