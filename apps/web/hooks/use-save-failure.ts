'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { useAppToast } from '@/hooks/use-app-toast'

/** Says why a setting went back to its old value after a refused write. */
export function useSaveFailure(): (error: unknown) => void {
  const t = useTranslations()
  const { showError } = useAppToast()
  return useCallback((error: unknown) => {
    showError(getFriendlyErrorMessage(error, t, 'profile.analytics.saveError'))
  }, [showError, t])
}
