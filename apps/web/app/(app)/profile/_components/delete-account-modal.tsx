'use client'

import { useRef } from 'react'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import type { Profile } from '@orbit/shared/types/profile'
import { getFriendlyErrorMessage, markGuidedFlowCompleted } from '@orbit/shared/utils'
import { getDeleteAccountWarningKeys } from '@orbit/shared/utils/delete-account'
import { requestDeletion } from '@/lib/actions/auth'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { beginStepUpChallenge } from '@/lib/step-up-storage'
import { useOffline } from '@/hooks/use-offline'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { getHeldAccountId, useHeldAccountId } from '@/stores/auth-store'
import { DeleteAccountFlow } from './delete-account-flow'

interface DeleteAccountModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  profile: Profile | undefined
}

export function DeleteAccountModal({
  open,
  onOpenChange,
  profile,
}: Readonly<DeleteAccountModalProps>) {
  const t = useTranslations()
  const router = useRouter()
  const { isOnline } = useOffline()
  const accountId = useHeldAccountId()
  const [loading, setLoading] = useAccountScopedState(false)
  const requestPending = useRef(false)
  const [error, setError] = useAccountScopedState('')

  const warningKeys = getDeleteAccountWarningKeys(profile, new Date())
  const warningMessage = t(warningKeys.plan)
  const storeCancellationNotice = warningKeys.store ? t(warningKeys.store) : ''

  function handleOpenChange(value: boolean) {
    if (!value) {
      setLoading(false)
      setError('')
    }
    onOpenChange(value)
  }

  async function handleRequestDeletion() {
    if (loading || requestPending.current || !isOnline || accountId === null) return
    const intendedAccountId = getHeldAccountId()
    const accountGeneration = getAccountGeneration()
    requestPending.current = true
    setLoading(true)
    setError('')
    try {
      await requestDeletion(accountIntentWithOrigin(intendedAccountId))
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
        setError(t('errors.api.accountChanged'))
        setLoading(false)
        return
      }
      beginStepUpChallenge('delete', accountId)
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) return
      markGuidedFlowCompleted('delete_account')
      handleOpenChange(false)
      router.push('/step-up?operation=delete')
    } catch (caught: unknown) {
      if (getAccountGeneration() !== accountGeneration) return
      setError(
        getFriendlyErrorMessage(
          caught,
          t,
          'profile.deleteAccount.errorGeneric',
          'generic',
        ),
      )
      setLoading(false)
    } finally {
      requestPending.current = false
      if (getAccountGeneration() !== accountGeneration) setLoading(false)
    }
  }

  if (!open) return null
  return (
    <DeleteAccountFlow
      warnings={[t('profile.deleteAccount.warning'), [warningMessage, storeCancellationNotice].filter(Boolean).join(' '), t('profile.deleteAccount.warningDetail')]}
      offline={!isOnline}
      loading={loading}
      error={isOnline ? error : ''}
      canSend={accountId !== null}
      onClose={() => handleOpenChange(false)}
      onSend={() => void handleRequestDeletion()}
    />
  )
}
