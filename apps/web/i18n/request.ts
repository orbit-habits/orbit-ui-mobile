import { getRequestConfig } from 'next-intl/server'
import { IntlErrorCode } from 'next-intl'
import { cookies, headers } from 'next/headers'
import { resolveSystemLocale } from '@orbit/shared/utils'
import { loadCatalog } from './catalog'

export default getRequestConfig(async () => {
  const cookieStore = await cookies()
  const headerStore = await headers()
  const cookieLocale = cookieStore.get('i18n_locale')?.value
  const acceptLanguage = headerStore.get('accept-language')
  const validLocale =
    cookieLocale === 'en' || cookieLocale === 'pt-BR'
      ? cookieLocale
    : resolveSystemLocale(acceptLanguage)

  const messages = await loadCatalog(validLocale)

  return {
    locale: validLocale,
    messages,
    onError(error) {
      if (error.code === IntlErrorCode.MISSING_MESSAGE) return
    },
    getMessageFallback({ namespace: _namespace, key }) {
      return key
    },
  }
})
