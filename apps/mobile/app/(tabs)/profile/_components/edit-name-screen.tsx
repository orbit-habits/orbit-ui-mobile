import { DraftBackLine } from '@/components/ui/draft-back-line'
import { useAccountId } from '@/lib/account-scope'
import { useEditDraft } from '@/lib/edit-draft'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MAX_PROFILE_NAME_LENGTH } from '@orbit/shared/validation'
import { createUseEditNameController } from '@orbit/shared/hooks'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { PersonalText } from '@/components/ui/personal-text'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { PillButton } from '@/components/ui/pill-button'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'

const useEditNameController = createUseEditNameController({
  useEditState: useState,
  useDismissGuard,
})

interface EditNameScreenProps {
  open: boolean
  onClose: () => void
}

export function EditNameScreen({ open, onClose }: Readonly<EditNameScreenProps>) {
  const { t } = useTranslation()
  const { profile, patchProfile } = useProfile()
  const accountId = useAccountId()
  const forget = useRef(() => {})
  const controller = useEditNameController({
    open,
    profile,
    patchProfile,
    onClose,
    t,
    onForget: () => forget.current(),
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

  // react-doctor-disable-next-line query-mutation-missing-invalidation -- Deliberate optimistic update: patchProfile() in onMutate writes the exact submitted name to the profile cache and rolls back on error; the server stores it verbatim, so no post-success refetch is needed. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  const mutation = useAccountScopedMutation<unknown, Error, string, { previous: string | undefined }>({
    mutationFn: (nextName) =>
      performQueuedApiMutation({
        type: 'setName',
        scope: 'profile',
        endpoint: API.profile.name,
        method: 'PUT',
        payload: { name: nextName },
        dedupeKey: 'profile-name',
      }),
    ...controller.mutationCallbacks,
  })

  const requestDismiss = () => controller.requestDismiss(mutation.isPending)
  const handleSave = () => controller.validateAndSave((nextName) => mutation.mutate(nextName))

  return open ? (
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
                <PillButton onPress={handleSave} disabled={mutation.isPending} loading={mutation.isPending}>{t('common.save')}</PillButton>
                <PillButton variant="ghost" disabled={mutation.isPending} onPress={requestDismiss}>{t('common.cancel')}</PillButton>
              </>
            )}
          >
            {kept.restored ? <DraftBackLine onDiscard={() => { kept.discard(); controller.handleNameChange(controller.initialName) }} /> : null}
            <Input label={t('profile.editName.label')} hideLabel name="name" value={controller.name} onChange={controller.handleNameChange} autoComplete="name" autoCapitalize="words" enterKeyHint="done" maxLength={MAX_PROFILE_NAME_LENGTH} autoFocus error={controller.fieldError || undefined} focusRequest={controller.focusRequest} onSubmit={handleSave} />
            {profile?.email ? <PersonalText expanded selectable size="sm" weight={500} tone="fg2">{profile.email}</PersonalText> : null}
            {controller.saveError ? <ErrorText>{controller.saveError}</ErrorText> : null}
          </Desk>
        )}
      />
      {/* WHY: iOS presents no Modal beside a Modal that is open, so the question lives inside the window of the flow. https://reactnative.dev/docs/modal */}
      <DiscardChangesSheet open={controller.dismiss.showDiscardDialog} onKeepEditing={controller.dismiss.cancelDismiss} onDiscard={controller.dismiss.confirmDismiss} />
    </FlowScreen>
  ) : null
}
