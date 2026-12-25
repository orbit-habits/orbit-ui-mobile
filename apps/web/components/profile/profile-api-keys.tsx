'use client'

import { useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import type { ApiKeyCreateRequest, ApiKeyCreateResponse } from '@orbit/shared/types'
import { getFriendlyErrorMessage, openApiKeyScopeOrStartStepUp, submitApiKeyCreation } from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import { API_KEY_EXPIRY_DEFAULT } from '@orbit/shared/validation'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { ApiKeyList } from '@/components/profile/api-key-list'
import { ApiKeyCreateFlow } from '@/components/profile/api-key-create-flow'
import { Caption, ErrorText } from '@/components/kit/words'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { FlowScreen } from '@/components/ui/flow-screen'
import { ActionRow } from '@/components/ui/action-row'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { SettingsGroup } from '@/components/ui/settings-group'
import { requestApiKeyCreationChallenge } from '@/lib/actions/api-keys'
import { useApiKeyManagement } from '@/hooks/use-api-key-management'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { beginStepUpChallenge, clearPendingApiKeyPermission, readPendingApiKeyPermission, rememberApiKeyCreationPermission, readApiKeyExpiryDraft, retainApiKeyExpiryDraft } from '@/lib/step-up-storage'
import { setPendingApiKeyRevoke } from '@/lib/pending-api-key-revoke'
import { getHeldAccountId, useHeldAccountId } from '@/stores/auth-store'

interface ProfileApiKeysProps {
  profile: Profile | undefined
  unlocked: boolean
  top: ReactNode
  onBack: () => void
  onMcp: () => void
}

function useApiKeyStepUp(isReadOnly: boolean, expiresAt: string) {
  const router = useRouter()
  const t = useTranslations()
  const accountId = useHeldAccountId()
  const [busy, setBusy] = useAccountScopedState(false)
  const [error, setError] = useAccountScopedState<string | null>(null)

  async function begin(revokeKeyId: string | null) {
    if (busy || accountId === null) return
    const intendedAccountId = getHeldAccountId()
    const accountGeneration = getAccountGeneration()

    setBusy(true)
    setError(null)
    try {
      await requestApiKeyCreationChallenge(intendedAccountId)
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
        setError(t('errors.api.accountChanged'))
        setBusy(false)
        return
      }
      beginStepUpChallenge('keys', accountId)
      rememberApiKeyCreationPermission(isReadOnly)
      setPendingApiKeyRevoke(revokeKeyId === null ? null : { keyId: revokeKeyId, accountId })
      retainApiKeyExpiryDraft(expiresAt)
      router.push('/step-up?operation=keys')
    } catch (error) {
      setError(getFriendlyErrorMessage(error, t, 'stepUp.requestError'))

      setBusy(false)
    }
  }

  return { busy, error, start: () => begin(null), startRevoke: (keyId: string) => begin(keyId), accountReady: accountId !== null }
}

function createWays(canCreate: boolean, blocked: boolean, loading: boolean, open: (mode: 'simple' | 'scoped') => void, simple: string, scoped: string) {
  if (!canCreate) return undefined
  return (
    <ActionRow>
      <PillButton disabled={blocked} loading={loading} onClick={() => open('simple')}>{simple}</PillButton>
      <PillButton variant="ghost" disabled={blocked} onClick={() => open('scoped')}>{scoped}</PillButton>
    </ActionRow>
  )
}

function ApiKeysLock({ title, top, stepUp, onBack }: Readonly<{ title: string; top: ReactNode; stepUp: ReturnType<typeof useApiKeyStepUp>; onBack: () => void }>) {
  const t = useTranslations()
  return (
    <FlowScreen label={title} onDismiss={onBack}>
      <MomentScreen
        announce={stepUp.error ? 'alert' : undefined}
        top={top}
        scene={PROFILE_SCENES.keysLock}
        title={t('profile.keys.lockTitle')}
        line={stepUp.error ?? t('profile.apiKeys.stepUpBody')}
        // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
        ways={<PillButton disabled={!stepUp.accountReady} loading={stepUp.busy} onClick={() => void stepUp.start()}>{t('profile.apiKeys.stepUpAction')}</PillButton>}
      />
    </FlowScreen>
  )
}

export function ProfileApiKeys({ profile, unlocked, top, onBack, onMcp }: Readonly<ProfileApiKeysProps>) {
  const t = useTranslations()
  const queryClient = useQueryClient()
  const [creationMode, setCreationMode] = useAccountScopedState<'simple' | 'scoped' | null>(null)
  const [creating, setCreating] = useAccountScopedState(false)
  const [expiresAt, setExpiresAt] = useAccountScopedState(readApiKeyExpiryDraft)
  const [isReadOnly, setIsReadOnly] = useAccountScopedState(readPendingApiKeyPermission)
  const [createdKey, setCreatedKey] = useAccountScopedState<ApiKeyCreateResponse | null>(null)
  const stepUp = useApiKeyStepUp(isReadOnly, expiresAt)

  useEffect(clearPendingApiKeyPermission, [])

  const management = useApiKeyManagement({
    hasProAccess: unlocked,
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
  const count = unlocked && !management.apiKeysQuery.isLoading ? management.apiKeys.length : profile?.activeApiKeyCount ?? 0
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
          <section data-testid="profile-api-keys" aria-busy={management.apiKeysQuery.isLoading} className="flex flex-col" style={{ gap: 24 }}>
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
            <div data-scene="sky" aria-hidden="true" className="k-sky" style={{ height: 190 }} />
          </section>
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
                <PillButton variant="ink" onClick={() => management.setRevokingKeyId(null)}>{t('orbitMcp.cancel')}</PillButton>
                <PillButton variant="destructive" onClick={() => {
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
