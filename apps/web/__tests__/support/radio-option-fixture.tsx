import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioRow } from '@/components/ui/select-check'

export function RadioOptionFixture({ locale }: Readonly<{ locale: 'en' | 'pt-BR' }>) {
  const messages = locale === 'en' ? en : ptBR
  const words = messages.habits.form
  return <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
    <main style={{ padding: 16 }}>
      <RadioGroup aria-label={words.itemType}>
        <RadioRow label={words.typeTask} wrapLabel />
        <RadioRow label={words.typeHabit} wrapLabel selected />
      </RadioGroup>
    </main>
  </NextIntlClientProvider>
}
