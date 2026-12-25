'use client'

import { useTranslations } from 'next-intl'
import type { ApiKey } from '@orbit/shared/types'
import { Caption } from '@/components/kit/words'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useDateFormat } from '@/hooks/use-date-format'

interface ApiKeyListProps {
  apiKeys: ApiKey[]
  isLoading: boolean
  loadError: Error | null
  onRevoke: (id: string) => void
  onRetry: () => void
}

/** The active keys, one plain row each, with what the key can do, its dates and the way to revoke it. */
export function ApiKeyList({ apiKeys, isLoading, loadError, onRevoke, onRetry }: Readonly<ApiKeyListProps>) {
  const t = useTranslations()
  const { displayDateMedium } = useDateFormat()
  if (isLoading) return <Skeleton variant="settings" rows={2} label={t('common.loading')} />
  if (loadError) return <InlineLoadError message={t('orbitMcp.apiKeysError')} onRetry={onRetry} />
  if (apiKeys.length === 0) return <Caption>{t('orbitMcp.noKeys')}</Caption>
  return (
    <SettingsGroup>
      {apiKeys.map((apiKey) => {
        const used = apiKey.lastUsedAtUtc ? displayDateMedium(apiKey.lastUsedAtUtc) : t('orbitMcp.never')
        const ends = apiKey.expiresAtUtc ? t('orbitMcp.expiresOn', { date: displayDateMedium(apiKey.expiresAtUtc) }) : t('orbitMcp.noExpiry')
        const scopes = apiKey.scopes.length > 0 ? apiKey.scopes.join(', ') : t('orbitMcp.noScopes')
        return (
          <ListRow
            key={apiKey.id}
            title={apiKey.name}
            textMode="personal"
            wrapTitle
            wrapDescription
            description={`${apiKey.keyPrefix}… ${[apiKey.isReadOnly ? t('orbitMcp.permReadOnly') : t('orbitMcp.permReadWrite'), scopes, `${t('orbitMcp.created')}: ${displayDateMedium(apiKey.createdAtUtc)}`, `${t('orbitMcp.lastUsed')}: ${used}`, ends].join('. ')}.`}
            chevron={false}
            action={{ icon: 'trash', label: t('profile.apiKeys.revokeNamed', { name: apiKey.name }), danger: true, onPress: () => onRevoke(apiKey.id) }}
          />
        )
      })}
    </SettingsGroup>
  )
}
