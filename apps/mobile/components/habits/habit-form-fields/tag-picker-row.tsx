import { PickerRow } from '@/components/ui/picker-row'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { useMemo } from 'react'
import { StyleSheet } from 'react-native'
import { Pencil, Trash2 } from '@/components/ui/icons'
import type { HabitTag } from '@orbit/shared/types/habit'
import type { createTokensV2 } from '@/lib/theme'
import { useThemeTokens } from '@/hooks/use-theme-tokens'

/** One tag: a press toggles it, and its own controls rename and delete it. */
export function TagPickerRow({ tag, selected, atLimit, disabled, onToggle, onEdit, onDelete, editLabel, deleteLabel }: Readonly<{
  tag: HabitTag
  selected: boolean
  atLimit: boolean
  disabled: boolean
  onToggle: (id: string) => void
  onEdit: (tag: HabitTag) => void
  onDelete: (id: string) => void
  editLabel: string
  deleteLabel: string
}>) {
  const tokens = useThemeTokens()
  const styles = useMemo(() => createStyles(tokens), [tokens])
  return <PickerRow name={tag.name} selected={selected} disabled={disabled || (!selected && atLimit)} onToggle={() => onToggle(tag.id)} value={selected ? '✓' : ''} valueHidden><Pressable accessibilityRole="button" accessibilityLabel={`${editLabel}: ${tag.name}`} disabled={disabled} style={({ pressed }) => [styles.iconButton, disabled ? styles.disabled : null, pressed ? styles.pressed : null]} onPress={() => onEdit(tag)}><Pencil size={16} color={tokens.fg3} strokeWidth={2} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`${deleteLabel}: ${tag.name}`} disabled={disabled} style={({ pressed }) => [styles.iconButton, disabled ? styles.disabled : null, pressed ? styles.pressed : null]} onPress={() => onDelete(tag.id)}><Trash2 size={16} color={tokens.fg3} strokeWidth={2} /></Pressable></PickerRow>
}

type Tokens = ReturnType<typeof createTokensV2>
function createStyles(tokens: Tokens) { return StyleSheet.create({
  iconButton: { alignItems: 'center', borderRadius: 999, overflow: 'hidden', height: TOUCH_TARGET_MIN, justifyContent: 'center', width: TOUCH_TARGET_MIN }, disabled: { opacity: 0.4 }, pressed: { backgroundColor: tokens.bgHover },
}) }
