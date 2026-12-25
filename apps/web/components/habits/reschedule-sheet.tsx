'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import {
  buildRescheduleProposalLabels,
  getFriendlyErrorMessage,
  parseAPIDate,
} from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildRescheduleUpdateRequest } from '@/lib/habit-request-builders'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { Lead } from '@/components/kit/words'
import { Skeleton } from '@/components/ui/skeleton'
import { PillButton } from '@/components/ui/pill-button'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useProfile } from '@/hooks/use-profile'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useAppToast } from '@/hooks/use-app-toast'
import { useRescheduleSuggestion } from '@/hooks/use-reschedule-suggestion'
import { useToday } from '@/app/(app)/today-provider'
import { RescheduleProposal } from './reschedule-proposal'

interface RescheduleSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  habit: NormalizedHabit | null
}

/**
 * The sheet where Orbit proposes an AI reschedule for an overdue habit. Pro users see the
 * suggested schedule plus rationale and can accept it in one tap (applied through the existing
 * habit-update path); free users see an upgrade prompt. Mirrors apps/mobile reschedule-sheet.tsx.
 */
export function RescheduleSheet({ open, onOpenChange, habit }: Readonly<RescheduleSheetProps>) {
  const t = useTranslations()
  const router = useRouter()
  const { sheetRef, closeSheet } = useSheetHost()
  const uiLocale = useLocale()
  const { profile } = useProfile()
  const { displayTime } = useTimeFormat()
  const updateHabit = useUpdateHabit()
  const { showError } = useAppToast()
  const wide = useIsWideDesktop()
  const todayStr = useToday(profile?.timeZone)

  const hasProAccess = profile?.hasProAccess ?? false
  const locale = profile?.language ?? uiLocale
  const isOverdue = habit?.isOverdue ?? false

  const { suggestion, isLoading, isPaused, error, refetch } = useRescheduleSuggestion({
    habitId: habit?.id ?? '',
    locale,
    enabled: open && hasProAccess && isOverdue,
  })

  const handleClosed = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])

  const handleAccept = useCallback(async () => {
    if (!habit || !suggestion) return
    const request = buildRescheduleUpdateRequest(habit, suggestion)
    try {
      await updateHabit.mutateAsync({ habitId: habit.id, data: request })
      closeSheet(handleClosed)
    } catch (mutationError: unknown) {
      showError(
        getFriendlyErrorMessage(mutationError, (key, values) => t(key, values), 'errors.updateHabit', 'habit'),
      )
    }
  }, [closeSheet, handleClosed, habit, suggestion, updateHabit, showError, t])

  function renderFooter() {
    if (hasProAccess && isLoading) return null
    const filledVariant = wide ? 'secondary' : 'primary'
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
            onClick={() =>
              closeSheet(() => {
                handleClosed()
                router.push('/upgrade')
              })
            }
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

  function renderBody() {
    if (!hasProAccess) return <Lead>{t('habits.reschedule.freePrompt')}</Lead>
    if (isLoading) {
      return (
        <div className="flex flex-col gap-3">
          <Lead>{t('habits.reschedule.loading')}</Lead>
          <div data-testid="reschedule-loading-skeleton" className="flex flex-col gap-2">
            <Skeleton variant="habit-row" label={t('habits.reschedule.loading')} />
            <Skeleton variant="habit-row" grouped />
          </div>
        </div>
      )
    }
    if (isPaused) return <Lead>{t('shell.composer.offline.reason')}</Lead>
    if (error || !suggestion) return <Lead>{t('habits.reschedule.error')}</Lead>
    return (
      <RescheduleProposal
        proposedLabel={t('habits.form.proposedByAstra')}
        {...buildRescheduleProposalLabels(suggestion, {
          locale,
          today: parseAPIDate(todayStr),
          translate: t,
          formatTime: displayTime,
        })}
        rationale={suggestion.rationale}
        disclosure={t('aiDisclosure.notMedicalAdvice')}
      />
    )
  }

  return (
    open ? (<Sheet
      ref={sheetRef}
      open
      onClose={handleClosed}
      title={t('habits.reschedule.title')}
      actions={renderFooter()}
    >
      {renderBody()}
    </Sheet>) : null
  )
}
