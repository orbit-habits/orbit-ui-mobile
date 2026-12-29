import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { freshStartSubmitAction } from '@orbit/shared/utils'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText, Lead } from '@/components/kit/words'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { FreshStartLists } from './fresh-start-lists'

interface FreshStartFlowProps {
  outcome: 'done' | 'queued' | null
  step: 'info' | 'confirm'
  deletedItems: string[]
  preservedItems: string[]
  confirmText: string
  onConfirmTextChange: (value: string) => void
  loading: boolean
  error: string
  onContinue: () => void
  onBack: () => void
  onClose: () => void
  onReset: () => void
  onOpenToday: () => void
}

function ignoreDismiss() {}

/** Start over: what goes and what stays, then the typed confirmation on the desk, then the clean page. A queued reset says it waits for the connection. */
export function FreshStartGuided(props: Readonly<FreshStartFlowProps>) {
  const { t } = useTranslation()
  const [focusRequest, setFocusRequest] = useState(0)
  const [wrongWord, setWrongWord] = useState(false)
  const confirming = props.step === 'confirm'
  useProfileFlowTracking('fresh_start', props.outcome ? 'done' : props.step, 2)
  const submit = () => {
    const action = freshStartSubmitAction({ confirmText: props.confirmText, blocked: props.loading })
    if (action === 'refocus') { setWrongWord(true); setFocusRequest((request) => request + 1) }
    else if (action === 'reset') props.onReset()
  }
  const back = confirming ? props.onBack : props.onClose
  const dismiss = props.loading ? ignoreDismiss : back
  const top = <TopBar onBack={props.loading ? undefined : back} backLabel={t('common.back')} />
  let page
  if (props.outcome) {
    page = <MomentScreen paper="moment" scene={PROFILE_SCENES.freshDone} title={t('profile.fresh.doneTitle')} line={t(props.outcome === 'queued' ? 'result.account.freshStartQueued' : 'result.account.freshStart')} ways={<PillButton onPress={props.onOpenToday}>{t('result.account.openToday')}</PillButton>} />
  } else if (confirming) {
    page = (
      <SentenceScreen
        top={top}
        scene={PROFILE_SCENES.freshSure}
        title={t('profile.freshStart.confirmHeading')}
        sentence={<Lead>{t('profile.freshStart.description')}</Lead>}
        desk={(
          <Desk
            note={t('profile.freshStart.confirmInstruction')}
            ways={(
              <>
                <PillButton variant="destructive" loading={props.loading} onPress={submit}>{t('profile.freshStart.deleteData')}</PillButton>
                <PillButton variant="ghost" disabled={props.loading} onPress={props.onClose}>{t('common.cancel')}</PillButton>
              </>
            )}
          >
            <Input label={t('profile.freshStart.confirmInstruction')} hideLabel mono value={props.confirmText} onChange={(value) => { setWrongWord(false); props.onConfirmTextChange(value) }} placeholder={t('profile.freshStart.confirmPlaceholder')} autoComplete="off" enterKeyHint="done" autoFocus error={wrongWord ? t('profile.freshStart.confirmInstruction') : undefined} focusRequest={focusRequest} onSubmit={submit} />
            {props.error ? <ErrorText>{props.error}</ErrorText> : null}
          </Desk>
        )}
      />
    )
  } else {
    page = (
      <MomentScreen top={top} scene={PROFILE_SCENES.fresh} title={t('profile.freshStart.question')} ways={<PillButton variant="ink" onPress={props.onContinue}>{t('profile.freshStart.reviewDeletion')}</PillButton>}>
        <FreshStartLists deletedItems={props.deletedItems} preservedItems={props.preservedItems} />
      </MomentScreen>
    )
  }
  return <FlowScreen label={t('profile.settingsRows.startOver')} onDismiss={props.outcome ? props.onClose : dismiss}>{page}</FlowScreen>
}
