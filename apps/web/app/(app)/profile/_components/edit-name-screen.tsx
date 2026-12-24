'use client'

import { PersonalText } from '@/components/ui/personal-text'
import { FlowScreen } from '@/components/ui/flow-screen'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { Desk } from '@/components/kit/desk'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'

import { useTranslations } from 'next-intl'
import { setNameRequestSchema } from '@orbit/shared/types/profile'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { Input } from '@/components/ui/input'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { PillButton } from '@/components/ui/pill-button'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { updateName } from '@/lib/actions/profile'
import { useAccountScopedState } from '@/hooks/use-session-reset'

interface EditNameScreenProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function EditNameScreen({ open, onOpenChange }: Readonly<EditNameScreenProps>) {
  const t = useTranslations()
  const { profile, patchProfile, invalidate } = useProfile()

  const [name, setName] = useAccountScopedState(() => profile?.name ?? '')
  const [initialName, setInitialName] = useAccountScopedState(() => profile?.name ?? '')
  const [error, setError] = useAccountScopedState('')
  const [prevOpen, setPrevOpen] = useAccountScopedState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setName(profile?.name ?? '')
      setInitialName(profile?.name ?? '')
      setError('')
    }
  }

  const mutation = useAccountScopedMutation<void, Error, string, { previous: string | undefined }>({
    mutationFn: (nextName, intendedAccountId) => updateName({ name: nextName }, intendedAccountId),
    onMutate: (nextName) => {
      const previous = profile?.name
      patchProfile({ name: nextName })
      return { previous }
    },
    onSuccess: () => {
      onOpenChange(false)
    },
    onError: (err, _nextName, context) => {
      if (context?.previous !== undefined) {
        patchProfile({ name: context.previous })
      }
      setError(getFriendlyErrorMessage(err, t, 'profile.editName.errorGeneric', 'generic'))
    },
    onSettled: () => {
      invalidate()
    },
  })

  const dismiss = useDismissGuard({ isDirty: name !== initialName, onDismiss: () => onOpenChange(false) })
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
                  <PillButton onClick={handleSave} disabled={mutation.isPending} loading={mutation.isPending}>{t('common.save')}</PillButton>
                  <PillButton variant="ghost" disabled={mutation.isPending} onClick={requestDismiss}>{t('common.cancel')}</PillButton>
                </>
              )}
            >
              <Input label={t('profile.editName.label')} hideLabel value={name} onChange={handleNameChange} autoComplete="name" autoFocus onSubmit={handleSave} />
              {profile?.email ? <PersonalText expanded translate="no" size="sm" tone="fg2">{profile.email}</PersonalText> : null}
              {error ? <ErrorText>{error}</ErrorText> : null}
            </Desk>
          )}
        />
      </FlowScreen>
      <DiscardChangesSheet open={dismiss.showDiscardDialog} onKeepEditing={dismiss.cancelDismiss} onDiscard={dismiss.confirmDismiss} />
    </>
  ) : null
}
