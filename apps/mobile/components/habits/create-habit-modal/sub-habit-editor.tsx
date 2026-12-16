import { IconButton } from '@/components/ui/icon-button'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { Text, View } from 'react-native'
import { Plus, Trash2 } from '@/components/ui/icons'
import { useTranslation } from 'react-i18next'
import { MAX_HABIT_TITLE_LENGTH, MAX_SUB_HABITS } from '@orbit/shared/validation'
import { BottomSheetAppTextInput } from '@/components/ui/bottom-sheet-app-text-input'
import type { createTokensV2 } from '@/lib/theme'
import { Proposed } from '@/components/ui/proposed'
import { useState } from 'react'

export interface SubHabitEntry {
  id: string
  value: string
}

interface SubHabitEditorProps {
  task?: boolean
  subHabits: SubHabitEntry[]
  proposedItemCount?: number
  onUpdateSubHabit: (id: string, value: string) => void
  onRemoveSubHabit: (id: string) => void
  onAddSubHabit: () => void
  tokens: ReturnType<typeof createTokensV2>
  styles: {
    subHabitsSection: object
    subHabitsList: object
    subHabitRow: object
    subHabitIndex: object
    subHabitInput: object
    subHabitRemoveButton: object
    addSubHabitButton: object
    addSubHabitText: object
  }
}

export function SubHabitEditor({
  task = false,
  subHabits,
  proposedItemCount = 0,
  onUpdateSubHabit,
  onRemoveSubHabit,
  onAddSubHabit,
  tokens,
  styles,
}: Readonly<SubHabitEditorProps>) {
  const { t } = useTranslation()
  const [focusedId, setFocusedId] = useState<string | null>(null)

  return (
    <View style={styles.subHabitsSection}>
      {subHabits.length > 0 ? (
        <View style={styles.subHabitsList}>
          {subHabits.map((entry, index) => (
            <Proposed key={entry.id} keepMounted proposed={index >= subHabits.length - proposedItemCount} scope="row" label={t('habits.detail.proposed')}>
            <View style={[styles.subHabitRow, {
              borderColor: focusedId === entry.id ? tokens.primary : tokens.borderControl,
              borderWidth: focusedId === entry.id ? 2 : 1,
            }]}>
              <Text style={styles.subHabitIndex}>{index + 1}</Text>
              <BottomSheetAppTextInput
                value={entry.value}
                maxLength={MAX_HABIT_TITLE_LENGTH}
                placeholder={task ? t('habits.form.subTaskPlaceholder') : t('habits.form.subHabitPlaceholder')}
                placeholderTextColor={tokens.fg3}
                accessibilityLabel={task ? t('habits.form.subTaskInputLabel', { index: index + 1 }) : t('habits.form.subHabitInputLabel', { index: index + 1 })}
                style={styles.subHabitInput}
                focusBorder={false}
                onFocus={() => setFocusedId(entry.id)}
                onBlur={() => setFocusedId((current) => current === entry.id ? null : current)}
                onChangeText={(val: string) => onUpdateSubHabit(entry.id, val)}
              />
              <Pressable
                style={styles.subHabitRemoveButton}
                onPress={() => onRemoveSubHabit(entry.id)}
                hitSlop={{
                  top: 6,
                  bottom: 6,
                  left: 6,
                  right: 6,
                }}
                accessibilityRole="button"
                accessibilityLabel={task ? t('habits.form.removeSubTask') : t('habits.form.removeSubHabit')}
              >
                <Trash2 size={16} color={tokens.fg3} strokeWidth={2} />
              </Pressable>
            </View>
            </Proposed>
          ))}
        </View>
      ) : null}
      <IconButton label={task ? t('habits.form.addSubTask') : t('habits.form.addSubHabit')} disabled={subHabits.length >= MAX_SUB_HABITS} onPress={onAddSubHabit}><Plus size={20} strokeWidth={1.5} accessible={false} /></IconButton>
    </View>
  )
}
