import { useTranslation } from 'react-i18next'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import { FlowScreen } from '@/components/ui/flow-screen'
import { PillButton } from '@/components/ui/pill-button'

interface DeleteAccountFlowProps {
  warnings: [string, string, string]
  offline: boolean
  loading: boolean
  error: string
  canSend: boolean
  onClose: () => void
  onSend: () => void
}

function ignoreDismiss() {}

/** Delete the account: the warning for the plan of the person, then the way to the code. */
export function DeleteAccountFlow({ warnings, offline, loading, error, canSend, onClose, onSend }: Readonly<DeleteAccountFlowProps>) {
  const { t } = useTranslation()
  useProfileFlowTracking('delete_account', 'warning', 3)
  return (
    <FlowScreen label={t('profile.settingsRows.deleteAccount')} onDismiss={loading ? ignoreDismiss : onClose}>
      <MomentScreen
        top={<TopBar onBack={loading ? undefined : onClose} backLabel={t('common.back')} />}
        scene={PROFILE_SCENES.bye}
        title={t('profile.deleteAccount.headingAreYouSure')}
        line={offline ? t('profile.deleteAccount.offlineDescription') : warnings.filter(Boolean).join(' ')}
        ways={(
          <>
            <PillButton variant="ink" disabled={loading} onPress={onClose}>{t('common.cancel')}</PillButton>
            <PillButton variant="destructive" disabled={offline || !canSend} loading={loading} onPress={onSend}>{t('profile.deleteAccount.sendCode')}</PillButton>
          </>
        )}
      >
        {error ? <ErrorText>{error}</ErrorText> : null}
      </MomentScreen>
    </FlowScreen>
  )
}
