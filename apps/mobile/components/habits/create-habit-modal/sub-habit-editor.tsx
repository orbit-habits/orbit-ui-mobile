import { IconButton } from '@/components/ui/icon-button'
import { X } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import { AddLine } from '@/components/kit/add-line'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MAX_HABIT_TITLE_LENGTH, MAX_SUB_HABITS } from '@orbit/shared/validation'
import type { createTokensV2 } from '@/lib/theme'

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
}

export function SubHabitEditor({ task = false, subHabits, proposedItemCount = 0, onUpdateSubHabit, onRemoveSubHabit, onAddSubHabit, tokens }: Readonly<SubHabitEditorProps>) {
  const { t } = useTranslation()
  return (
    <View style={{ gap: 4 }}>
      {subHabits.map((entry, index) => (
        <Input key={entry.id} hideLabel autoComplete="off" maxLength={MAX_HABIT_TITLE_LENGTH} value={entry.value}
          label={task ? t('habits.form.subTaskInputLabel', { index: index + 1 }) : t('habits.form.subHabitInputLabel', { index: index + 1 })}
          placeholder={task ? t('habits.form.subTaskPlaceholder') : t('habits.form.subHabitPlaceholder')}
          proposed={index >= subHabits.length - proposedItemCount ? { label: t('habits.detail.proposed') } : undefined}
          onChange={(value) => onUpdateSubHabit(entry.id, value)}
          trailing={<IconButton label={task ? t('habits.form.removeSubTask') : t('habits.form.removeSubHabit')} onPress={() => onRemoveSubHabit(entry.id)}><X size={20} color={tokens.fg1} strokeWidth={1.5} accessible={false} /></IconButton>} />
      ))}
      <AddLine label={task ? t('habits.form.addSubTask') : t('habits.form.addSubHabit')} disabled={subHabits.length >= MAX_SUB_HABITS} onAdd={onAddSubHabit} />
    </View>
  )
}
