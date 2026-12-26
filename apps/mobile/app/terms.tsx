import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { getTermsSections } from '@orbit/shared/utils'
import { getStoreName } from '@orbit/shared/utils/store-name'
import { LegalDocumentLayout } from '@/components/legal-document-layout'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useAuthStore } from '@/stores/auth-store'

export default function TermsScreen() {
  const goBackOrFallback = useGoBackOrFallback()
  const { t } = useTranslation()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  return (
    <LegalDocumentLayout
      title={t('terms.title')}
      lastUpdated={t('terms.lastUpdated')}
      sections={getTermsSections((key, values) => t(key, values), getStoreName(Platform.OS))}
      closingNote={{ id: 'contact', title: t('terms.contact.title'), paragraphs: [t('terms.contact.body')] }}
      backLabel={t('terms.close')}
      onBack={() => goBackOrFallback(isAuthenticated ? '/' : '/login')}
    />
  )
}
