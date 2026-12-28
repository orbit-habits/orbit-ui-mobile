'use client'

import { useTranslations } from 'next-intl'
import { PillButton } from '@/components/ui/pill-button'

/** The line that tells a person that the words of an earlier visit came back, with the action that empties them. */
export function DraftBackLine({ onDiscard }: Readonly<{ onDiscard: () => void }>) {
  const t = useTranslations()
  return (
    <div role="status" data-draft-back="" className="flex items-center justify-between gap-3">
      <p className="k-cap">{t('common.draftBack')}</p>
      <PillButton variant="ghost" size="sm" onClick={onDiscard}>{t('common.discard')}</PillButton>
    </div>
  )
}
