import { useEffect, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import type { ApiKeyCreateRequest, ApiKeyCreateResponse } from '@orbit/shared/types'
import { getFriendlyErrorMessage, openApiKeyScopeOrStartStepUp, submitApiKeyCreation } from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import { API_KEY_EXPIRY_DEFAULT } from '@orbit/shared/validation'
import { API } from '@orbit/shared/api'
import { stepUpMessageResponseSchema } from '@orbit/shared/types/step-up'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { ApiKeyList } from '@/components/profile/api-key-list'
import { ApiKeyCreateFlow } from '@/components/profile/api-key-create-flow'
import { useApiKeyManagement } from '@/app/advanced-api-keys'
import { Caption, ErrorText } from '@/components/kit/words'
import { MomentScreen, PageScreen, Sky } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { FlowScreen } from '@/components/ui/flow-screen'
import { ActionRow } from '@/components/ui/action-row'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useOffline } from '@/hooks/use-offline'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { apiClient } from '@/lib/api-client'
import { beginStepUpChallenge, clearPendingApiKeyPermission, readPendingApiKeyPermission, rememberApiKeyCreationPermission, readApiKeyExpiryDraft, retainApiKeyExpiryDraft } from '@/lib/step-up-storage'
import { setPendingApiKeyRevoke } from '@/lib/pending-api-key-revoke'
import { useAuthStore } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'

interface ProfileApiKeysProps {
  profile: Profile | undefined
  unlocked: boolean
  top: ReactNode
  onBack: () => void
  onMcp: () => void
}

