import { SPACING } from '@orbit/shared/theme'
import { PersonalText } from '@/components/ui/personal-text'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { setNameRequestSchema } from '@orbit/shared/types/profile'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { ActionRow } from '@/components/ui/action-row'
import { AppTextInput } from '@/components/ui/app-text-input'
import { PillButton } from '@/components/ui/pill-button'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'

interface EditNameSheetProps {
  open: boolean
  onClose: () => void
  guided?: boolean
}

export function EditNameSheet({ open, onClose, guided = false }: Readonly<EditNameSheetProps>) {
  const { t } = useTranslation()
  const { profile, patchProfile } = useProfile()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)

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

  const { sheetRef, closeSheet } = useSheetHost()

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
      closeSheet(onClose)
    },
    onError: (err, _nextName, context) => {
      if (context?.previous !== undefined) {
        patchProfile({ name: context.previous })
      }
      setError(getFriendlyErrorMessage(err, t, 'profile.editName.errorGeneric', 'generic'))
    },
  })

  const dismiss = useDismissGuard({ isDirty: name !== initialName, onDismiss: () => closeSheet(onClose) })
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

  return (
    open ? (<><Sheet
      ref={sheetRef}
      open
      onClose={!mutation.isPending && dismiss.canDismiss ? onClose: undefined}
      onAttemptDismiss={requestDismiss}
      title={t(guided ? 'profile.editName.label' : 'profile.editName.title')}
      actions={(
        <ActionRow>
          <PillButton size="sm" variant="ghost" disabled={mutation.isPending} onClick={requestDismiss}>{t('common.cancel')}</PillButton>
          <PillButton size="sm" onClick={handleSave} disabled={mutation.isPending} loading={mutation.isPending}>
            {t('common.save')}
          </PillButton>
        </ActionRow>
      )}
    >
      <View style={styles.body}>
        {guided ? null : (
          <Text style={[styles.label, { color: tokens.fg2 }]}>
            {t('profile.editName.label')}
          </Text>
        )}
        <AppTextInput
          value={name}
          onChangeText={handleNameChange}
          autoComplete="name"
          autoFocus
          returnKeyType="done"
          onSubmitEditing={handleSave}
          accessibilityLabel={t('profile.editName.label')}
          testID="edit-name-input"
        />
        {profile?.email ? <PersonalText expanded selectable size="sm" weight={500} tone="fg2">{profile.email}</PersonalText> : null}
        {error ? (
          <Text
            accessibilityRole="alert"
            testID="edit-name-error"
            style={[styles.error, { color: tokens.statusBadText }]}
          >
            {error}
          </Text>
        ) : null}
      </View>
    </Sheet>
    <DiscardChangesSheet open={dismiss.showDiscardDialog} onKeepEditing={dismiss.cancelDismiss} onDiscard={dismiss.confirmDismiss} />
    </>) : null
  )
}

const styles = StyleSheet.create({
  body: {
    paddingTop: SPACING.s8,
    gap: 16,
  },
  label: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
  },
  error: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 19.6,
  },
})
