'use client'

import { useRef, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { IconButton } from '@/components/ui/icon-button'
import { Share2 } from '@/components/ui/icons'
import { useAccountScopedState } from '@/hooks/use-session-reset'

const ShareCardSheet = dynamic(() => import('./share-card-sheet').then((module) => module.ShareCardSheet))

/** Opens the share card of the progress from the control that `trigger` draws. */
export function ShareCardEntry({ trigger }: Readonly<{ trigger: (open: (opener: HTMLElement | null) => void, label: string) => ReactNode }>) {
  const t = useTranslations()
  const [opener, setOpener] = useAccountScopedState<HTMLElement | null>(null)
  return <>
    {trigger(setOpener, t('shareCard.entry'))}
    {opener ? <ShareCardSheet opener={opener} onClose={() => setOpener(null)} /> : null}
  </>
}

/**
 * The share card as an icon of a top bar.
 * WHY: it stays apart from the list row, because Today prefetches the top bar of Progress and a row weighs 5 kB of script there. https://nextjs.org/docs/app/guides/prefetching
 */
export function ShareCardButton() {
  const button = useRef<HTMLButtonElement>(null)
  return <ShareCardEntry trigger={(open, label) => <IconButton ref={button} label={label} onClick={() => open(button.current)}><Share2 size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} />
}
