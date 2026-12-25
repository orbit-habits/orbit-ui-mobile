import { useCallback } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  buildRescheduleProposalLabels,
  buildRescheduleUpdateRequest,
  getFriendlyErrorMessage,
  parseAPIDate,
} from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { Lead } from '@/components/kit/words'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { PillButton } from '@/components/ui/pill-button'
import { useProfile } from '@/hooks/use-profile'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useAppToast } from '@/hooks/use-app-toast'
import { useRescheduleSuggestion } from '@/hooks/use-reschedule-suggestion'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'
import { RescheduleProposal } from './reschedule-proposal'

interface RescheduleSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  habit: NormalizedHabit | null
}

/**
 * The sheet where Orbit proposes an AI reschedule for an overdue habit. Pro users see the
 * suggested schedule plus rationale and can accept it in one tap (applied through the existing
 * habit-update path); free users see an upgrade prompt. Mirrors apps/web reschedule-sheet.tsx.
 */
export function RescheduleSheet({ open, onOpenChange, habit }: Readonly<RescheduleSheetProps>) {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const { profile } = useProfile()
  const { displayTime } = useTimeFormat()
  const updateHabit = useUpdateHabit()
  const { showError } = useAppToast()
  const { width } = useWindowDimensions()
  const filledVariant = width >= WIDE_DESKTOP_BREAKPOINT ? 'secondary' : 'primary'

  const hasProAccess = profile?.hasProAccess ?? false
  const locale = profile?.language ?? i18n.language
  const isOverdue = habit?.isOverdue ?? false
  const todayStr = useCurrentDate(profile?.timeZone)
  const { sheetRef, closeSheet } = useSheetHost()

  const { suggestion, isLoading, isPaused, error, refetch } = useRescheduleSuggestion({
    habitId: habit?.id ?? '',
    locale,
    enabled: open && hasProAccess && isOverdue,
  })

  const translate = useCallback(
    (key: string, values?: Record<string, string | number | Date>) => t(key, values),
    [t],
  )

  const handleAccept = useCallback(async () => {
    if (!habit || !suggestion) return
    const request = buildRescheduleUpdateRequest(habit, suggestion)
    try {
      await updateHabit.mutateAsync({ habitId: habit.id, data: request })
      closeSheet(() => onOpenChange(false))
    } catch (mutationError: unknown) {
      showError(getFriendlyErrorMessage(mutationError, translate, 'errors.updateHabit', 'habit'))
    }
  }, [closeSheet, habit, suggestion, updateHabit, onOpenChange, showError, translate])

  function renderBody() {
    if (!hasProAccess) {
      return <Lead>{t('habits.reschedule.freePrompt')}</Lead>
    }
    if (isLoading) {
      return (
        <View style={styles.suggestionBlock}>
          <Lead>{t('habits.reschedule.loading')}</Lead>
          <Skeleton variant="habit-row" label={t('habits.reschedule.loading')} />
          <Skeleton variant="habit-row" grouped />
        </View>
      )
    }
    if (isPaused) {
      return <Lead>{t('shell.composer.offline.reason')}</Lead>
    }
    if (error || !suggestion) return <Lead>{t('habits.reschedule.error')}</Lead>
    return (
      <RescheduleProposal
        proposedLabel={t('habits.form.proposedByAstra')}
        {...buildRescheduleProposalLabels(suggestion, {
          locale,
          today: parseAPIDate(todayStr),
          translate,
          formatTime: displayTime,
        })}
        rationale={suggestion.rationale}
        disclosure={t('aiDisclosure.notMedicalAdvice')}
      />
    )
  }

  function renderActions() {
    if (hasProAccess && isLoading) return null
    if (!hasProAccess) {
      return (
        <>
          <PillButton variant="ghost" size="sm" onClick={() => closeSheet()}>
            {t('habits.reschedule.dismiss')}
          </PillButton>
          {/* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Hoje.dc.html rsPro (D42) */}
          <PillButton
            variant={filledVariant}
            size="sm"
            onClick={() => {
              closeSheet(() => {
                onOpenChange(false)
                router.push('/upgrade')
              })
            }}
          >
            {t('habits.reschedule.upgrade')}
          </PillButton>
        </>
      )
    }
    if (error || (!suggestion && !isPaused)) {
      return (
        <>
          <PillButton variant="ghost" size="sm" onClick={() => closeSheet()}>
            {t('habits.reschedule.dismiss')}
          </PillButton>
          <PillButton variant={filledVariant} size="sm" onClick={() => void refetch()}>
            {t('habits.reschedule.suggestDate')}
          </PillButton>
        </>
      )
    }
    return (
      <>
        <PillButton variant="ghost" size="sm" disabled={updateHabit.isPending} onClick={() => closeSheet()}>
          {t('habits.reschedule.dismiss')}
        </PillButton>
        {/* eslint-disable-next-line local/max-button-words -- granted canvas label, Orbit Hoje.dc.html rsUse (D42) */}
        <PillButton
          variant={filledVariant}
          size="sm"
          disabled={!suggestion}
          loading={updateHabit.isPending}
          onClick={() => void handleAccept()}
        >
          {t('habits.reschedule.accept')}
        </PillButton>
      </>
    )
  }

  return (
    open ? (<Sheet
      ref={sheetRef}
      open
      onClose={() => onOpenChange(false)}
      title={t('habits.reschedule.title')}
      actions={renderActions()}
    >
      {renderBody()}
    </Sheet>) : null
  )
}

const styles = StyleSheet.create({ suggestionBlock: { gap: 12 } })
