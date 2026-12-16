'use client'

import { useTranslations } from 'next-intl'
import { AppBar } from '@/components/ui/app-bar'
import { SectionLabel } from '@/components/ui/section-label'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useAuthStore } from '@/stores/auth-store'

export default function DeleteAccountPage() {
  const t = useTranslations()
  const goBackOrFallback = useGoBackOrFallback()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const backLabel = useBackLabel(isAuthenticated ? '/' : '/login')

  const sections: { label: string; body: string }[] = [
    { label: t('deleteAccount.intro.title'), body: t('deleteAccount.intro.body') },
    { label: t('deleteAccount.inApp.title'), body: [
      t('deleteAccount.inApp.intro'),
      t('deleteAccount.inApp.step1'),
      t('deleteAccount.inApp.step2'),
      t('deleteAccount.inApp.step3'),
      t('deleteAccount.inApp.step4'),
    ].join(' ') },
    { label: t('deleteAccount.grace.title'), body: [t('deleteAccount.grace.rule'), t('deleteAccount.grace.body')].join(' ') },
    { label: t('deleteAccount.data.title'), body: t('deleteAccount.data.body') },
  ]

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-[var(--app-max-w)] flex-col bg-[var(--bg)]">
      <AppBar
        backLabel={backLabel}
        onBack={() => goBackOrFallback(isAuthenticated ? '/' : '/login')}
        title={t('deleteAccount.title')}
      />
      <div className="flex-1 min-h-0 overflow-y-auto">
        {sections.map(({ label, body }) => (
          <div key={label}>
            <SectionLabel>{label}</SectionLabel>
            <div className="t-secondary px-4 pb-4" style={{ textWrap: 'pretty' }}>
              {body}
            </div>
          </div>
        ))}

        <SectionLabel>{t('deleteAccount.webFallback.title')}</SectionLabel>
        <div className="t-secondary px-4 pb-4" style={{ textWrap: 'pretty' }}>
          {t('deleteAccount.webFallback.body')}
        </div>
        <div className="px-4 pb-8" style={{ color: 'var(--primary-soft)' }}>
          <a
            href="mailto:contact@useorbit.org?subject=Account%20deletion%20request"
            className="orbit-link-action inline-flex items-center"
            style={{
              fontFamily: 'var(--font-sans)',
              fontSize: 14,
              fontWeight: 500,
            }}
          >
            {t('deleteAccount.webFallback.button')}
          </a>
        </div>
      </div>
    </div>
  )
}
