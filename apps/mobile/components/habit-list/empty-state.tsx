import { SPACING } from '@orbit/shared/theme'

import { ActionRow } from '@/components/ui/action-row'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { PillButton } from '@/components/ui/pill-button'
import { BigTitle } from '@/components/kit/big-title'
import { Lead } from '@/components/kit/words'
import { RetryWay } from '@/components/kit/ways'
import { createTokensV2 } from '@/lib/theme'
import { useScreen } from '@/components/kit/use-screen'
import { useAppTheme } from '@/lib/use-app-theme'
import { HABIT_FREQUENCY_FILTER_OPTIONS } from '@orbit/shared/utils/habit-frequency-filter'
import type { HabitFrequencyFilter } from '@orbit/shared/stores'
import { useUIStore } from '@/stores/ui-store'

interface HabitListEmptyStateProps {
  title: string
  description: string
  actionIcon?: 'refresh'
  actionLabel?: string
  onAction?: () => void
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
  askAiLabel,
  onAskAi,
  variant = 'primary',
}: Readonly<HabitListEmptyStateProps>) {
  const { left, right } = useScreen()
  const isAiPrompt = variant === 'primary'
  const hasDistinctDescription = Boolean(description) && description !== title
  const showAiAction = isAiPrompt && Boolean(askAiLabel) && Boolean(onAskAi)
  const action = actionIcon && actionLabel
    ? <RetryWay label={actionLabel} onRetry={onAction} />
    : actionLabel ? <PillButton onClick={onAction}>{actionLabel}</PillButton> : null
  return (
    <View style={[styles.container, { paddingLeft: left, paddingRight: right }]}>
      <BigTitle max={32}>{title}</BigTitle>
      {hasDistinctDescription ? <Lead>{description}</Lead> : null}
      {action || showAiAction ? (
        <ActionRow>
          {action}
          {showAiAction && askAiLabel ? <PillButton variant="ghost" onClick={onAskAi}>{askAiLabel}</PillButton> : null}
        </ActionRow>
      ) : null}
    </View>
  )
}

export function HabitListNothingOpen() {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { t } = useTranslation()
  return <Text style={[styles.nothingOpen, { color: tokens.fg3 }]}>{t('habits.nothingOpen')}</Text>
}

export function HabitListFrequencyEmptyState({ frequencyUnit, onClear }: Readonly<{ frequencyUnit: HabitFrequencyFilter; onClear?: () => void }>) {
  const { t } = useTranslation()
  const option = HABIT_FREQUENCY_FILTER_OPTIONS.find(({ value }) => value === frequencyUnit)!
  return <HabitListEmptyState
    title={t(option.labelKey)} description={t('habits.nothingOpen')}
    actionLabel={t('habits.filter.clear')}
    onAction={onClear ?? (() => useUIStore.getState().setFilters({ frequencyUnit: undefined }))}
  />
}

const styles = StyleSheet.create({
  nothingOpen: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 22,
  },
  container: {
    gap: SPACING.s16,
    paddingTop: SPACING.s32,
    paddingBottom: SPACING.s24,
  },
})
