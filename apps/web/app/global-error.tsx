'use client'

import { useEffect, useSyncExternalStore } from 'react'
import * as Sentry from '@sentry/nextjs'
import { geist, geistMono, spaceGrotesk } from './fonts'
import { NextIntlClientProvider } from 'next-intl'
import enCatalog from '@orbit/shared/i18n/en.json'
import ptCatalog from '@orbit/shared/i18n/pt-BR.json'
import { resolveSystemLocale } from '@orbit/shared/utils'
import { FailureScreen } from '@/components/ui/failure-screen'
import { retryAfterCrash } from '@/lib/crash-retry'
import { mediaQueryMatches } from '@/lib/media-query'
import { getSavedTheme } from '@/stores/theme-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import './globals.css'

// WHY: the bundler drops the other texts only when each text is read by its own path. A catalog that goes into a function puts every text of both languages into the first page. https://webpack.js.org/guides/tree-shaking/
const enMessages = {
  common: { retry: enCatalog.common.retry },
  errorScreen: enCatalog.errorScreen,
  errors: { api: { accountChanged: enCatalog.errors.api.accountChanged } },
  offline: { title: enCatalog.offline.title },
  pro: { slow: enCatalog.pro.slow },
  todayAi: { offline: enCatalog.todayAi.offline },
}
const ptMessages = {
  common: { retry: ptCatalog.common.retry },
  errorScreen: ptCatalog.errorScreen,
  errors: { api: { accountChanged: ptCatalog.errors.api.accountChanged } },
  offline: { title: ptCatalog.offline.title },
  pro: { slow: ptCatalog.pro.slow },
  todayAi: { offline: ptCatalog.todayAi.offline },
}

function readCookie(name: string): string | null {
  const match = new RegExp('(?:^|; )' + name + '=([^;]+)').exec(document.cookie)
  const value = match?.[1]
  return value !== undefined ? decodeURIComponent(value) : null
}

const DEFAULT_CLIENT_PREFS = 'en|dark'

const emptySubscribe = () => () => {}

function readClientPrefs(): string {
  const cookieLocale = readCookie('i18n_locale')
  const locale = cookieLocale === 'en' || cookieLocale === 'pt-BR' ? cookieLocale : resolveSystemLocale(navigator.language)
  const theme = getSavedTheme()
    ?? (mediaQueryMatches('(prefers-color-scheme: light)') ? 'light' : 'dark')
  return `${locale}|${theme}`
}

export default function GlobalError({
  error,
  retry,
}: Readonly<{
  error: Error & { digest?: string }
  retry: () => void
}>) {
  const clientPrefs = useSyncExternalStore(
    emptySubscribe,
    readClientPrefs,
    () => DEFAULT_CLIENT_PREFS,
  )
  const [locale = 'en', themeValue = 'dark'] = clientPrefs.split('|')
  const theme = themeValue === 'light' ? 'light' : 'dark'

  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  const messages = locale === 'pt-BR' ? ptMessages : enMessages

  return (
    <html
      lang={locale}
      className={`${theme} ${geist.variable} ${spaceGrotesk.variable} ${geistMono.variable}`}
      style={{ ...resolveWebThemeVariables('orange', theme), colorScheme: theme }}
      suppressHydrationWarning
    >
      <body className="bg-[var(--bg)] text-[var(--fg-1)] font-sans antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <main className="flex min-h-dvh flex-col pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]"><FailureScreen error={error} retry={() => retryAfterCrash(retry)} /></main>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
