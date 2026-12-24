'use client'

import { useTranslations } from 'next-intl'
import { MomentScreen } from '@/components/kit/screens'
import { PillLink } from '@/components/ui/pill-button'

export function NotFoundContent({ inShell = false }: Readonly<{ inShell?: boolean }>) {
  const t = useTranslations()
  return (
    <div data-state="not-found" data-in-shell={inShell || undefined} className="flex flex-1 flex-col">
      <MomentScreen
        bar={false}
        title={t('notFoundPage.title')}
        line={t('notFoundPage.description')}
        scene={{ act: 'search', options: { target: 'sky' } }}
        ways={<PillLink href="/">{t('notFoundPage.action')}</PillLink>}
      />
    </div>
  )
}
