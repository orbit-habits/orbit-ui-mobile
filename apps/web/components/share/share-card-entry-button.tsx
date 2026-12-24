'use client'

import { IconButton } from '@/components/ui/icon-button'

import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useTranslations } from 'next-intl'
import { ListRow } from '@/components/ui/list-row'

import { Share2 } from '@/components/ui/icons'
import dynamic from 'next/dynamic'

const ShareCardSheet = dynamic(() => import('./share-card-sheet').then((module) => module.ShareCardSheet))

export function ShareCardEntryButton({ variant = 'row' }: Readonly<{ variant?: 'row' | 'button' }>) {
  const t = useTranslations()
  const [open, setOpen] = useAccountScopedState(false)
  return <>
    {variant === 'row'
      ? <ListRow compact textMode="label" chevron={false} title={t('shareCard.entry')} onClick={() => setOpen(true)} />
      : <IconButton label={t('shareCard.entry')} onClick={() => setOpen(true)}><Share2 size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>}
    {open ? <ShareCardSheet onClose={() => setOpen(false)} /> : null}
  </>
}
