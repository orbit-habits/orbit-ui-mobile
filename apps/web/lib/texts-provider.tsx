'use client'

import { use, type ReactNode } from 'react'
import { NextIntlClientProvider, type AbstractIntlMessages } from 'next-intl'
import { loadModule } from '@orbit/shared/utils/load-module'
import { renderedTexts } from '@/lib/rendered-texts'
import { reloadStaleBuildOnce } from '@/lib/stale-build-recovery'

const RETRY_WAITS_MS = [1000, 3000]
const FAILURE_HOLD_MS = 1000
// WHY: next-intl logs an error on the server when a provider has no time zone. No text here formats a date, so the value changes no word. https://next-intl.dev/docs/configuration#time-zone
const TIME_ZONE = 'UTC'
const loads = new Map<string, Promise<AbstractIntlMessages>>()

async function requestTexts(href: string): Promise<AbstractIntlMessages> {
  const response = await fetch(href)
  if (response.status === 404) reloadStaleBuildOnce()
  if (!response.ok) throw new Error(`The texts file answered ${response.status}`)
  return await response.json() as AbstractIntlMessages
}

async function requestTextsWithRetries(href: string): Promise<AbstractIntlMessages> {
  for (const wait of RETRY_WAITS_MS) {
    try {
      return await requestTexts(href)
    } catch {
      await new Promise((resolve) => { setTimeout(resolve, wait) })
    }
  }
  return requestTexts(href)
}

function loadTexts(href: string): Promise<AbstractIntlMessages> {
  const started = loads.get(href)
  if (started) return started
  const load = loadModule(() => requestTextsWithRetries(href))
  loads.set(href, load)
  // WHY: React renders a failed root one more time before it shows the error screen, so the failure stays for that render. After it, "Try again" starts a new load. https://react.dev/reference/react/use#displaying-an-error-to-users-with-error-boundary
  load.catch(() => { setTimeout(() => loads.delete(href), FAILURE_HOLD_MS) })
  return load
}

interface TextsProviderProps {
  locale: string
  href: string
  children: ReactNode
}

/** Gives the texts to the client components. The page keeps the words that it shows until the file is complete, so no key and no empty text shows. A file that does not arrive ends in the error screen of the app, which has its own words. */
export function TextsProvider({ locale, href, children }: Readonly<TextsProviderProps>) {
  const texts = renderedTexts.get(href) ?? use(loadTexts(href))
  return <NextIntlClientProvider locale={locale} messages={texts} timeZone={TIME_ZONE}>{children}</NextIntlClientProvider>
}
