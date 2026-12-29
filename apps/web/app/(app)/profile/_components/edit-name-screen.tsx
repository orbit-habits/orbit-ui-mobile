'use client'

import { PersonalText } from '@/components/ui/personal-text'
import { FlowScreen } from '@/components/ui/flow-screen'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { Desk } from '@/components/kit/desk'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MAX_PROFILE_NAME_LENGTH } from '@orbit/shared/validation'
import { createUseEditNameController } from '@orbit/shared/hooks'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { PillButton } from '@/components/ui/pill-button'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { updateName } from '@/lib/actions/profile'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { DraftBackLine } from '@/components/ui/draft-back-line'
import { isSignedOutFailure } from '@/lib/client-action'
import { useEditDraft } from '@/lib/edit-draft'
import { useHeldAccountId } from '@/stores/auth-store'
import { useEffect, useRef } from 'react'

const useEditNameController = createUseEditNameController({
  useEditState: useAccountScopedState,
  useDismissGuard,
})

interface EditNameScreenProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function EditNameScreen({ open, onOpenChange }: Readonly<EditNameScreenProps>) {
  const t = useTranslations()
  const { profile, patchProfile, invalidate } = useProfile()
  const accountId = useHeldAccountId()
  const forget = useRef(() => {})
  const controller = useEditNameController({
    open,
    profile,
    patchProfile,
    onClose: () => onOpenChange(false),
    t,
    onForget: () => forget.current(),
    isSignedOutFailure,
  })
  const kept = useEditDraft({
    accountId,
    flow: 'profile-name',
    entityId: open ? accountId : null,
    stored: open && profile ? { name: controller.initialName } : null,
    current: { name: controller.name },
    restore: (fields) => { if (fields.name !== undefined) controller.handleNameChange(fields.name) },
  })
  useEffect(() => { forget.current = kept.forget })

  const mutation = useAccountScopedMutation<void, Error, string, { previous: string | undefined }>({
    mutationFn: (nextName, intendedAccountId) => updateName({ name: nextName }, intendedAccountId),
    ...controller.mutationCallbacks,
    onSettled: () => {
      invalidate()
    },
  })

  const requestDismiss = () => controller.requestDismiss(mutation.isPending)
  const handleSave = () => controller.validateAndSave((nextName) => mutation.mutate(nextName))

  return open ? (
    <>
      <FlowScreen label={t('profile.editName.title')} onDismiss={requestDismiss}>
        <SentenceScreen
          top={<TopBar onBack={requestDismiss} backLabel={t('common.back')} />}
          scene={PROFILE_SCENES.name}
          sentence={<Sentence>{t('profile.name.sentence')} <SentenceWord label={t('profile.editName.label')} active end="." onPress={() => undefined}>{controller.word}</SentenceWord></Sentence>}
          desk={(
            <Desk
              note={t('profile.editName.label')}
              ways={(
                <>
                  <PillButton onClick={handleSave} disabled={mutation.isPending} loading={mutation.isPending}>{t('common.save')}</PillButton>
                  <PillButton variant="ghost" disabled={mutation.isPending} onClick={requestDismiss}>{t('common.cancel')}</PillButton>
                </>
              )}
            >
              {kept.restored ? <DraftBackLine onDiscard={() => { kept.discard(); controller.handleNameChange(controller.initialName) }} /> : null}
              <Input label={t('profile.editName.label')} hideLabel name="name" value={controller.name} onChange={controller.handleNameChange} autoComplete="name" autoCapitalize="words" enterKeyHint="done" maxLength={MAX_PROFILE_NAME_LENGTH} autoFocus error={controller.fieldError || undefined} focusRequest={controller.focusRequest} onSubmit={handleSave} />
              {profile?.email ? <PersonalText expanded translate="no" size="sm" tone="fg2">{profile.email}</PersonalText> : null}
              {controller.saveError ? <ErrorText>{controller.saveError}</ErrorText> : null}
            </Desk>
          )}
        />
      </FlowScreen>
      <DiscardChangesSheet open={controller.dismiss.showDiscardDialog} onKeepEditing={controller.dismiss.cancelDismiss} onDiscard={controller.dismiss.confirmDismiss} />
    </>
  ) : null
}
