'use client'

import * as Menu from '@/components/ui/dropdown-menu'
import { IconButton } from '@/components/ui/icon-button'


import { ActionRow } from '@/components/ui/action-row'

import { useEffect, useId, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import type { ApiKeyCreateRequest, ApiKeyCreateResponse } from '@orbit/shared/types'
import { getFriendlyErrorMessage, openApiKeyScopeOrStartStepUp, submitApiKeyCreation } from '@orbit/shared/utils'
import type { Profile } from '@orbit/shared/types/profile'
import { API_KEY_EXPIRY_DEFAULT, apiKeyFormSchema, getApiKeyNameError, validateApiKeyExpiry } from '@orbit/shared/validation'
import { getMcpEndpointUrl } from '@orbit/shared/utils/advanced-settings'
import { McpCodeClient } from '@/components/profile/mcp-code-client'
import { ApiKeyList } from '@/components/profile/api-key-list'
import { ApiKeyCreateFlow, ApiKeyReveal, ApiKeyScopeList } from '@/components/profile/api-key-create-flow'
import { requestApiKeyCreationChallenge } from '@/lib/actions/api-keys'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { Input } from '@/components/ui/input'
import { Key, Plus } from '@/components/ui/icons'
import { ListRow } from '@/components/ui/list-row'
import { PillButton } from '@/components/ui/pill-button'
import { ProBadge } from '@/components/ui/pro-badge'
import { RowList } from '@/components/ui/row-list'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { StepUp } from '@/components/ui/step-up'
import { Switch } from '@/components/ui/switch'
import { useApiKeyManagement } from '@/hooks/use-api-key-management'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { beginStepUpChallenge, clearPendingApiKeyPermission, readPendingApiKeyPermission, rememberApiKeyCreationPermission, readApiKeyExpiryDraft, retainApiKeyExpiryDraft } from '@/lib/step-up-storage'
import { setPendingApiKeyRevoke } from '@/lib/pending-api-key-revoke'
import { accountEventApiBase } from '@/lib/account-event-api-base'
import { getHeldAccountId, useHeldAccountId } from '@/stores/auth-store'

interface ProfileApiKeysProps {
  profile: Profile | undefined
  unlocked: boolean
  guided?: boolean
}

interface CreateKeySheetProps {
  scoped: boolean
  busy: boolean
  error: string | null
  onClose: () => void
  expiresAt: string
  onExpiryChange: (value: string) => void
  onCreate: (
    request: ApiKeyCreateRequest,
    onCreateGrantRequired: () => Promise<void>,
  ) => Promise<ApiKeyCreateResponse | null>
  onCreateGrantRequired: () => void
  onCreated: (createdKey: ApiKeyCreateResponse) => void
}

function CreateKeySheet({
  scoped,
  busy,
  error,
  onClose,
  onCreate,
  onCreateGrantRequired,
  expiresAt,
  onExpiryChange,
  onCreated,
}: Readonly<CreateKeySheetProps>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const [scopes, setScopes] = useAccountScopedState<string[]>([])
  const [name, setName] = useAccountScopedState('')
  const [nameFocusRequest, setNameFocusRequest] = useAccountScopedState(0)
  const [expiryFocusRequest, setExpiryFocusRequest] = useAccountScopedState(0)
  const [expiryExpanded, setExpiryExpanded] = useAccountScopedState<boolean | null>(null)
  const showExpiry = expiryExpanded ?? expiresAt !== ''
  const expiryRegionId = useId()
  const expiryError = expiryFocusRequest > 0 && !validateApiKeyExpiry(expiresAt).valid
  const nameError = nameFocusRequest > 0 ? getApiKeyNameError(name) : null
  const dismissGuard = useDismissGuard({
    isDirty: name !== '' || scopes.length > 0 || expiresAt !== '',
    onDismiss: () => closeSheet(onClose),
  })
  async function submit() {
    if (busy) return
    const form = apiKeyFormSchema.safeParse({ name, expiresAt })
    if (!form.success) {
      if (getApiKeyNameError(name)) setNameFocusRequest((request) => request + 1)
      else {
        setExpiryExpanded(true)
        setExpiryFocusRequest((request) => request + 1)
      }
      return
    }
    if (scoped && scopes.length === 0) return
    const result = await onCreate(
      { name: form.data.name, ...(scoped ? { scopes } : {}), expiresAtUtc: form.data.expiresAt },
      () => Promise.resolve(closeSheet(onCreateGrantRequired)),
    )
    if (result) closeSheet(() => onCreated(result))
  }

  return (
    <>
      <Sheet
        ref={sheetRef}
        title={t(scoped ? 'profile.apiKeys.scopeTitle' : 'profile.apiKeys.create')}
        onClose={!busy && dismissGuard.canDismiss ? onClose : undefined}
        onAttemptDismiss={busy ? undefined : dismissGuard.requestDismiss}
        actions={(
          <ActionRow>
            <PillButton size="sm" variant="ghost" disabled={busy} onClick={dismissGuard.requestDismiss}>{t('common.cancel')}</PillButton>
            <PillButton size="sm" disabled={scoped && scopes.length === 0} loading={busy} onClick={() => void submit()}>{t('profile.apiKeys.scopeAction')}</PillButton>
          </ActionRow>
        )}
      >
        <div data-api-key-questions className="flex min-w-0 flex-col" style={{ gap: 16 }}>
          <Input
            label={t('orbitMcp.keyName')}
            placeholder={t('orbitMcp.keyNamePlaceholder')}
            name="api-key-name"
            autoComplete="off"
            required
            value={name}
            onChange={setName}
            error={nameError ? t(nameError) : undefined}
            disabled={busy}
            autoFocus
            focusRequest={nameFocusRequest}
            onSubmit={() => void submit()}
          />
          <div data-api-key-expiry-group className="flex min-w-0 flex-col" style={{ gap: 8 }}>
            <div><ListRow wrapTitle placement="field" title={t('profile.apiKeys.setExpiry')} expanded={showExpiry} controls={expiryRegionId} disabled={busy} onClick={() => setExpiryExpanded(!showExpiry)} /></div>
            <div id={expiryRegionId} hidden={!showExpiry}>{showExpiry ? <Input
              label={t('orbitMcp.expiresAtLabel')}
              name="api-key-expiry"
              value={expiresAt}
              onChange={onExpiryChange}
              placeholder={t('common.never')}
              hint={t('orbitMcp.expiryFormatExample')}
              error={expiryError ? t('orbitMcp.invalidExpiry') : undefined}
              focusRequest={expiryFocusRequest}
              autoComplete="off"
              mono
              disabled={busy}
              onSubmit={() => void submit()}
            /> : null}</div>
          </div>
          {scoped ? <ApiKeyScopeList showQuestion scopes={scopes} onChange={setScopes} disabled={busy} /> : null}
          {error ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{error}</p> : null}
        </div>
      </Sheet>
      <DiscardChangesSheet
        open={dismissGuard.showDiscardDialog}
        onKeepEditing={dismissGuard.cancelDismiss}
        onDiscard={dismissGuard.confirmDismiss}
      />
    </>
  )
}

interface RevealSheetProps {
  createdKey: ApiKeyCreateResponse
  onClose: () => void
}

function RevealSheet({ createdKey, onClose }: Readonly<RevealSheetProps>) {
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  return (
    <Sheet
      ref={sheetRef}
      title={t('orbitMcp.revealHeading')}
      onClose={onClose}
      actions={<PillButton size="sm" onClick={() => closeSheet()}>{t('orbitMcp.done')}</PillButton>}
    >
      <ApiKeyReveal createdKey={createdKey} />
    </Sheet>
  )
}

interface ApiKeyGateProps {
  busy: boolean
  accountReady: boolean
  error: string | null
  activeApiKeyCount: number | null | undefined
  onStartStepUp: () => Promise<void>
}

function ApiKeyGate({ busy, accountReady, error, activeApiKeyCount, onStartStepUp }: Readonly<ApiKeyGateProps>) {
  const t = useTranslations()
  const [showStepUp, setShowStepUp] = useAccountScopedState(false)

  if (!showStepUp) {
    let keyCountLabel: string | undefined
    if (activeApiKeyCount === 0) {
      keyCountLabel = t('profile.apiKeys.noKeys')
    } else if (activeApiKeyCount != null) {
      keyCountLabel = t('profile.apiKeys.activeCount', { count: activeApiKeyCount })
    }

    return (
      <RowList>
        {/* eslint-disable-next-line local/max-button-words -- Canvas-owned control copy. */}
        <ListRow
          compact
          icon={<Key size={24} strokeWidth={2} color="var(--fg-1)" aria-hidden="true" />}
          title={t('profile.apiKeys.open')}
          wrapTitle
          value={keyCountLabel}
          wrapValue
          onClick={() => setShowStepUp(true)}
        />
      </RowList>
    )
  }

  return (
    <>
      <fieldset disabled={!accountReady} className="m-0 min-w-0 border-0 p-0">
        <StepUp
          message={t('profile.apiKeys.stepUpBody')}
          actionLabel={t('profile.apiKeys.stepUpAction')}
          busy={busy}
          onAction={() => void onStartStepUp()}
        />
      </fieldset>
      {error ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{error}</p> : null}

    </>
  )
}

interface ApiKeyAccessContentProps extends ApiKeyGateProps {
  children: ReactNode
  hasProAccess: boolean
  onUpgrade: () => void
  unlocked: boolean
}

function ApiKeyAccessContent({
  busy,
  accountReady,
  children,
  error,
  activeApiKeyCount,
  hasProAccess,
  onStartStepUp,
  onUpgrade,
  unlocked,
}: Readonly<ApiKeyAccessContentProps>) {
  const t = useTranslations()
  if (!hasProAccess) {
    return (
      <RowList>
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil keysUnlock controls this label under D42. */}
        <ListRow
          compact
          title={t('profile.apiKeys.unlock')}
          accessibilityLabel={t('profile.apiKeys.unlock')}
          textMode="label"
          value={<ProBadge alwaysVisible label={t('common.proBadge')} />}
          chevron={false}
          onClick={onUpgrade}
        />
      </RowList>
    )
  }
  if (!unlocked) {
    return <ApiKeyGate busy={busy} accountReady={accountReady} error={error} activeApiKeyCount={activeApiKeyCount} onStartStepUp={onStartStepUp} />
  }
  return children
}

