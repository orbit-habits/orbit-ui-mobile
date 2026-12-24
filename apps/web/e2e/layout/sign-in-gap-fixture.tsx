import type { ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { createLoginScreenFixture } from '@orbit/shared/__tests__/auth-screen-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CodeScreen, EmailScreen } from '../../app/(auth)/login/login-content'
import { TurnstileWidget } from '../../components/auth/turnstile-widget'

const locale = document.documentElement.lang === 'pt-BR' ? 'pt-BR' : 'en'
const noop = () => {}

function SignInGapFixture() {
  const t = useTranslations()
    return <>{[false, true].flatMap(quiet => (['email', 'code'] as const).map(step => {
    const flow = { ...createLoginScreenFixture(step, locale), t } as unknown as ComponentProps<typeof EmailScreen>['flow']
    const turnstileWidget = <TurnstileWidget siteKey="layout-site-key" resetKey={0} quiet={quiet} stackGap={12} onToken={noop} />
    return <section key={`${step}-${quiet}`} data-auth-step={step} data-quiet={String(quiet)} style={{ maxWidth: 420 }}>
      {step === 'email'
        ? <EmailScreen flow={flow} callback={undefined} onDismissCallback={noop} canSubmitTurnstile turnstileWidget={turnstileWidget} wide={false} />
        : <CodeScreen flow={flow} callback={undefined} onDismissCallback={noop} canSubmitTurnstile turnstileWidget={turnstileWidget} wide={false} />}
    </section>
  }))}</>
}

createRoot(document.getElementById('sign-in-gap-fixture')!).render(
  <NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR} timeZone="UTC">
    <SignInGapFixture />
  </NextIntlClientProvider>,
)
