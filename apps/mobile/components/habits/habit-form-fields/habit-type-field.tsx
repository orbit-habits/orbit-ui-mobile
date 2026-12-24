import { useHabitFormInteraction } from './habit-form-interaction'
import { Text, View } from 'react-native'
import { useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { RadioGroup } from '@/components/ui/radio-group'
import { ChoiceRow } from '@/components/kit/choice-row'

export function HabitTypeField({ formHelpers, lockedGeneral, onChange }: Readonly<{ formHelpers: HabitFormHelpers; lockedGeneral: boolean | null; onChange: (type: 'task' | 'habit') => void }>) {
  const { disabled, guard } = useHabitFormInteraction()
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const itemType = useWatch({ control: formHelpers.form.control, name: 'itemType' })
  const errors = formHelpers.form.formState.errors
  const recurrenceMismatch = errors.datePhrase?.message === 'habits.form.recurrenceRequiresHabit' || errors.datePhrase?.message === 'errors.api.generalMismatchWithParent'
  const choose = guard((type: 'task' | 'habit') => { onChange(type); formHelpers.chooseItemType(type) })
  return (
      <View style={{ minWidth: 0, gap: 8 }}>
        <Text style={{ color: tokens.fg2, fontSize: 14, fontFamily: 'Geist_500Medium' }}>{t('habits.form.itemType')}</Text>
        <RadioGroup accessibilityLabel={t('habits.form.itemType')} focusRequest={recurrenceMismatch ? formHelpers.validationFocusRequest : undefined} accessibilityHint={recurrenceMismatch ? t('habits.form.recurrenceRequiresHabit') : undefined}>
          <ChoiceRow label={t('habits.form.typeHabit')} note={t('habits.form.typeHabitHint')} selected={itemType === 'habit'} disabled={disabled || lockedGeneral === true} onSelect={() => choose('habit')} />
          <ChoiceRow label={t('habits.form.typeTask')} note={t('habits.form.typeTaskHint')} selected={itemType === 'task'} disabled={disabled} onSelect={() => choose('task')} />
        </RadioGroup>
      </View>
  )
}
