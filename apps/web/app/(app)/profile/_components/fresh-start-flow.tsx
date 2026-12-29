'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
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
  step: 'info' | 'confirm'
  deletedItems: string[]
  preservedItems: string[]
  confirmText: string
  onConfirmTextChange: (value: string) => void
  loading: boolean
  error: string
  offline: boolean
  onContinue: () => void
  onBack: () => void
  onClose: () => void
  onReset: () => void
}

function ignoreDismiss() {}

/** Start over: what goes and what stays, then the typed confirmation on the desk. */
export function FreshStartFlow(props: Readonly<FreshStartFlowProps>) {
  const t = useTranslations()
  const [focusRequest, setFocusRequest] = useState(0)
  const [wrongWord, setWrongWord] = useState(false)
  const confirming = props.step === 'confirm'
  useProfileFlowTracking('fresh_start', props.step, 2)
  const submit = () => {
    const action = freshStartSubmitAction({ confirmText: props.confirmText, blocked: props.offline || props.loading })
    if (action === 'refocus') { setWrongWord(true); setFocusRequest((request) => request + 1) }
    else if (action === 'reset') props.onReset()
  }
  const back = confirming ? props.onBack : props.onClose
  const top = <TopBar onBack={props.loading ? undefined : back} backLabel={t('common.back')} />
  return (
    <FlowScreen label={t('profile.settingsRows.startOver')} onDismiss={props.loading ? ignoreDismiss : back}>
      {confirming ? (
        <SentenceScreen
          top={top}
          scene={PROFILE_SCENES.freshSure}
          title={t('profile.freshStart.confirmHeading')}
          sentence={<div className="k-body"><Lead>{t('profile.freshStart.description')}</Lead></div>}
          desk={(
            <Desk
              note={t('profile.freshStart.confirmInstruction')}
              ways={(
                <>
                  <PillButton variant="destructive" loading={props.loading} focusableWhenLoading onClick={submit}>{t('profile.freshStart.deleteData')}</PillButton>
                  <PillButton variant="ghost" disabled={props.loading} onClick={props.onClose}>{t('common.cancel')}</PillButton>
                </>
              )}
            >
              <Input label={t('profile.freshStart.confirmInstruction')} hideLabel mono value={props.confirmText} onChange={(value) => { setWrongWord(false); props.onConfirmTextChange(value) }} placeholder={t('profile.freshStart.confirmPlaceholder')} autoComplete="off" enterKeyHint="done" autoFocus disabled={props.offline} error={wrongWord ? t('profile.freshStart.confirmInstruction') : undefined} focusRequest={focusRequest} onSubmit={submit} />
              {props.offline ? <p role="status" className="k-cap">{t('profile.freshStart.offlineReason')}</p> : null}
              {props.error ? <ErrorText>{props.error}</ErrorText> : null}
            </Desk>
          )}
        />
      ) : (
        <MomentScreen top={top} scene={PROFILE_SCENES.fresh} title={t('profile.freshStart.question')} ways={<PillButton variant="ink" onClick={props.onContinue}>{t('profile.freshStart.reviewDeletion')}</PillButton>}>
          <FreshStartLists deletedItems={props.deletedItems} preservedItems={props.preservedItems} />
        </MomentScreen>
      )}
    </FlowScreen>
  )
}

/** The fresh start is done: the clean page, on the full orange paper. */
export function FreshStartDone({ onOpenToday, onClose }: Readonly<{ onOpenToday: () => void; onClose: () => void }>) {
  const t = useTranslations()
  useProfileFlowTracking('fresh_start', 'done', 2)
  return (
    <FlowScreen label={t('profile.settingsRows.startOver')} onDismiss={onClose}>
      <MomentScreen paper="moment" scene={PROFILE_SCENES.freshDone} title={t('profile.fresh.doneTitle')} line={t('result.account.freshStart')} ways={<PillButton onClick={onOpenToday}>{t('result.account.openToday')}</PillButton>} />
    </FlowScreen>
  )
}
