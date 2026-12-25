import { useTranslation } from 'react-i18next'
import { View } from 'react-native'
import { API } from '@orbit/shared/api'
import { Caption } from '@/components/kit/words'
import { ActionRow } from '@/components/ui/action-row'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { Text } from '@/components/ui/text'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { useSaveFailure } from '@/hooks/use-save-failure'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'

/** The product e-mail row: it reflects and optimistically changes the consent through the offline queue, and rolls back on an error. It never needs Pro. */
export function MarketingConsentSection() {
  const { t } = useTranslation()
  const { profile, patchProfile, invalidate } = useProfile()
  const reportSaveFailure = useSaveFailure()
  const enabled = profile?.marketingEmailConsent === true

  const mutation = useAccountScopedMutation({
    mutationFn: (next: boolean) =>
      performQueuedApiMutation({
        type: 'setMarketingConsent',
        scope: 'profile',
        endpoint: API.profile.marketingConsent,
        method: 'PUT',
        payload: { enabled: next },
        dedupeKey: 'profile-marketing-consent',
      }),
    onMutate: (next) => {
      const previous = profile?.marketingEmailConsent ?? null
      patchProfile({ marketingEmailConsent: next })
      return { previous }
    },
    onError: (
      error: unknown,
      _next: boolean,
      context: { previous?: boolean | null } | undefined,
    ) => {
      reportSaveFailure(error)
      patchProfile({ marketingEmailConsent: context?.previous ?? null })
    },
    onSettled: () => {
      invalidate()
    },
  })
  if (profile?.marketingEmailConsent == null) {
    return (
      <View style={{ gap: 4, paddingVertical: 8 }}>
        <Text role="row" fit="prose" tone="fg1">{t('profile.marketingEmails.question')}</Text>
        <Caption>{t('profile.marketingEmails.questionDescription')}</Caption>
        <View pointerEvents={mutation.isPending ? 'none' : 'auto'}>
          <ActionRow>
            <PillButton size="sm" variant="ghost" disabled={mutation.isPending} onPress={() => mutation.mutate(false)}>{t('profile.marketingEmails.decline')}</PillButton>
            {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil emailYes controls this label under D42. */}
            <PillButton size="sm" variant="secondary" disabled={mutation.isPending} onPress={() => mutation.mutate(true)}>{t('profile.marketingEmails.accept')}</PillButton>
          </ActionRow>
        </View>
      </View>
    )
  }
  // eslint-disable-next-line local/max-button-words -- Orbit Perfil draws the marketing-consent switch label.
  return <ListRow textMode="label" title={t('profile.marketingEmails.title')} description={t('profile.marketingEmails.questionDescription')} chevron={false} toggle={{ checked: enabled, pending: mutation.isPending, onChange: mutation.mutate }} />
}
