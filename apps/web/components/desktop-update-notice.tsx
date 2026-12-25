'use client'

import { useTranslations } from 'next-intl'
import { useShallow } from 'zustand/react/shallow'
import { useDesktopUpdateStore } from '@/stores/desktop-update-store'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { RetryWay } from '@/components/kit/ways'

export function DesktopUpdateNotice() {
  const t = useTranslations()
  const { notice, restart, later } = useDesktopUpdateStore(useShallow((state) => ({ notice: state.notice, restart: state.restart, later: state.later })))
  if (!notice) return null
  const busy = notice.phase === 'downloading' || notice.phase === 'installing'
  const message = notice.phase === 'failed' ? t('desktopUpdate.failed')
    : notice.phase === 'downloading' ? t('desktopUpdate.downloading')
    : notice.phase === 'installing' ? t('desktopUpdate.installing') : t('forceUpdate.banner')
  return <div data-desktop-update={notice.kind} data-update-phase={notice.phase} data-paper="flip" className="rounded-[22px] px-4 py-3 text-[var(--fg-1)]">
    <ActionRow>
      <div className="flex min-w-0 flex-1 basis-[240px] items-center gap-3">
        <p className="min-w-0 flex-1 text-sm font-medium leading-[1.4]">{message}</p>
      </div>
      {!busy && <PillButton size="sm" variant="ghost" onClick={() => later?.()}>{t('versionUpdate.laterCta')}</PillButton>}
      {notice.phase === 'failed'
        ? <RetryWay label={t('common.retry')} onRetry={() => restart?.()} />
        : <PillButton size="sm" variant="ghost" disabled={busy} onClick={() => restart?.()}>{t('versionUpdate.restartCta')}</PillButton>}
    </ActionRow>
  </div>
}
