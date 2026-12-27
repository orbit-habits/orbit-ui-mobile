'use client'

import { useEffect, useRef } from 'react'
import { createUseGoalCreation } from '@orbit/shared/hooks'
import { useAccountTimeZone } from '@/hooks/use-account-time-zone'
import { useBackendFieldErrors } from '@/hooks/use-backend-field-errors'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useAccountId } from '@/lib/account-scope'
import {
  forgetStoredGoalCreationDraft,
  readStoredGoalCreationDraft,
  writeStoredGoalCreationDraft,
} from '@/lib/creation-draft-storage'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useCreateGoal } from '@/hooks/use-goals'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { useHeldAccountId } from '@/stores/auth-store'

function useGoalDraftAccountId(): string | null {
  const scoped = useAccountId()
  const held = useHeldAccountId()
  return scoped ?? held
}

export const useGoalCreation = createUseGoalCreation<HTMLInputElement>({
  useState: useAccountScopedState,
  useRef,
  useEffect,
  useDismissGuard,
  useCreateGoal,
  useSubmitHold,
  useBackendFieldErrors,
  getAccountGeneration,
  useAccountId: useGoalDraftAccountId,
  useTimeZone: useAccountTimeZone,
  readDraft: readStoredGoalCreationDraft,
  writeDraft: writeStoredGoalCreationDraft,
  clearDraft: forgetStoredGoalCreationDraft,
})
