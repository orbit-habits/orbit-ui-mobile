import { useEffect, useRef } from 'react'
import type { TextInput } from 'react-native'
import { createUseGoalCreation } from '@orbit/shared/hooks'
import { useBackendFieldErrors } from '@/hooks/use-backend-field-errors'
import { useProfile } from '@/hooks/use-profile'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useAccountId } from '@/lib/account-scope'
import {
  forgetStoredGoalCreationDraft,
  loadStoredGoalCreationDraft,
  readStoredGoalCreationDraftSync,
  writeStoredGoalCreationDraft,
} from '@/lib/creation-draft-storage'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useCreateGoal } from '@/hooks/use-goals'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { useAuthStore } from '@/stores/auth-store'

function useGoalDraftAccountId(): string | null {
  const scoped = useAccountId()
  const authUserId = useAuthStore((state) => state.user?.userId ?? null)
  return scoped ?? authUserId
}

function useGoalDraftTimeZone(): string | null | undefined {
  return useProfile().profile?.timeZone
}

export const useGoalCreation = createUseGoalCreation<TextInput>({
  useState: useAccountScopedState,
  useRef,
  useEffect,
  useDismissGuard,
  useCreateGoal,
  useSubmitHold,
  useBackendFieldErrors,
  getAccountGeneration,
  useAccountId: useGoalDraftAccountId,
  useTimeZone: useGoalDraftTimeZone,
  readDraft: readStoredGoalCreationDraftSync,
  loadDraft: loadStoredGoalCreationDraft,
  writeDraft: writeStoredGoalCreationDraft,
  clearDraft: forgetStoredGoalCreationDraft,
})
