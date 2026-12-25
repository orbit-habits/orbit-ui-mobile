import { supportedLocales } from '@orbit/shared/i18n'
import { loadCatalog } from '@/i18n/catalog'
import { textsFile } from '@/lib/texts-file'

export async function GET(request: Request) {
  const { pathname } = new URL(request.url)
  for (const locale of supportedLocales) {
    const { href, body } = textsFile(locale, await loadCatalog(locale))
    if (href === pathname) {
      return new Response(body, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=31536000, immutable' },
      })
    }
  }
  return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
}
