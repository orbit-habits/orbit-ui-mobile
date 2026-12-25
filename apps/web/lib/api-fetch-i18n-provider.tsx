'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { setApiFetchTranslate } from './api-fetch'

/**
 * Registers the app's translation function with the apiFetch module
 * so that a refused server action speaks the language of the app.
 *
 * Render this component once inside the app layout (anywhere below NextIntlClientProvider).
 */
export function ApiFetchI18nProvider() {
  const t = useTranslations()

  useEffect(() => {
    setApiFetchTranslate((key: string) => t(key))
  }, [t])

  return null
}
