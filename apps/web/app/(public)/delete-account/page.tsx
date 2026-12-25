'use client'

import { useTranslations } from 'next-intl'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { legalTitle } from '@/components/legal-document-layout'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useAuthStore } from '@/stores/auth-store'

export default function DeleteAccountPage() {
  const t = useTranslations()
  const goBackOrFallback = useGoBackOrFallback()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const fallback = isAuthenticated ? '/' : '/login'
  const backLabel = useBackLabel(fallback)

  const sections: { label: string; body: string; steps?: string[] }[] = [
    { label: t('deleteAccount.intro.title'), body: t('deleteAccount.intro.body') },
    { label: t('deleteAccount.inApp.title'), body: t('deleteAccount.inApp.intro'), steps: [
      t('deleteAccount.inApp.step1'),
      t('deleteAccount.inApp.step2'),
      t('deleteAccount.inApp.step3'),
      t('deleteAccount.inApp.step4'),
    ] },
    { label: t('deleteAccount.grace.title'), body: [t('deleteAccount.grace.rule'), t('deleteAccount.grace.body')].join(' ') },
    { label: t('deleteAccount.data.title'), body: t('deleteAccount.data.body') },
    { label: t('deleteAccount.webFallback.title'), body: t('deleteAccount.webFallback.body') },
  ]

  return (
    <PageScreen top={<TopBar onBack={() => goBackOrFallback(fallback)} backLabel={backLabel} />} title={legalTitle(t('deleteAccount.title'))}>
      <div className="flex min-w-0 flex-col gap-6 pb-8">
        {sections.map(({ label, body, steps }) => (
          <section key={label} className="flex min-w-0 flex-col gap-2">
            <h2 className="m-0 text-[17px] font-medium leading-[24px] text-[var(--fg-1)]">{label}</h2>
            <p className="m-0 max-w-[62ch] text-pretty text-[15px] leading-[24px] text-[var(--fg-2)]">{body}</p>
            {steps ? <ol className="m-0 flex max-w-[62ch] list-none flex-col gap-1 p-0 text-[15px] leading-[24px] text-[var(--fg-2)]">{steps.map((step) => <li key={step}>{step}</li>)}</ol> : null}
          </section>
        ))}
        <a href="mailto:contact@useorbit.org?subject=Account%20deletion%20request" className="self-start text-[15px] font-medium text-[var(--primary-text)] underline">{t('deleteAccount.webFallback.button')}</a>
      </div>
    </PageScreen>
  )
}
