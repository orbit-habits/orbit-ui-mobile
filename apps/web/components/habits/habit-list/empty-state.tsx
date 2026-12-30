'use client'

import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { BigTitle } from '@/components/kit/big-title'
import { Lead } from '@/components/kit/words'
import { RetryWay } from '@/components/kit/ways'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from 'next-intl'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { HABIT_FREQUENCY_FILTER_OPTIONS } from '@orbit/shared/utils/habit-frequency-filter'
import type { HabitFrequencyFilter } from '@orbit/shared/stores'
import { useUIStore } from '@/stores/ui-store'

interface HabitListEmptyStateProps {
  title: string
  description: string
  actionIcon?: 'refresh'
  actionLabel?: string
  onAction?: () => void
  createRefusal?: boolean
  askAiLabel?: string
  onAskAi?: () => void
  variant?: 'primary' | 'secondary'
}

export function HabitListEmptyState({
  title,
  description,
  actionIcon,
  actionLabel,
  onAction,
  createRefusal,
  askAiLabel,
  onAskAi,
  variant = 'primary',
}: Readonly<HabitListEmptyStateProps>) {
  const t = useTranslations()
  const isAiPrompt = variant === 'primary'
  const hasDistinctDescription =
    Boolean(description) && description !== title
  const showAiAction = isAiPrompt && Boolean(askAiLabel) && Boolean(onAskAi)
  const showActions = showAiAction || (isAiPrompt && Boolean(actionLabel))

  return (
    <div className="flex flex-col gap-4 pb-6 pt-8">
      <BigTitle max={32}>{title}</BigTitle>
      {hasDistinctDescription ? <Lead>{description}</Lead> : null}
      {showActions || actionLabel ? (
        <ActionRow>
          {actionIcon && actionLabel
            ? <RetryWay label={actionLabel} onRetry={onAction} />
            : actionLabel ? <PillButton onClick={onAction}>{actionLabel}</PillButton> : null}
          {showAiAction && askAiLabel ? <PillButton variant="ghost" onClick={onAskAi}>{askAiLabel}</PillButton> : null}
        </ActionRow>
      ) : null}
      <div aria-live="polite" aria-atomic="true" className="w-full max-w-[300px]">
        {createRefusal ? <OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}
      </div>
    </div>
  )
}

export function HabitListNothingOpen() {
  const t = useTranslations()
  return <p style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--fg-3)', textWrap: 'pretty' }}>{t('habits.nothingOpen')}</p>
}

export function HabitListFrequencyEmptyState({ frequencyUnit, onClear }: Readonly<{ frequencyUnit: HabitFrequencyFilter; onClear?: () => void }>) {
  const t = useTranslations()
  const option = HABIT_FREQUENCY_FILTER_OPTIONS.find(({ value }) => value === frequencyUnit)!
  return <HabitListEmptyState
    title={t(option.labelKey)} description={t('habits.nothingOpen')}
    actionLabel={t('habits.filter.clear')}
    onAction={onClear ?? (() => useUIStore.getState().setFilters({ frequencyUnit: undefined }))}
  />
}

/** `grouped` makes every unit decoration, for a region whose parent already announces the load. */
export function HabitListSkeleton({ grouped }: Readonly<{ grouped?: boolean }> = {}) {
  const t = useTranslations()

  return (
    <div className="flex flex-col gap-3 px-4" aria-busy={grouped ? undefined : true}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Skeleton key={i} variant="habit-row" {...(grouped ? { grouped: true as const } : { label: t('common.loading') })} />
      ))}
    </div>
  )
}
