'use client'

import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { buildUpgradeHref } from '@orbit/shared/utils'
import { notionConnectionLabel } from '@orbit/shared/types/notion-connection'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { useNotionConnectionController } from './ai-settings-controller'
import { NotionConnectionSheet } from './notion-connection-sheet'

export function AiConnections({ hasProAccess, request = 0 }: Readonly<{ hasProAccess: boolean; request?: number }>) {
  const t = useTranslations()
  const params = useSearchParams()
  const [callbackFailed, setCallbackFailed] = useAccountScopedState(params.get('notionError') === '1')
  const router = useRouter()
  const onUpgrade = () => router.push(buildUpgradeHref('/profile/ai'))
  const controller = useNotionConnectionController(hasProAccess)
  const [open, setOpen] = useAccountScopedState(false)
  const [launchFailed, setLaunchFailed] = useAccountScopedState(false)
  const [seen, setSeen] = useAccountScopedState(request)
  const openNotion = () => { controller.authorize.reset(); if (!controller.disconnect.isPending) controller.disconnect.reset(); setOpen(true) }
  if (request !== seen) {
    setSeen(request)
    if (hasProAccess) openNotion()
    else onUpgrade()
  }
  const connect = (ready: (url: string) => void) => {
    if (!controller.isOnline || controller.authorize.isPending) return
    setLaunchFailed(false)
    setCallbackFailed(false)
    controller.authorize.mutate(undefined, { onSuccess: (response) => ready(response.authorizeUrl) })
  }
  const openUrl = (url: string) => { try { window.location.assign(url) } catch { setLaunchFailed(true) } }
  const error = [callbackFailed, launchFailed, controller.connection.isError].some(Boolean)
  return <section className="flex min-w-0 flex-col px-[var(--screen-margin)] lg:px-0">
    {controller.visible && hasProAccess ? <SettingsGroup><ListRow placement="column" textMode="label" titleTranslate="no" title={t('profile.connections.notion')} value={controller.connection.isLoading ? undefined : t(notionConnectionLabel(controller.connection.data))} onClick={openNotion} /></SettingsGroup> : null}
    <p role="status" className="text-sm text-[var(--status-bad-text)]">{error && controller.enabled ? t('profile.connections.error') : ''}</p>
    {open ? <NotionConnectionSheet callbackFailed={callbackFailed} controller={controller} onClose={() => { controller.authorize.reset(); setOpen(false) }} onAuthorize={connect} onOpenUrl={openUrl} /> : null}
  </section>
}