interface ApiKeyCreateControlsProps {
  canCreate: boolean
  creating: boolean
  isReadOnly: boolean
  onReadOnlyChange: (checked: boolean) => void
  onCreate: () => void
  onCreateScoped: () => void
  stepUpBusy: boolean
}

function ApiKeyCreateControls({
  canCreate,
  creating,
  isReadOnly,
  onReadOnlyChange,
  onCreate,
  onCreateScoped,
  stepUpBusy,
}: Readonly<ApiKeyCreateControlsProps>) {
  const t = useTranslations()
  if (!canCreate) {
    return <p className="text-sm text-[var(--fg-3)]">{t('orbitMcp.maxKeysReached')}</p>
  }
  return (
    <div className="flex flex-col" style={{ gap: 8 }}>
      <Switch
        label={t('orbitMcp.readOnlyKeyLabel')}
        checked={isReadOnly}
        disabled={creating || stepUpBusy}
        onChange={onReadOnlyChange}
      />
      <Menu.Root>
        <ActionRow>
          <Menu.Trigger asChild disabled={creating || stepUpBusy}>
            <IconButton label={t('profile.apiKeys.create')} disabled={creating || stepUpBusy} loading={stepUpBusy}><Plus size={20} aria-hidden="true" /></IconButton>
          </Menu.Trigger>
        </ActionRow>
        <Menu.Content title={t('profile.apiKeys.create')} items={[
          { id: 'scoped', label: t('profile.apiKeys.createScoped'), disabled: creating || stepUpBusy },
          { id: 'unscoped', label: t('profile.apiKeys.create'), disabled: creating || stepUpBusy },
        ]} onSelect={(id) => { if (id === 'scoped') onCreateScoped(); else onCreate() }} />
      </Menu.Root>
    </div>
  )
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

export function ProfileApiKeys({ profile, unlocked, guided = false }: Readonly<ProfileApiKeysProps>) {
  const t = useTranslations()
  const router = useRouter()
  const queryClient = useQueryClient()
  const hasProAccess = profile?.hasProAccess ?? false
  const [creationMode, setCreationMode] = useAccountScopedState<'simple' | 'scoped' | null>(null)
  const [creating, setCreating] = useAccountScopedState(false)
  const [expiresAt, setExpiresAt] = useAccountScopedState(readApiKeyExpiryDraft)
  const [isReadOnly, setIsReadOnly] = useAccountScopedState(readPendingApiKeyPermission)
  const [createdKey, setCreatedKey] = useAccountScopedState<ApiKeyCreateResponse | null>(null)
  const stepUp = useApiKeyStepUp(isReadOnly, expiresAt)

  useEffect(clearPendingApiKeyPermission, [])

  const management = useApiKeyManagement({
    hasProAccess: hasProAccess && unlocked,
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

  return (
    <section
      data-testid="profile-api-keys"
      aria-busy={unlocked && management.apiKeysQuery.isLoading}
      className="flex flex-col"
      style={{ gap: 8 }}
    >
      <div className="flex items-center" style={{ gap: 8 }}>
        <h2 className="font-sans text-[14px] font-medium text-[var(--fg-2)]">
          {t('profile.settingsRows.apiKeysMcp')}
        </h2>
        <ProBadge alwaysVisible label={t('common.proBadge')} />
      </div>
      <p className="font-sans text-[14px] leading-[1.5] text-[var(--fg-3)] [text-wrap:pretty]">
        {t('profile.apiKeys.description')}
      </p>

      <ApiKeyAccessContent
        activeApiKeyCount={profile?.activeApiKeyCount}
        accountReady={stepUp.accountReady}
        busy={stepUp.busy}
        error={stepUp.error}
        hasProAccess={hasProAccess}
        onStartStepUp={stepUp.start}
        onUpgrade={() => router.push('/upgrade?from=%2Fprofile%2Fai')}
        unlocked={unlocked}
      >
        <>
          <ApiKeyList
            apiKeys={management.apiKeys}
            isLoading={management.apiKeysQuery.isLoading}
            loadError={management.apiKeysQuery.error}
            onRevoke={management.setRevokingKeyId}
            onRetry={() => void management.apiKeysQuery.refetch()}
          />
          <ApiKeyCreateControls
            canCreate={management.canCreateKey}
            creating={creating}
            isReadOnly={isReadOnly}
            onReadOnlyChange={setIsReadOnly}
            onCreate={() => openApiKeyScopeOrStartStepUp(
              management.createGrantAvailable,
              management.clearCreateKeyError,
              () => setCreationMode('simple'),
              stepUp.start,
            )}
            onCreateScoped={() => openApiKeyScopeOrStartStepUp(
              management.createGrantAvailable,
              management.clearCreateKeyError,
              () => setCreationMode('scoped'),
              stepUp.start,
            )}
            stepUpBusy={stepUp.busy}
          />
          {management.createKeyError && !creationMode ? (
            <p role="alert" className="text-sm text-[var(--status-bad-text)]">{management.createKeyError}</p>
          ) : null}
          {management.revokeKeyError ? (
            <p role="alert" className="text-sm text-[var(--status-bad-text)]">{management.revokeKeyError}</p>
          ) : null}
          {stepUp.error ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{stepUp.error}</p> : null}
          <McpCodeClient endpoint={getMcpEndpointUrl(accountEventApiBase())} />
        </>
      </ApiKeyAccessContent>

      {guided && (creationMode || createdKey) ? (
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
      {creationMode && !guided ? (
        <CreateKeySheet
          scoped={creationMode === 'scoped'}
          busy={creating}
          error={management.createKeyError}
          onClose={() => { setCreationMode(null); setExpiresAt(API_KEY_EXPIRY_DEFAULT); retainApiKeyExpiryDraft(API_KEY_EXPIRY_DEFAULT) }}
          onCreate={(request, onCreateGrantRequired) => createKey({ ...request, isReadOnly }, onCreateGrantRequired)}
          expiresAt={expiresAt}
          onExpiryChange={setExpiresAt}
          onCreateGrantRequired={() => {
            setCreationMode(null)
            void stepUp.start()
          }}
          onCreated={(result) => {
            setCreationMode(null)
            setCreatedKey(result)
          }}
        />
      ) : null}
      {createdKey && !guided ? (
        <RevealSheet createdKey={createdKey} onClose={() => setCreatedKey(null)} />
      ) : null}
      <ConfirmSheet
        open={revokingKey != null}
        title={revokingKey ? t('profile.apiKeys.revokeNamedQuestion', { name: revokingKey.name }) : ''}
        titleMode="typed"
        message={t('profile.apiKeys.revokeBody')}
        cancelLabel={t('orbitMcp.cancel')}
        confirmLabel={t('orbitMcp.revoke')}
        destructive
        onCancel={() => management.setRevokingKeyId(null)}
        onConfirm={() => {
          if (revokingKey) {
            management.clearRevokeKeyError()
            management.revokeKeyMutation.mutate(revokingKey.id)
            management.setRevokingKeyId(null)
          }
        }}
      />
    </section>
  )
}
