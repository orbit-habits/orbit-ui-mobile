'use client'

import { useTranslations } from 'next-intl'
import { ActionRow } from '@/components/ui/action-row'
import { Caption } from '@/components/kit/words'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { useProfile } from '@/hooks/use-profile'
import { updateMarketingConsent } from '@/lib/actions/profile'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useSaveFailure } from '@/hooks/use-save-failure'

/** The product e-mail row: it reflects and optimistically changes the consent, and rolls back on an error. It never needs Pro. */
export function MarketingConsentSection() {
  const t = useTranslations()
  const { profile, patchProfile } = useProfile()
  const reportSaveFailure = useSaveFailure()
  const enabled = profile?.marketingEmailConsent === true

  // react-doctor-disable-next-line query-mutation-missing-invalidation -- optimistic cache update via patchProfile (setQueryData) + onError rollback keeps the profile cache in sync; no dependent query to refetch https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  const mutation = useAccountScopedMutation({
    mutationFn: (next: boolean, intendedAccountId) =>
      updateMarketingConsent({ enabled: next }, intendedAccountId),
    onMutate: (next) => {
      const previous = profile?.marketingEmailConsent ?? null
      patchProfile({ marketingEmailConsent: next })
      return { previous }
    },
    onError: (error, _next, context) => {
      reportSaveFailure(error)
      patchProfile({ marketingEmailConsent: context?.previous ?? null })
    },
  })
  if (profile?.marketingEmailConsent == null) {
    return (
      <div className="flex flex-col" style={{ gap: 4, paddingBlock: 8 }}>
        <p className="m-0 font-sans text-[16px] font-medium leading-[1.4] text-[var(--fg-1)]">{t('profile.marketingEmails.question')}</p>
        <Caption>{t('profile.marketingEmails.questionDescription')}</Caption>
        <fieldset disabled={mutation.isPending} className="m-0 min-w-0 border-0 p-0">
          <ActionRow>
            <PillButton size="sm" variant="ghost" onClick={() => mutation.mutate(false)}>{t('profile.marketingEmails.decline')}</PillButton>
            {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil emailYes controls this label under D42. */}
            <PillButton size="sm" variant="secondary" onClick={() => mutation.mutate(true)}>{t('profile.marketingEmails.accept')}</PillButton>
          </ActionRow>
        </fieldset>
      </div>
    )
  }
  return (
    /* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil emailOn controls this label under D42. */
    <ListRow textMode="label" title={t('profile.marketingEmails.title')} description={t('profile.marketingEmails.questionDescription')} chevron={false} toggle={{ checked: enabled, pending: mutation.isPending, onChange: (checked) => mutation.mutate(checked) }} />
  )
}
