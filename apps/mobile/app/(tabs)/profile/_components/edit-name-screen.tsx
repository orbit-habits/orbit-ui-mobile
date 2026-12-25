import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { PersonalText } from '@/components/ui/personal-text'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { setNameRequestSchema } from '@orbit/shared/types/profile'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { PillButton } from '@/components/ui/pill-button'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'

interface EditNameScreenProps {
  open: boolean
  onClose: () => void
}

export function EditNameScreen({ open, onClose }: Readonly<EditNameScreenProps>) {
  const { t } = useTranslation()
  const { profile, patchProfile } = useProfile()

  const [name, setName] = useState(() => profile?.name ?? '')
  const [initialName, setInitialName] = useState(() => profile?.name ?? '')
  const [error, setError] = useState('')
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setName(profile?.name ?? '')
      setInitialName(profile?.name ?? '')
      setError('')
    }
  }

  // react-doctor-disable-next-line query-mutation-missing-invalidation -- Deliberate optimistic update: patchProfile() in onMutate writes the exact submitted name to the profile cache and rolls back on error; the server stores it verbatim, so no post-success refetch is needed. https://github.com/thomasluizon/orbit-ui-mobile/issues/243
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
    onMutate: (nextName) => {
      const previous = profile?.name
      patchProfile({ name: nextName })
      return { previous }
    },
    onSuccess: () => {
      onClose()
    },
    onError: (err, _nextName, context) => {
      if (context?.previous !== undefined) {
        patchProfile({ name: context.previous })
      }
      setError(getFriendlyErrorMessage(err, t, 'profile.editName.errorGeneric', 'generic'))
    },
  })

  const dismiss = useDismissGuard({ isDirty: name !== initialName, onDismiss: () => onClose() })
  const requestDismiss = () => { if (!mutation.isPending) dismiss.requestDismiss() }

  function handleNameChange(value: string) {
    setName(value)
    if (error) setError('')
  }

  function handleSave() {
    const parsed = setNameRequestSchema.safeParse({ name })
    if (!parsed.success) {
      setError(
        name.trim().length === 0
          ? t('profile.editName.required')
          : t('profile.editName.tooLong'),
      )
      return
    }
    mutation.mutate(parsed.data.name)
  }

  const word = name.trim() || t('profile.editName.title')
  return open ? (
    <>
      <FlowScreen label={t('profile.editName.title')} onDismiss={requestDismiss}>
        <SentenceScreen
          top={<TopBar onBack={requestDismiss} backLabel={t('common.back')} />}
          scene={PROFILE_SCENES.name}
          sentence={<Sentence>{t('profile.name.sentence')} <SentenceWord label={t('profile.editName.label')} active end="." onPress={() => undefined}>{word}</SentenceWord></Sentence>}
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
              <Input label={t('profile.editName.label')} hideLabel value={name} onChange={handleNameChange} autoComplete="name" autoFocus onSubmit={handleSave} />
              {profile?.email ? <PersonalText expanded selectable size="sm" weight={500} tone="fg2">{profile.email}</PersonalText> : null}
              {error ? <ErrorText>{error}</ErrorText> : null}
            </Desk>
          )}
        />
      </FlowScreen>
      <DiscardChangesSheet open={dismiss.showDiscardDialog} onKeepEditing={dismiss.cancelDismiss} onDiscard={dismiss.confirmDismiss} />
    </>
  ) : null
}
