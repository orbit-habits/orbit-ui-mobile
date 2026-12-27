'use client'

import { useTranslations } from 'next-intl'
import { getPrivacySections } from '@orbit/shared/utils'
import { LegalDocumentLayout } from '@/components/legal-document-layout'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useAuthStore } from '@/stores/auth-store'

export default function PrivacyPage() {
  const t = useTranslations()
  const goBackOrFallback = useGoBackOrFallback()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  return (
    <LegalDocumentLayout
      title={t('privacy.title')}
      lastUpdated={t('privacy.lastUpdated')}
      sections={getPrivacySections(t, 'web')}
      closingNote={{ id: 'contact', title: t('privacy.contact.title'), paragraphs: [t('privacy.contact.body')] }}
      backLabel={t('privacy.close')}
      onBack={() => goBackOrFallback(isAuthenticated ? '/' : '/login')}
    />
  )
}
