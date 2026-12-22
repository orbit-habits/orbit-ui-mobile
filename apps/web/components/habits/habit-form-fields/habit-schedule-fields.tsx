'use client'

import { useTranslations } from 'next-intl'
import type { FrequencyUnit } from '@orbit/shared/types/habit'
import { buildHabitFrequencyUnits, type HabitScheduleFieldsProps } from '@orbit/shared/utils'
import { Proposed } from '@/components/ui/proposed'
import { Input } from '@/components/ui/input'
import { RadioGroup } from '@/components/ui/radio-group'
import { FormSectionLabel } from './form-section-label'
import { RadioRow } from '@/components/ui/select-check'

export function HabitScheduleFields({ unit, quantity, flexible, disabled, onChange, onModeChange, proposed = false, hidden = false, hideMode = false }: Readonly<HabitScheduleFieldsProps>) {
  const t = useTranslations()
  const availability = disabled ? { disabled: true as const, reason: t('common.locked') } : { disabled: false as const }
  const invalid = Boolean(unit) && (quantity === null || !Number.isInteger(quantity) || quantity < 1)
  const change = (nextUnit: FrequencyUnit, nextQuantity: number | null, nextFlexible: boolean) => {
    if (!disabled) onChange(nextUnit, nextQuantity, nextFlexible)
  }
  if (hidden) return null
  return (
    <section data-schedule-questions="" className="flex min-w-0 flex-col gap-6">
      {hideMode ? null : <div className="flex min-w-0 flex-col gap-2">
      <FormSectionLabel>{t('habits.form.frequency')}</FormSectionLabel>
      <RadioGroup aria-label={t('habits.form.frequency')}>
        <Proposed keepMounted inset proposed={proposed && (Boolean(unit) && !flexible)} scope="row" label={t('habits.detail.proposed')}>
          <RadioRow proposed={proposed && (Boolean(unit) && !flexible)} label={t('habits.form.every')} selected={Boolean(unit) && !flexible} {...availability} onSelect={() => { if (!disabled) onModeChange(false) }} />
        </Proposed>
        <Proposed keepMounted inset proposed={proposed && flexible} scope="row" label={t('habits.detail.proposed')}>
          <RadioRow proposed={proposed && flexible} label={t('habits.form.timesPerUnit')} selected={flexible} {...availability} onSelect={() => { if (!disabled) onModeChange(true) }} />
        </Proposed>
      </RadioGroup>
      </div>}
      <Input
        proposed={proposed ? { label: t('habits.detail.proposed') } : undefined}
        label={flexible ? t('habits.form.timesCount') : t('habits.form.everyCount', { unit: unit ?? 'Day' })}
        name="frequencyQuantity"
        autoComplete="off"
        kind="number"
        inputMode="numeric"
        mono
        value={quantity === null ? '' : String(quantity)}
        disabled={disabled}
        error={invalid ? t('habits.form.frequencyRequired') : undefined}
        onChange={(value) => change(unit ?? 'Day', value.trim() === '' ? null : Number(value), flexible)}
      />
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-sm font-medium text-[var(--fg-2)]">{t('habits.form.unit')}</span>
        <RadioGroup aria-label={t('habits.form.unit')}>
          {buildHabitFrequencyUnits({ unitDay: t('habits.form.unitDay'), unitWeek: t('habits.form.unitWeek'), unitMonth: t('habits.form.unitMonth'), unitYear: t('habits.form.unitYear') }).map((option) => (
            <Proposed key={option.value} keepMounted inset proposed={proposed && unit === option.value} scope="row" label={t('habits.detail.proposed')}>
              <RadioRow proposed={proposed && unit === option.value} label={option.label} selected={unit === option.value} {...availability} onSelect={() => change(option.value, quantity ?? 1, flexible)} />
            </Proposed>
          ))}
        </RadioGroup>
        {flexible && unit && quantity !== null && !invalid ? <span className="text-sm leading-[1.5] text-[var(--fg-3)]">{t('habits.form.flexibleDescription', { n: quantity, unit })}</span> : null}
      </div>
    </section>
  )
}
