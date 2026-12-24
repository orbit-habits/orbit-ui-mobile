'use client'
'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useTranslations } from 'next-intl'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { RadioGroup } from '@/components/ui/radio-group'
import { ChoiceRow } from '@/components/kit/choice-row'

export function HabitTypeField({ formHelpers, lockedGeneral, onChange }: Readonly<{ formHelpers: HabitFormHelpers; lockedGeneral: boolean | null; onChange: (type: 'task' | 'habit') => void }>) {
  const t = useTranslations()
  const itemType = formHelpers.form.watch('itemType')
  const errors = formHelpers.form.formState.errors
  const recurrenceMismatch = errors.datePhrase?.message === 'habits.form.recurrenceRequiresHabit' || errors.datePhrase?.message === 'errors.api.generalMismatchWithParent'
  const choose = (type: 'task' | 'habit') => { onChange(type); formHelpers.chooseItemType(type) }
  return (
      <div className="flex min-w-0 flex-col gap-2">
        <RadioGroup aria-label={t('habits.form.itemType')} focusRequest={recurrenceMismatch ? formHelpers.validationFocusRequest : undefined} aria-required="true">
          <ChoiceRow label={t('habits.form.typeHabit')} note={t('habits.form.typeHabitHint')} selected={itemType === 'habit'} disabled={lockedGeneral === true} onSelect={() => choose('habit')} />
          <ChoiceRow label={t('habits.form.typeTask')} note={t('habits.form.typeTaskHint')} selected={itemType === 'task'} onSelect={() => choose('task')} />
        </RadioGroup>
      </div>
  )
}