function useApiKeyStepUp(isReadOnly: boolean, expiresAt: string) {
  const { t } = useTranslation()
  const router = useRouter()
  const accountId = useAuthStore((state) => state.user?.userId ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function begin(revokeKeyId: string | null) {
    if (busy) return
    const startingAccountGeneration = getAccountGeneration()
    const ownsAccount = () => getAccountGeneration() === startingAccountGeneration
    setBusy(true)
    setError(null)
    try {
      await apiClient(
        API.apiKeys.requestCreationChallenge,
        { method: 'POST' },
        stepUpMessageResponseSchema,
      )
      if (!ownsAccount()) return
      await beginStepUpChallenge('keys', accountId)
      if (!ownsAccount()) return
      rememberApiKeyCreationPermission(isReadOnly)
      setPendingApiKeyRevoke(revokeKeyId === null || accountId === null ? null : { keyId: revokeKeyId, accountId })
      retainApiKeyExpiryDraft(expiresAt)
      router.push('/step-up?operation=keys')
      setBusy(false)
    } catch (caught: unknown) {
      if (!ownsAccount()) return
      setError(getFriendlyErrorMessage(caught, t, 'stepUp.requestError'))
      setBusy(false)
    }
  }

  return { busy, error, start: () => begin(null), startRevoke: (keyId: string) => begin(keyId) }
}

function createWays(canCreate: boolean, blocked: boolean, loading: boolean, open: (mode: 'simple' | 'scoped') => void, simple: string, scoped: string) {
  if (!canCreate) return undefined
  return (
    <ActionRow>
      <PillButton disabled={blocked} loading={loading} onPress={() => open('simple')}>{simple}</PillButton>
      <PillButton variant="ghost" disabled={blocked} onPress={() => open('scoped')}>{scoped}</PillButton>
    </ActionRow>
  )
}

function shownKeyCount(loaded: boolean, listed: number, known: number | undefined) {
  return loaded ? listed : known ?? 0
}

function ApiKeysLock({ title, top, stepUp, onBack }: Readonly<{ title: string; top: ReactNode; stepUp: ReturnType<typeof useApiKeyStepUp>; onBack: () => void }>) {
  const { t } = useTranslation()
  return (
    <FlowScreen presentation="route" label={title} onDismiss={onBack}>
      <MomentScreen
        bar={false}
        announce={stepUp.error ? 'alert' : undefined}
        top={top}
        scene={PROFILE_SCENES.keysLock}
        title={t('profile.keys.lockTitle')}
        line={stepUp.error ?? t('profile.apiKeys.stepUpBody')}
        ways={<PillButton loading={stepUp.busy} onPress={() => void stepUp.start()}>{t('profile.apiKeys.stepUpAction')}</PillButton>}
      />
    </FlowScreen>
  )
}

export function ProfileApiKeys({ profile, unlocked, top, onBack, onMcp }: Readonly<ProfileApiKeysProps>) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { isOnline } = useOffline()
  const [creationMode, setCreationMode] = useAccountScopedState<'simple' | 'scoped' | null>(null)
  const [creating, setCreating] = useAccountScopedState(false)
  const [expiresAt, setExpiresAt] = useAccountScopedState(readApiKeyExpiryDraft)
  const [isReadOnly, setIsReadOnly] = useAccountScopedState(readPendingApiKeyPermission)
  const [createdKey, setCreatedKey] = useAccountScopedState<ApiKeyCreateResponse | null>(null)
  const stepUp = useApiKeyStepUp(isReadOnly, expiresAt)

  useEffect(clearPendingApiKeyPermission, [])

  const management = useApiKeyManagement({
    hasProAccess: unlocked,
    isOnline,
    queryClient,
    onRevokeGrantRequired: stepUp.startRevoke,
    t,
  })

  async function createKey(
    request: ApiKeyCreateRequest,
    onCreateGrantRequired: () => Promise<void> = stepUp.start,
  ) {
    if (creating) return null
    return submitApiKeyCreation(request, {
      getAccountGeneration,
      setCreating,
      createKey: (request) => management.handleCreateKey(request, onCreateGrantRequired),
      retainExpiryDraft: retainApiKeyExpiryDraft,
    })
  }

  const revokingKey = management.apiKeys.find((apiKey) => apiKey.id === management.revokingKeyId)
  const count = shownKeyCount(unlocked && !management.apiKeysQuery.isLoading, management.apiKeys.length, profile?.activeApiKeyCount ?? undefined)
  const title = t('profile.keys.title', { count })
  const open = (mode: 'simple' | 'scoped') => openApiKeyScopeOrStartStepUp(
    management.createGrantAvailable,
    management.clearCreateKeyError,
    () => setCreationMode(mode),
    stepUp.start,
  )

  return (
    <>
      {unlocked ? (
        <PageScreen
          top={top}
          title={title}
          scene={PROFILE_SCENES.keys}
          talk
          dock={createWays(management.canCreateKey, creating || stepUp.busy, stepUp.busy, open, t('profile.apiKeys.create'), t('profile.apiKeys.createScoped'))}
        >
          <View testID="profile-api-keys" accessibilityState={{ busy: management.apiKeysQuery.isLoading }} style={{ gap: 24 }}>
            <ApiKeyList
              apiKeys={management.apiKeys}
              isLoading={management.apiKeysQuery.isLoading}
              loadError={management.apiKeysQuery.error}
              onRevoke={management.setRevokingKeyId}
              onRetry={() => void management.apiKeysQuery.refetch()}
            />
            <SettingsGroup>
              {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42. */}
              <ListRow textMode="label" title={t('profile.apiKeys.mcpTitle')} chevron={false} onClick={onMcp} />
            </SettingsGroup>
            {management.canCreateKey ? null : <Caption>{t('orbitMcp.maxKeysReached')}</Caption>}
            <Caption>{t('orbitMcp.apiKeysDescription')}</Caption>
            {management.createKeyError && !creationMode ? <ErrorText>{management.createKeyError}</ErrorText> : null}
            {management.revokeKeyError ? <ErrorText>{management.revokeKeyError}</ErrorText> : null}
            {stepUp.error ? <ErrorText>{stepUp.error}</ErrorText> : null}
            <Sky least={190} short={150} />
          </View>
        </PageScreen>
      ) : (
        <ApiKeysLock title={title} top={top} stepUp={stepUp} onBack={onBack} />
      )}
      {creationMode || createdKey ? (
        <ApiKeyCreateFlow
          scoped={creationMode === 'scoped'}
          busy={creating}
          error={management.createKeyError}
          isReadOnly={isReadOnly}
          onReadOnlyChange={setIsReadOnly}
          expiresAt={expiresAt}
          timeZone={profile?.timeZone}
          onExpiryChange={setExpiresAt}
          createdKey={createdKey}
          onCreate={(request, onCreateGrantRequired) => createKey({ ...request, isReadOnly }, onCreateGrantRequired)}
          onCreateGrantRequired={() => { setCreationMode(null); void stepUp.start() }}
          onCreated={(result) => { setCreationMode(null); setCreatedKey(result) }}
          onClose={() => { setCreationMode(null); setCreatedKey(null); setExpiresAt(API_KEY_EXPIRY_DEFAULT); retainApiKeyExpiryDraft(API_KEY_EXPIRY_DEFAULT) }}
        />
      ) : null}
      {revokingKey ? (
        <FlowScreen label={t('profile.apiKeys.revokeNamedQuestion', { name: revokingKey.name })} onDismiss={() => management.setRevokingKeyId(null)}>
          <MomentScreen
            top={<TopBar onBack={() => management.setRevokingKeyId(null)} backLabel={t('common.back')} />}
            scene={PROFILE_SCENES.keyOff}
            title={t('profile.apiKeys.revokeNamedQuestion', { name: revokingKey.name })}
            line={t('profile.apiKeys.revokeBody')}
            ways={(
              <>
                <PillButton variant="ink" onPress={() => management.setRevokingKeyId(null)}>{t('orbitMcp.cancel')}</PillButton>
                <PillButton variant="destructive" onPress={() => {
                  management.clearRevokeKeyError()
                  management.revokeKeyMutation.mutate(revokingKey.id)
                  management.setRevokingKeyId(null)
                }}>{t('orbitMcp.revoke')}</PillButton>
              </>
            )}
          />
        </FlowScreen>
      ) : null}
    </>
  )
}
