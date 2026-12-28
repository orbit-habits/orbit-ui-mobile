'use client'
'use no memo' // WHY: React Compiler would cache form reads on the stable form object, so the fields would keep old values. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocale } from 'next-intl'
import { createUseGuidedHabitFlow, type GuidedHabitFlowForm } from '@orbit/shared/hooks/guided-habit-flow-core'
import { isHabitAiLimitReached, type GuidedHabitFlowInitialDraftState, type HabitFlowAnswers, type HabitFlowStepKey, type HabitFormControllerOptions, type HabitFormSuggestionPatch, type HabitPhraseFormOwnership, applySuggestionSchedule } from '@orbit/shared/utils'
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { useAccountTimeZone } from '@/hooks/use-account-time-zone'
import { useDateInterpretation } from '@/hooks/use-date-interpretation'
import { useHabitPhraseRead } from '@/hooks/use-habit-phrase-read'
import { useOffline } from '@/hooks/use-offline'
import { useProfile } from '@/hooks/use-profile'

const useGuidedHabitFlowCore = createUseGuidedHabitFlow({ useState, useEffect, useMemo, useCallback, useRef })

interface GuidedHabitFlowOptions {
  formHelpers: HabitFormHelpers
  lockedGeneral: boolean | null
  mode: 'create' | 'edit'
  startStep?: HabitFlowStepKey
  initialDraftState?: GuidedHabitFlowInitialDraftState
  onFlowStateChange?: (state: { answers: HabitFlowAnswers; deliberateType: 'task' | 'habit' | null }) => void
  onReminderEnabledChange?: (enabled: boolean) => void
  onSlipAlertEnabledChange?: (enabled: boolean) => void
  onPhraseOwnershipChange?: (ownership: HabitPhraseFormOwnership) => void
  suggestSetup?: HabitFormControllerOptions['action']
}

/** The web wiring of the shared guided habit flow: the form of the modal, the locale of next-intl, the profile and the free phrase reader and the Orbit date read. */
export function useGuidedHabitFlow({ formHelpers, lockedGeneral, mode, startStep, initialDraftState, onFlowStateChange, onReminderEnabledChange, onSlipAlertEnabledChange, onPhraseOwnershipChange, suggestSetup }: Readonly<GuidedHabitFlowOptions>) {
  const { form } = formHelpers
  const { profile } = useProfile()
  const timeZone = useAccountTimeZone()
  const { isOnline } = useOffline()
  const { mutateAsync: readPhrase } = useHabitPhraseRead()
  const { mutateAsync: interpretDateRequest } = useDateInterpretation()
  const interpretDate = useCallback((request: { phrase: string; language: string }) => interpretDateRequest(request), [interpretDateRequest])
  const flowForm: GuidedHabitFlowForm = useMemo(() => ({
    getValues: () => form.getValues(),
    setField: (field, value) => form.setValue(field, value as never, { shouldDirty: true }),
  }), [form])
  const applySchedule = useCallback((patch: HabitFormSuggestionPatch, ownership: HabitPhraseFormOwnership) => applySuggestionSchedule(patch, formHelpers, ownership), [formHelpers])
  return useGuidedHabitFlowCore({
    mode, startStep, initialDraftState, onFlowStateChange, lockedGeneral, onReminderEnabledChange, onSlipAlertEnabledChange, onPhraseOwnershipChange, suggestSetup,
    locale: useLocale(),
    timeZone,
    isOnline,
    helpers: formHelpers,
    form: flowForm,
    watched: { title: form.watch('title'), itemType: form.watch('itemType'), dueDate: form.watch('dueDate'), dueTime: form.watch('dueTime'), frequencyUnit: form.watch('frequencyUnit'), isFlexible: form.watch('isFlexible') },
    readPhrase,
    interpretDate,
    atOrbitLimit: isHabitAiLimitReached(profile?.aiMessagesUsed ?? 0, profile?.aiMessagesLimit ?? 5),
    applySchedule,
  })
}
