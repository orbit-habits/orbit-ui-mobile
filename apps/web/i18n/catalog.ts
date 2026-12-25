import type { SupportedLocale } from '@orbit/shared/types/profile'

type Catalog = typeof import('@orbit/shared/i18n/en.json')

export async function loadCatalog(locale: SupportedLocale): Promise<Catalog> {
  const catalog = (await import(`@orbit/shared/i18n/${locale}.json`)) as { default: Catalog }
  return catalog.default
}
